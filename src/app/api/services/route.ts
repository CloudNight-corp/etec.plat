import { DocumentType, Prisma, ServiceRequestStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import {
  buildCanonicalSignText,
  computePortalHmacSeal,
  formatSignatureSnippet,
  generateDocId,
  resolvePublicBaseUrl,
  sha256Hex,
} from '@/lib/document-signing';
import { notifyRoleGroup, notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

function extractCodeFromFileKey(fileKey: string | null): string | null {
  if (!fileKey) return null;
  const m = /[?&]code=([^&]+)/.exec(fileKey);
  return m ? decodeURIComponent(m[1]) : null;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action');

  // Pre-build deterministic signing payload & DOC ID for NCALayer (НУЦ РК) signing
  if (action === 'SIGN_PAYLOAD') {
    // Rule 2.3 #9: Only REGISTRAR can sign & issue official certificates (ADMIN is blocked on server)
    if (user.role !== 'REGISTRAR') {
      return NextResponse.json(
        { error: 'Подписывать и выдавать справки может только Офис-регистратор.' },
        { status: 403 }
      );
    }
    const id = searchParams.get('id') || '';
    const docKind = searchParams.get('docKind') === 'TRANSCRIPT' ? 'TRANSCRIPT' : 'CERTIFICATE';
    const purpose = searchParams.get('purpose') || 'PSC';

    const existing = await prisma.serviceRequest.findUnique({
      where: { id },
      include: {
        student: {
          include: {
            user: { select: { fullName: true, iin: true } },
            group: { select: { name: true } },
            specialty: { select: { code: true, nameRu: true } },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }

    const docId = generateDocId(docKind === 'TRANSCRIPT' ? 'TR' : 'CERT');
    const signedAtIso = new Date().toISOString();
    const canonicalText = buildCanonicalSignText({
      docId,
      docType: docKind === 'TRANSCRIPT' ? 'TRANSCRIPT' : 'ENROLLMENT_CERT',
      requestNumber: existing.requestNumber,
      studentName: existing.student.user.fullName,
      iin: existing.student.user.iin,
      groupName: existing.student.group.name,
      specialtyCode: existing.student.specialty.code,
      purpose,
      signerName: user.fullName,
      signedAtIso,
    });

    return NextResponse.json({
      docId,
      signedAtIso,
      canonicalText,
      contentHash: sha256Hex(canonicalText),
    });
  }

  if (user.role === 'STUDENT') {
    const st = user.studentProfile;
    if (!st) return NextResponse.json({ role: user.role, requests: [] });
    const requests = await prisma.serviceRequest.findMany({
      where: { studentId: st.id, category: { not: 'SUMMARY_ACCESS' } },
      include: { handler: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const codes = requests
      .map((r) => extractCodeFromFileKey(r.resultFileKey))
      .filter((c): c is string => Boolean(c));
    const verifications =
      codes.length > 0
        ? await prisma.documentVerification.findMany({
            where: { code: { in: codes } },
            select: { code: true, payloadJson: true, issuedAt: true },
          })
        : [];
    const verMap = new Map(verifications.map((v) => [v.code, v]));

    const enriched = requests.map((r) => {
      const code = extractCodeFromFileKey(r.resultFileKey);
      const ver = code ? verMap.get(code) : null;
      const payload = (ver?.payloadJson || {}) as Record<string, unknown>;
      return {
        ...r,
        verificationCode: code,
        signatureType: typeof payload.signatureType === 'string' ? payload.signatureType : null,
        signerName: typeof payload.signerName === 'string' ? payload.signerName : r.handler?.fullName || null,
      };
    });

    return NextResponse.json({ role: user.role, studentId: st.id, requests: enriched });
  }

  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const requests = await prisma.serviceRequest.findMany({
    where: { category: { not: 'SUMMARY_ACCESS' } },
    include: {
      student: {
        include: {
          user: { select: { fullName: true, iin: true } },
          group: true,
        },
      },
      handler: { select: { fullName: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  const codes = requests
    .map((r) => extractCodeFromFileKey(r.resultFileKey))
    .filter((c): c is string => Boolean(c));
  const verifications =
    codes.length > 0
      ? await prisma.documentVerification.findMany({
          where: { code: { in: codes } },
          select: { code: true, payloadJson: true, issuedAt: true },
        })
      : [];
  const verMap = new Map(verifications.map((v) => [v.code, v]));

  const enriched = requests.map((r) => {
    const code = extractCodeFromFileKey(r.resultFileKey);
    const ver = code ? verMap.get(code) : null;
    const payload = (ver?.payloadJson || {}) as Record<string, unknown>;
    return {
      ...r,
      verificationCode: code,
      signatureType: typeof payload.signatureType === 'string' ? payload.signatureType : null,
      signerName: typeof payload.signerName === 'string' ? payload.signerName : r.handler?.fullName || null,
    };
  });

  return NextResponse.json({ role: user.role, requests: enriched });
}

const createServiceSchema = z.object({
  category: z.string().trim().min(2),
  serviceName: z.string().trim().min(3),
  comment: z.string().optional(),
});

/**
 * Student submits a request for an official certificate/document.
 * Strict workflow: Request enters NEW status -> Office Registrar signs with ЭЦП (NCALayer or Portal Seal)
 * -> Signed document with permanent DOC ID & QR code becomes available to the student.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'STUDENT' || !user.studentProfile) {
    return NextResponse.json(
      { error: 'Подавать заявки ЦОО может только обучающийся' },
      { status: 403 }
    );
  }

  try {
    const parsed = createServiceSchema.parse(await req.json());
    const count = await prisma.serviceRequest.count();
    const requestNumber = `ЦОО-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const plannedAt = new Date(Date.now() + 2 * 24 * 3600 * 1000);

    const created = await prisma.serviceRequest.create({
      data: {
        requestNumber,
        studentId: user.studentProfile.id,
        category: parsed.category,
        serviceName: parsed.serviceName,
        comment: parsed.comment || null,
        status: 'NEW',
        plannedAt,
      },
    });

    await notifyRoleGroup(
      ['REGISTRAR'],
      `Новая заявка на подпись ЭЦП: ${requestNumber}`,
      `${user.fullName}: ${parsed.serviceName}`,
      '/services',
      'SERVICE_REQUEST'
    );

    return NextResponse.json({ request: created, autoIssued: false }, { status: 201 });
  } catch (err) {
    console.error('[Services POST]', err);
    return NextResponse.json({ error: 'Ошибка подачи заявки' }, { status: 400 });
  }
}

const updateServiceSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['NEW', 'IN_PROGRESS', 'READY', 'REJECTED']),
  resultNote: z.string().optional(),
  attachAutoDoc: z.enum(['CERTIFICATE', 'TRANSCRIPT', 'NONE']).optional(),
  purpose: z.enum(['PSC', 'MILITARY', 'SOCIAL', 'GENERAL']).optional(),
  signatureType: z.enum(['NCALAYER_CMS', 'PORTAL_SEAL']).optional(),
  docId: z.string().trim().optional(),
  signedAtIso: z.string().optional(),
  canonicalText: z.string().optional(),
  cmsSignature: z.string().optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Rule 2.3 #9: Signing & issuing certificates is restricted strictly to REGISTRAR on the server
  if (user.role !== 'REGISTRAR') {
    return NextResponse.json(
      { error: 'Подписывать и выдавать справки может только Офис-регистратор.' },
      { status: 403 }
    );
  }

  try {
    const parsed = updateServiceSchema.parse(await req.json());
    const existing = await prisma.serviceRequest.findUnique({
      where: { id: parsed.id },
      include: {
        student: {
          include: {
            user: { select: { id: true, fullName: true, iin: true } },
            group: { select: { name: true } },
            specialty: { select: { code: true, nameRu: true } },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }

    let resultFileKey = existing.resultFileKey;
    let resultFileName = existing.resultFileName;
    let issuedCode: string | null = null;
    let verifyUrl: string | null = null;
    let resultNote = parsed.resultNote ?? existing.resultNote;

    if (
      parsed.status === 'READY' &&
      (parsed.attachAutoDoc === 'CERTIFICATE' || parsed.attachAutoDoc === 'TRANSCRIPT')
    ) {
      const isCert = parsed.attachAutoDoc === 'CERTIFICATE';
      const docType: DocumentType = isCert ? 'ENROLLMENT_CERT' : 'TRANSCRIPT';
      const purposeParam = parsed.purpose || 'PSC';
      const code =
        parsed.docId && /^ETEC-[A-Z]+-\d{4}-[A-F0-9]+$/i.test(parsed.docId)
          ? parsed.docId
          : generateDocId(isCert ? 'CERT' : 'TR');
      const signedAtIso = parsed.signedAtIso || new Date().toISOString();

      const canonicalText =
        parsed.canonicalText ||
        buildCanonicalSignText({
          docId: code,
          docType,
          requestNumber: existing.requestNumber,
          studentName: existing.student.user.fullName,
          iin: existing.student.user.iin,
          groupName: existing.student.group.name,
          specialtyCode: existing.student.specialty.code,
          purpose: isCert ? purposeParam : undefined,
          signerName: user.fullName,
          signedAtIso,
        });

      const contentHash = sha256Hex(canonicalText);
      const isNca =
        parsed.signatureType === 'NCALAYER_CMS' &&
        Boolean(parsed.cmsSignature && parsed.cmsSignature.trim().length > 20);
      const portalSeal = computePortalHmacSeal(canonicalText);
      const cmsClean = isNca ? parsed.cmsSignature!.trim() : undefined;

      const payloadData = {
        docId: code,
        requestNumber: existing.requestNumber,
        serviceName: existing.serviceName,
        purpose: isCert ? purposeParam : undefined,
        studentName: existing.student.user.fullName,
        iin: existing.student.user.iin,
        groupName: existing.student.group.name,
        course: existing.student.course,
        specialtyCode: existing.student.specialty.code,
        specialtyName: existing.student.specialty.nameRu,
        fundingType: existing.student.fundingType,
        admissionYear: existing.student.admissionYear,
        signatureType: isNca ? 'NCALAYER_CMS' : 'PORTAL_SEAL',
        signerName: user.fullName,
        signerRole: user.role === 'REGISTRAR' ? 'Офис-регистратор' : 'Администратор портала',
        signerIin: user.iin,
        signedAt: signedAtIso,
        contentHash,
        portalSeal,
        cmsPreview: cmsClean ? formatSignatureSnippet(cmsClean) : undefined,
        cmsSignature: cmsClean ? cmsClean.slice(0, 16000) : undefined,
      };

      await prisma.documentVerification.create({
        data: {
          code,
          docType,
          studentId: existing.studentId,
          issuedBy: user.id,
          locale: 'ru',
          issuedAt: new Date(signedAtIso),
          payloadJson: payloadData as unknown as Prisma.InputJsonValue,
        },
      });

      issuedCode = code;
      const baseUrl = resolvePublicBaseUrl(req);
      verifyUrl = `${baseUrl}/verify/${code}`;

      if (isCert) {
        resultFileKey = `/api/reports/certificate?code=${encodeURIComponent(code)}`;
        resultFileName = `Справка_ЭЦП_${existing.requestNumber}_${code}.pdf`;
      } else {
        resultFileKey = `/api/reports/transcript?code=${encodeURIComponent(code)}&locale=ru`;
        resultFileName = `Транскрипт_ЭЦП_${existing.requestNumber}_${code}.pdf`;
      }

      const sigBadge = isNca ? 'ЭЦП НУЦ РК (NCALayer)' : 'ЭП портала etecSpace';
      resultNote =
        parsed.resultNote ||
        `Подписано (${sigBadge}): ${user.fullName}. DOC ID: ${code}. QR-верификация активна.`;

      await prisma.auditLog.create({
        data: {
          entityType: 'DOCUMENT',
          entityId: code,
          action: isNca ? 'DOCUMENT_SIGNED_NCALAYER' : 'DOCUMENT_SIGNED_PORTAL_SEAL',
          newValueJson: {
            docId: code,
            docType,
            requestNumber: existing.requestNumber,
            studentName: existing.student.user.fullName,
            signatureType: isNca ? 'NCALAYER_CMS' : 'PORTAL_SEAL',
            contentHash,
          },
          actorId: user.id,
          reason: existing.serviceName,
          documentRef: code,
        },
      });
    }

    const updated = await prisma.serviceRequest.update({
      where: { id: parsed.id },
      data: {
        status: parsed.status as ServiceRequestStatus,
        handledBy: user.id,
        resultNote,
        resultFileKey,
        resultFileName,
        completedAt: parsed.status === 'READY' ? new Date() : existing.completedAt,
      },
    });

    // Notify student when Registrar signs & issues or rejects
    if (parsed.status === 'READY' || parsed.status === 'REJECTED') {
      await notifyStaffUser({
        userId: existing.student.user.id,
        title:
          parsed.status === 'READY'
            ? `Документ подписан и готов (${existing.requestNumber})`
            : `Заявка ${existing.requestNumber} отклонена`,
        body:
          parsed.status === 'READY'
            ? `${existing.serviceName} подписан(а) Офис-регистратором с QR-кодом${issuedCode ? ` (${issuedCode})` : ''}. Откройте раздел «Справки (ЦОО)» для скачивания.`
            : resultNote || existing.serviceName,
        link: '/services',
        type: 'SERVICE_DECISION',
      });
    }

    return NextResponse.json({
      request: updated,
      verificationCode: issuedCode,
      verifyUrl,
    });
  } catch (err) {
    console.error('[Services PATCH]', err);
    return NextResponse.json({ error: 'Ошибка подписания / обновления заявки' }, { status: 400 });
  }
}
