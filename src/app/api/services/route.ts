import { DocumentType, Prisma, ServiceRequestStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, verifyPassword } from '@/lib/auth';
import {
  buildCanonicalSignText,
  computePortalHmacSeal,
  formatSignatureSnippet,
  generateDocId,
  resolvePublicBaseUrl,
  sha256Hex,
} from '@/lib/document-signing';
import { buildPortalFileName, shortPersonName } from '@/lib/file-name';
import { notifyRoleGroup, notifyStaffUser } from '@/lib/notifications';
import { formatAuditActorLabel, getDisplayPosition, maskIinLast4 } from '@/lib/person-identity';
import { prisma } from '@/lib/prisma';
import {
  checkSigningPermission,
  classifyServiceRequestCategory,
  doesCertFioMatchProfile,
  parseSigningRights,
  SIGNING_RIGHTS_SETTING_KEY,
  type SignableDocCategory,
} from '@/lib/signing-rights';

function extractCodeFromFileKey(fileKey: string | null): string | null {
  if (!fileKey) return null;
  const m = /[?&]code=([^&]+)/.exec(fileKey);
  return m ? decodeURIComponent(m[1]) : null;
}

async function loadSigningRights() {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: SIGNING_RIGHTS_SETTING_KEY },
  });
  return parseSigningRights(setting?.value);
}

function validateStudentForCertificate(student: {
  status: string;
  user: { fullName: string; iin: string };
  group: { name: string } | null;
}): string | null {
  if (student.status !== 'ACTIVE') {
    const label =
      student.status === 'EXPELLED'
        ? 'студент отчислен'
        : student.status === 'ACADEMIC_LEAVE'
          ? 'студент в академическом отпуске'
          : 'студент выпустился';
    return `Подписание невозможно: ${label}.`;
  }
  const digits = String(student.user.iin || '').replace(/\D/g, '');
  if (digits.length !== 12) {
    return 'Подписание невозможно: у студента отсутствует корректный ИИН (12 цифр).';
  }
  if (!student.group?.name) {
    return 'Подписание невозможно: не указана учебная группа студента.';
  }
  return null;
}

function extractDesiredFioFromServiceName(serviceName: string): string {
  const m = /→\s*(.+)$/.exec(serviceName);
  return m ? m[1].trim() : '';
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action');

  // Pre-build deterministic signing payload & DOC ID for NCALayer (НУЦ РК) signing
  if (action === 'SIGN_PAYLOAD') {
    const id = searchParams.get('id') || '';
    const docKind = searchParams.get('docKind') === 'TRANSCRIPT' ? 'TRANSCRIPT' : 'CERTIFICATE';
    const purpose = searchParams.get('purpose') || 'PSC';

    const [existing, rights] = await Promise.all([
      prisma.serviceRequest.findUnique({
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
      }),
      loadSigningRights(),
    ]);

    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }

    const docCategory = classifyServiceRequestCategory(existing);
    const perm = checkSigningPermission({ user, docCategory, rights });
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.reason || 'Нет права подписи.' }, { status: 403 });
    }

    const validationErr = validateStudentForCertificate(existing.student);
    if (validationErr) {
      return NextResponse.json({ error: validationErr }, { status: 400 });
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
      orderNumberMissing: Boolean(perm.orderNumberMissing),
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
        docCategory: classifyServiceRequestCategory(r),
        verificationCode: code,
        signatureType: typeof payload.signatureType === 'string' ? payload.signatureType : null,
        signerName: typeof payload.signerName === 'string' ? payload.signerName : r.handler?.fullName || null,
        revoked: Boolean(payload.revoked),
        revokedReason: typeof payload.revokedReason === 'string' ? payload.revokedReason : null,
        replacedByRequestNumber:
          typeof payload.replacedByRequestNumber === 'string' ? payload.replacedByRequestNumber : null,
      };
    });

    return NextResponse.json({ role: user.role, studentId: st.id, requests: enriched });
  }

  const rights = await loadSigningRights();
  const categories: SignableDocCategory[] = [
    'CERTIFICATE_STUDY',
    'CERTIFICATE_MILITARY',
    'CERTIFICATE_SOCIAL',
    'PROFILE_FIO',
    'DUPLICATE_CARD',
  ];
  const signingPermissions: Record<string, boolean> = {};
  let orderNumberMissing = false;
  for (const cat of categories) {
    const perm = checkSigningPermission({ user, docCategory: cat, rights });
    signingPermissions[cat] = perm.allowed;
    if (perm.allowed && perm.orderNumberMissing) orderNumberMissing = true;
  }

  const hasAnyAccess =
    ['REGISTRAR', 'ADMIN', 'DIRECTOR'].includes(user.role) ||
    Object.values(signingPermissions).some(Boolean);
  if (!hasAnyAccess) {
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
    const docCategory = classifyServiceRequestCategory(r);
    const validationError =
      docCategory.startsWith('CERTIFICATE_') ? validateStudentForCertificate(r.student) : null;

    return {
      ...r,
      // Mask IIN in list (last 4 digits only — full IIN is shown only inside certificate PDF/preview)
      student: {
        ...r.student,
        user: {
          fullName: r.student.user.fullName,
          iin: maskIinLast4(r.student.user.iin),
        },
      },
      docCategory,
      canSignThis: Boolean(signingPermissions[docCategory]),
      validationError,
      desiredFio: docCategory === 'PROFILE_FIO' ? extractDesiredFioFromServiceName(r.serviceName) : null,
      verificationCode: code,
      signatureType: typeof payload.signatureType === 'string' ? payload.signatureType : null,
      signerName: typeof payload.signerName === 'string' ? payload.signerName : r.handler?.fullName || null,
      revoked: Boolean(payload.revoked),
      revokedReason: typeof payload.revokedReason === 'string' ? payload.revokedReason : null,
      replacedByRequestNumber:
        typeof payload.replacedByRequestNumber === 'string' ? payload.replacedByRequestNumber : null,
      replacedByCode: typeof payload.replacedByCode === 'string' ? payload.replacedByCode : null,
    };
  });

  return NextResponse.json({
    role: user.role,
    signingPermissions,
    orderNumberMissing,
    requests: enriched,
  });
}

const createServiceSchema = z.object({
  category: z.string().trim().min(2),
  serviceName: z.string().trim().min(3),
  comment: z.string().optional(),
});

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
      `Новая заявка в ЦОО: ${requestNumber}`,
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
  action: z
    .enum([
      'UPDATE_STATUS',
      'REVOKE_AND_REISSUE',
      'APPROVE_FIO_CHANGE',
      'REJECT_REQUEST',
      'MARK_DUPLICATE_ISSUED',
    ])
    .optional(),
  status: z.enum(['NEW', 'IN_PROGRESS', 'READY', 'REJECTED']).optional(),
  resultNote: z.string().optional(),
  reason: z.string().optional(),
  attachAutoDoc: z.enum(['CERTIFICATE', 'TRANSCRIPT', 'NONE']).optional(),
  purpose: z.enum(['PSC', 'MILITARY', 'SOCIAL', 'GENERAL']).optional(),
  signatureType: z.enum(['NCALAYER_CMS', 'PORTAL_SEAL']).optional(),
  docId: z.string().trim().optional(),
  signedAtIso: z.string().optional(),
  canonicalText: z.string().optional(),
  cmsSignature: z.string().optional(),
  certSubjectFio: z.string().optional(),
  certValidTo: z.string().optional(),
  confirmPassword: z.string().optional(),
  confirmPin: z.string().optional(),
});

async function verifySignerSecret(
  user: { passwordHash: string; pinHash?: string | null },
  confirmPassword?: string,
  confirmPin?: string
): Promise<boolean> {
  if (confirmPassword && (await verifyPassword(confirmPassword, user.passwordHash))) {
    return true;
  }
  if (confirmPin && user.pinHash && (await verifyPassword(confirmPin, user.pinHash))) {
    return true;
  }
  return false;
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const parsed = updateServiceSchema.parse(await req.json());
    const [existing, rights] = await Promise.all([
      prisma.serviceRequest.findUnique({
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
      }),
      loadSigningRights(),
    ]);

    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }

    const docCategory = classifyServiceRequestCategory(existing);
    const perm = checkSigningPermission({ user, docCategory, rights });
    if (!perm.allowed) {
      return NextResponse.json(
        { error: perm.reason || 'У вас нет права подписи/рассмотрения этого документа.' },
        { status: 403 }
      );
    }

    const actorLabel = formatAuditActorLabel(user);
    const signerPosition =
      perm.positionRu ||
      getDisplayPosition(user.widgetConfigJson, 'ru', true) ||
      (user.role === 'REGISTRAR' ? 'Офис-регистратор' : 'Администратор');

    // =========================================================================
    // Б-61: Одобрить смену ФИО (меняет ФИО везде, оценки и ведомости сохраняются)
    // =========================================================================
    if (parsed.action === 'APPROVE_FIO_CHANGE') {
      if (docCategory !== 'PROFILE_FIO') {
        return NextResponse.json({ error: 'Это не заявление на смену ФИО.' }, { status: 400 });
      }
      const desiredFio = extractDesiredFioFromServiceName(existing.serviceName);
      if (desiredFio.length < 3) {
        return NextResponse.json({ error: 'Не удалось определить новое ФИО из заявления.' }, { status: 400 });
      }
      const oldFio = existing.student.user.fullName;

      await prisma.$transaction([
        prisma.user.update({
          where: { id: existing.student.user.id },
          data: { fullName: desiredFio },
        }),
        prisma.serviceRequest.update({
          where: { id: existing.id },
          data: {
            status: 'READY',
            handledBy: user.id,
            completedAt: new Date(),
            resultNote: `Одобрено (${actorLabel}): ФИО изменено с «${oldFio}» на «${desiredFio}».`,
          },
        }),
        prisma.auditLog.create({
          data: {
            actorId: user.id,
            action: `Одобрена смена ФИО студента (${actorLabel}): было «${oldFio}», стало «${desiredFio}»`,
            entityType: 'User',
            entityId: existing.student.user.id,
            oldValueJson: { fullName: oldFio, requestNumber: existing.requestNumber },
            newValueJson: { fullName: desiredFio, requestNumber: existing.requestNumber },
          },
        }),
      ]);

      await notifyStaffUser({
        userId: existing.student.user.id,
        title: `Смена ФИО одобрена (${existing.requestNumber})`,
        body: `Ваше ФИО обновлено: «${oldFio}» → «${desiredFio}». Все оценки и документы сохранены.`,
        link: '/profile',
        type: 'SERVICE_DECISION',
      });

      return NextResponse.json({ ok: true, oldFio, newFio: desiredFio });
    }

    // =========================================================================
    // Б-61: Отметить дубликат студенческого билета выданным
    // =========================================================================
    if (parsed.action === 'MARK_DUPLICATE_ISSUED') {
      const note = `Выдан (${actorLabel}) ${new Date().toLocaleDateString('ru-RU')}.`;
      const updated = await prisma.serviceRequest.update({
        where: { id: existing.id },
        data: {
          status: 'READY',
          handledBy: user.id,
          completedAt: existing.completedAt || new Date(),
          resultNote: note,
        },
      });
      await notifyStaffUser({
        userId: existing.student.user.id,
        title: `Дубликат выдан (${existing.requestNumber})`,
        body: `${existing.serviceName} — отмечено как выданное.`,
        link: '/services',
        type: 'SERVICE_DECISION',
      });
      return NextResponse.json({ ok: true, request: updated });
    }

    // =========================================================================
    // Б-61: Отклонить заявку
    // =========================================================================
    if (parsed.action === 'REJECT_REQUEST' || parsed.status === 'REJECTED') {
      const reason = (parsed.reason || parsed.resultNote || 'Заявка отклонена').trim();
      const updated = await prisma.serviceRequest.update({
        where: { id: existing.id },
        data: {
          status: 'REJECTED',
          handledBy: user.id,
          resultNote: `Отклонено (${actorLabel}): ${reason}`,
        },
      });
      await notifyStaffUser({
        userId: existing.student.user.id,
        title: `Заявка ${existing.requestNumber} отклонена`,
        body: reason,
        link: '/services',
        type: 'SERVICE_DECISION',
      });
      return NextResponse.json({ ok: true, request: updated });
    }

    // =========================================================================
    // Б-60: Аннулировать старую справку и выдать новую (старая справка НЕ меняется!)
    // =========================================================================
    if (parsed.action === 'REVOKE_AND_REISSUE') {
      const oldCode = extractCodeFromFileKey(existing.resultFileKey);
      if (!oldCode) {
        return NextResponse.json({ error: 'У этой заявки нет выданной справки для аннулирования.' }, { status: 400 });
      }
      const oldDoc = await prisma.documentVerification.findUnique({ where: { code: oldCode } });
      if (!oldDoc) {
        return NextResponse.json({ error: 'Запись проверки справки не найдена.' }, { status: 404 });
      }
      const oldPayload = (oldDoc.payloadJson && typeof oldDoc.payloadJson === 'object'
        ? oldDoc.payloadJson
        : {}) as Record<string, unknown>;
      if (oldPayload.revoked) {
        return NextResponse.json({ error: 'Эта справка уже аннулирована.' }, { status: 409 });
      }

      const validationErr = validateStudentForCertificate(existing.student);
      if (validationErr) {
        return NextResponse.json({ error: validationErr }, { status: 400 });
      }

      if (parsed.confirmPassword || parsed.confirmPin) {
        const okSecret = await verifySignerSecret(user, parsed.confirmPassword, parsed.confirmPin);
        if (!okSecret) {
          return NextResponse.json({ error: 'Неверный пароль или PIN для подтверждения.' }, { status: 400 });
        }
      }

      const revokeReason = (parsed.reason || 'Неверно указан подписавший').trim();
      const totalCount = await prisma.serviceRequest.count();
      const newRequestNumber = `ЦОО-${new Date().getFullYear()}-${String(totalCount + 1).padStart(4, '0')}`;
      const newCode = generateDocId('CERT');
      const signedAtIso = new Date().toISOString();
      const purposeParam =
        (typeof oldPayload.purpose === 'string' ? oldPayload.purpose : parsed.purpose) || 'PSC';

      const canonicalText = buildCanonicalSignText({
        docId: newCode,
        docType: 'ENROLLMENT_CERT',
        requestNumber: newRequestNumber,
        studentName: existing.student.user.fullName,
        iin: existing.student.user.iin,
        groupName: existing.student.group.name,
        specialtyCode: existing.student.specialty.code,
        purpose: purposeParam,
        signerName: user.fullName,
        signedAtIso,
      });
      const contentHash = sha256Hex(canonicalText);
      const portalSeal = computePortalHmacSeal(canonicalText);

      const newFileName = buildPortalFileName({
        kind: 'CERTIFICATE',
        ext: 'pdf',
        personName: shortPersonName(existing.student.user.fullName),
        docNumber: newRequestNumber,
      });

      const newPayload = {
        docId: newCode,
        requestNumber: newRequestNumber,
        serviceName: existing.serviceName,
        purpose: purposeParam,
        studentName: existing.student.user.fullName,
        iin: existing.student.user.iin,
        groupName: existing.student.group.name,
        course: existing.student.course,
        specialtyCode: existing.student.specialty.code,
        specialtyName: existing.student.specialty.nameRu,
        fundingType: existing.student.fundingType,
        admissionYear: existing.student.admissionYear,
        signatureType: 'PORTAL_SEAL',
        signerName: user.fullName,
        signerRole: signerPosition,
        signedAt: signedAtIso,
        contentHash,
        portalSeal,
        replacesCode: oldCode,
        replacesRequestNumber: existing.requestNumber,
      };

      const revokedOldPayload = {
        ...oldPayload,
        revoked: true,
        revokedAt: signedAtIso,
        revokedBy: user.id,
        revokedByName: actorLabel,
        revokedReason: revokeReason,
        replacedByCode: newCode,
        replacedByRequestNumber: newRequestNumber,
      };

      await prisma.$transaction([
        // Mark old verification as revoked (DO NOT change old signerName/requestNumber!)
        prisma.documentVerification.update({
          where: { code: oldCode },
          data: { payloadJson: revokedOldPayload as unknown as Prisma.InputJsonValue },
        }),
        // Create new verification
        prisma.documentVerification.create({
          data: {
            code: newCode,
            docType: 'ENROLLMENT_CERT',
            studentId: existing.studentId,
            issuedBy: user.id,
            locale: 'ru',
            issuedAt: new Date(signedAtIso),
            payloadJson: newPayload as unknown as Prisma.InputJsonValue,
          },
        }),
        // Create new ServiceRequest for the reissued certificate
        prisma.serviceRequest.create({
          data: {
            requestNumber: newRequestNumber,
            studentId: existing.studentId,
            category: existing.category,
            serviceName: existing.serviceName,
            comment: `Выдана взамен аннулированной справки № ${existing.requestNumber} (${revokeReason})`,
            status: 'READY',
            handledBy: user.id,
            completedAt: new Date(signedAtIso),
            resultFileKey: `/api/reports/certificate?code=${encodeURIComponent(newCode)}`,
            resultFileName: newFileName,
            resultNote: `Подтверждено в etecSpace: ${user.fullName} (${signerPosition}). Взамен аннулированной № ${existing.requestNumber}.`,
          },
        }),
        prisma.auditLog.create({
          data: {
            actorId: user.id,
            action: `Справка № ${existing.requestNumber} аннулирована (${revokeReason}), выдана новая № ${newRequestNumber} (${actorLabel})`,
            entityType: 'DOCUMENT',
            entityId: newCode,
            oldValueJson: { oldCode, oldRequestNumber: existing.requestNumber },
            newValueJson: { newCode, newRequestNumber, revokeReason },
          },
        }),
      ]);

      await notifyStaffUser({
        userId: existing.student.user.id,
        title: `Справка № ${existing.requestNumber} аннулирована — выдана новая № ${newRequestNumber}`,
        body: `Причина: ${revokeReason}. Новая справка № ${newRequestNumber} уже доступна для скачивания в разделе «Справки (ЦОО)».`,
        link: '/services',
        type: 'SERVICE_DECISION',
      });

      return NextResponse.json({
        ok: true,
        revokedCode: oldCode,
        newCode,
        newRequestNumber,
      });
    }

    // =========================================================================
    // Б-59: Подписать документ (NCALayer ЭЦП или Подтвердить на портале) / обновить статус
    // =========================================================================
    const targetStatus = (parsed.status || existing.status) as ServiceRequestStatus;
    let resultFileKey = existing.resultFileKey;
    let resultFileName = existing.resultFileName;
    let issuedCode: string | null = null;
    let verifyUrl: string | null = null;
    let resultNote = parsed.resultNote ?? existing.resultNote;

    if (
      targetStatus === 'READY' &&
      (parsed.attachAutoDoc === 'CERTIFICATE' || parsed.attachAutoDoc === 'TRANSCRIPT')
    ) {
      const validationErr = validateStudentForCertificate(existing.student);
      if (validationErr) {
        return NextResponse.json({ error: validationErr }, { status: 400 });
      }

      // Require password or PIN confirmation on signing
      if (parsed.confirmPassword !== undefined || parsed.confirmPin !== undefined) {
        const okSecret = await verifySignerSecret(user, parsed.confirmPassword, parsed.confirmPin);
        if (!okSecret) {
          return NextResponse.json(
            { error: 'Неверный пароль или PIN для подтверждения подписи.' },
            { status: 400 }
          );
        }
      }

      const isCert = parsed.attachAutoDoc === 'CERTIFICATE';
      const docType: DocumentType = isCert ? 'ENROLLMENT_CERT' : 'TRANSCRIPT';
      const purposeParam = parsed.purpose || 'PSC';
      const code =
        parsed.docId && /^ETEC-[A-Z]+-\d{4}-[A-F0-9]+$/i.test(parsed.docId)
          ? parsed.docId
          : generateDocId(isCert ? 'CERT' : 'TR');
      const signedAtIso = parsed.signedAtIso || new Date().toISOString();

      const isNca =
        parsed.signatureType === 'NCALAYER_CMS' &&
        Boolean(parsed.cmsSignature && parsed.cmsSignature.trim().length > 20);

      // Б-59: If NCALayer certificate FIO is provided, verify it matches profile FIO!
      if (isNca && parsed.certSubjectFio) {
        if (!doesCertFioMatchProfile(parsed.certSubjectFio, user.fullName)) {
          return NextResponse.json(
            {
              error: `ФИО в сертификате ЭЦП («${parsed.certSubjectFio}») не совпадает с ФИО в профиле («${user.fullName}»). Подписание отменено.`,
            },
            { status: 400 }
          );
        }
      }

      const effectiveSignerName =
        isNca && parsed.certSubjectFio ? parsed.certSubjectFio.trim() : user.fullName;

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
          signerName: effectiveSignerName,
          signedAtIso,
        });

      const contentHash = sha256Hex(canonicalText);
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
        signerName: effectiveSignerName,
        signerRole: signerPosition,
        signedAt: signedAtIso,
        contentHash,
        portalSeal,
        certSubjectFio: isNca ? parsed.certSubjectFio : undefined,
        certValidTo: isNca ? parsed.certValidTo : undefined,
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
        const certLabel =
          purposeParam === 'MILITARY'
            ? 'Справка для военкомата'
            : purposeParam === 'SOCIAL'
              ? 'Справка для соцзащиты'
              : 'Справка с места учёбы';
        resultFileKey = `/api/reports/certificate?code=${encodeURIComponent(code)}`;
        resultFileName = buildPortalFileName({
          kind: 'CERTIFICATE',
          ext: 'pdf',
          customTypeLabel: certLabel,
          personName: shortPersonName(existing.student.user.fullName),
          docNumber: existing.requestNumber,
        });
      } else {
        resultFileKey = `/api/reports/transcript?code=${encodeURIComponent(code)}&locale=ru`;
        resultFileName = buildPortalFileName({
          kind: 'TRANSCRIPT',
          ext: 'pdf',
          personName: shortPersonName(existing.student.user.fullName),
          groupName: existing.student.group.name,
        });
      }

      // Honest wording: NEVER call portal confirmation «ЭЦП»!
      resultNote =
        parsed.resultNote ||
        (isNca
          ? `Подписано ЭЦП НУЦ РК: ${effectiveSignerName} (${signerPosition}). Номер: ${existing.requestNumber}. Проверка по QR активна.`
          : `Подтверждено в etecSpace: ${effectiveSignerName} (${signerPosition}). Номер: ${existing.requestNumber}. Проверка по QR активна.`);

      await prisma.auditLog.create({
        data: {
          entityType: 'DOCUMENT',
          entityId: code,
          action: isNca
            ? `Документ подписан ЭЦП НУЦ РК (${actorLabel})`
            : `Документ подтверждён на портале etecSpace (${actorLabel})`,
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
        status: targetStatus,
        handledBy: user.id,
        resultNote,
        resultFileKey,
        resultFileName,
        completedAt: targetStatus === 'READY' ? new Date() : existing.completedAt,
      },
    });

    if (targetStatus === 'READY') {
      await notifyStaffUser({
        userId: existing.student.user.id,
        title: `Документ готов (${existing.requestNumber})`,
        body: `${existing.serviceName} готов(а) к скачиванию в разделе «Справки (ЦОО)».`,
        link: '/services',
        type: 'SERVICE_DECISION',
      });
    }

    return NextResponse.json({
      request: updated,
      verificationCode: issuedCode,
      verifyUrl,
      orderNumberMissing: Boolean(perm.orderNumberMissing),
    });
  } catch (err) {
    console.error('[Services PATCH]', err);
    return NextResponse.json({ error: 'Ошибка обработки заявки' }, { status: 400 });
  }
}
