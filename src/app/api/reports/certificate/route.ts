import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName, shortPersonName } from '@/lib/file-name';
import {
  buildCanonicalSignText,
  computePortalHmacSeal,
  extractSignatureInfo,
  generateDocId,
  resolvePublicBaseUrl,
  sha256Hex,
  type SignedDocumentPayload,
} from '@/lib/document-signing';
import { prisma } from '@/lib/prisma';
import { generateEnrollmentCertPdf } from '@/lib/reports';

const PURPOSE_LABELS: Record<'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL', string> = {
  PSC: 'для предъявления в НАО «Государственная корпорация «Правительство для граждан» (ЦОН)',
  MILITARY: 'для предъявления в местные органы военного управления (военкомат)',
  SOCIAL: 'для предъявления в органы социальной защиты населения',
  GENERAL: 'для предъявления по месту требования',
};

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const existingCode = searchParams.get('code')?.trim() || '';
  const format = searchParams.get('format') || 'pdf';
  const isPreview = searchParams.get('preview') === '1' || format === 'preview';
  const appUrl = resolvePublicBaseUrl(req);

  // =========================================================================
  // MODE A: Serve an already-signed, permanent DocumentVerification by `code`
  // =========================================================================
  if (existingCode) {
    const doc = await prisma.documentVerification.findUnique({
      where: { code: existingCode },
      include: {
        student: {
          include: { user: true, group: true, specialty: true },
        },
        issuer: { select: { fullName: true, role: true } },
      },
    });
    if (!doc) {
      return NextResponse.json({ error: 'Подписанный документ не найден' }, { status: 404 });
    }
    if (
      user.role === 'STUDENT' &&
      user.studentProfile &&
      doc.studentId !== user.studentProfile.id
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (
      user.role === 'PARENT' &&
      !user.parentLinks.some((l) => l.studentId === doc.studentId)
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const payload = (doc.payloadJson && typeof doc.payloadJson === 'object'
      ? doc.payloadJson
      : {}) as SignedDocumentPayload;
    const purpose = (['PSC', 'MILITARY', 'SOCIAL', 'GENERAL'].includes(payload.purpose || '')
      ? payload.purpose
      : 'PSC') as 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';
    const verifyUrl = `${appUrl}/verify/${doc.code}`;
    const signature = extractSignatureInfo(doc.payloadJson, doc.issuer.fullName, doc.issuedAt);

    if (format === 'preview') {
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 170, margin: 1 });
      return NextResponse.json({
        preview: {
          verificationCode: doc.code,
          verifyUrl,
          qrDataUrl,
          requestNumber: payload.requestNumber || null,
          purpose,
          purposeText: PURPOSE_LABELS[purpose],
          studentId: doc.student.id,
          studentName: payload.studentName || doc.student.user.fullName,
          iin: payload.iin || doc.student.user.iin,
          course: payload.course ?? doc.student.course,
          groupName: payload.groupName || doc.student.group.name,
          specialtyCode: payload.specialtyCode || doc.student.specialty.code,
          specialtyNameRu: payload.specialtyName || doc.student.specialty.nameRu,
          specialtyNameKk: doc.student.specialty.nameKk,
          fundingType: payload.fundingType || doc.student.fundingType,
          admissionYear: payload.admissionYear ?? doc.student.admissionYear,
          issuedAt: doc.issuedAt.toISOString(),
          signed: true,
          signature,
          pdfPreviewUrl: `/api/reports/certificate?code=${encodeURIComponent(doc.code)}`,
          pdfDownloadUrl: `/api/reports/certificate?code=${encodeURIComponent(doc.code)}`,
        },
      });
    }

    const pdfBuffer = await generateEnrollmentCertPdf({
      verificationCode: doc.code,
      verifyUrl,
      requestNumber: payload.requestNumber,
      purpose,
      studentName: payload.studentName || doc.student.user.fullName,
      iin: payload.iin || doc.student.user.iin,
      course: payload.course ?? doc.student.course,
      groupName: payload.groupName || doc.student.group.name,
      specialtyCode: payload.specialtyCode || doc.student.specialty.code,
      specialtyName: payload.specialtyName || doc.student.specialty.nameRu,
      fundingType: payload.fundingType || doc.student.fundingType,
      admissionYear: payload.admissionYear ?? doc.student.admissionYear,
      issuedAt: doc.issuedAt,
      signature,
    });

    const certTypeLabel =
      purpose === 'MILITARY'
        ? 'Справка для военкомата'
        : purpose === 'SOCIAL'
          ? 'Справка для соцзащиты'
          : 'Справка с места учёбы';
    const fileName = buildPortalFileName({
      kind: 'CERTIFICATE',
      ext: 'pdf',
      customTypeLabel: certTypeLabel,
      personName: shortPersonName(payload.studentName || doc.student.user.fullName),
      docNumber: payload.requestNumber || undefined,
      date: doc.issuedAt,
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': buildContentDisposition(fileName, 'inline'),
      },
    });
  }

  // =========================================================================
  // MODE B: Live Preview (before Registrar signs) OR Direct Staff Issuance
  // =========================================================================
  const rawPurpose = searchParams.get('purpose') || 'PSC';
  const purpose = (['PSC', 'MILITARY', 'SOCIAL', 'GENERAL'].includes(rawPurpose)
    ? rawPurpose
    : 'PSC') as 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';

  let studentId = searchParams.get('studentId') || '';
  if (user.role === 'STUDENT' && user.studentProfile) {
    studentId = user.studentProfile.id;
  } else if (user.role === 'PARENT' && user.parentLinks[0]) {
    studentId = user.parentLinks[0].studentId;
  }

  if (!studentId) {
    return NextResponse.json({ error: 'Не указан студент' }, { status: 400 });
  }

  const student = await prisma.student.findUnique({
    where: { id: studentId },
    include: {
      user: true,
      group: true,
      specialty: true,
    },
  });
  if (!student) {
    return NextResponse.json({ error: 'Студент не найден' }, { status: 404 });
  }

  const code = isPreview ? `ETEC-CERT-${new Date().getFullYear()}-PREVIEW` : generateDocId('CERT');
  const verifyUrl = `${appUrl}/verify/${code}`;
  const issuedAt = new Date();
  const canonicalText = buildCanonicalSignText({
    docId: code,
    docType: 'ENROLLMENT_CERT',
    studentName: student.user.fullName,
    iin: student.user.iin,
    groupName: student.group.name,
    specialtyCode: student.specialty.code,
    purpose,
    signerName: user.fullName,
    signedAtIso: issuedAt.toISOString(),
  });
  const contentHash = sha256Hex(canonicalText);
  const portalSeal = computePortalHmacSeal(canonicalText);

  const payloadData: SignedDocumentPayload = {
    docId: code,
    purpose,
    studentName: student.user.fullName,
    iin: student.user.iin,
    groupName: student.group.name,
    course: student.course,
    specialtyCode: student.specialty.code,
    specialtyName: student.specialty.nameRu,
    fundingType: student.fundingType,
    admissionYear: student.admissionYear,
    signatureType: 'PORTAL_SEAL',
    signerName: user.fullName,
    signerRole: user.role === 'REGISTRAR' ? 'Офис-регистратор' : 'Сотрудник ЕТЭК',
    signedAt: issuedAt.toISOString(),
    contentHash,
    portalSeal,
  };
  const signature = extractSignatureInfo(payloadData, user.fullName, issuedAt);

  if (format === 'preview') {
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 170, margin: 1 });
    return NextResponse.json({
      preview: {
        verificationCode: code,
        verifyUrl,
        qrDataUrl,
        purpose,
        purposeText: PURPOSE_LABELS[purpose],
        studentId: student.id,
        studentName: student.user.fullName,
        iin: student.user.iin,
        course: student.course,
        groupName: student.group.name,
        specialtyCode: student.specialty.code,
        specialtyNameRu: student.specialty.nameRu,
        specialtyNameKk: student.specialty.nameKk,
        fundingType: student.fundingType,
        admissionYear: student.admissionYear,
        issuedAt: issuedAt.toISOString(),
        signed: false,
        signature,
        pdfPreviewUrl: `/api/reports/certificate?studentId=${student.id}&purpose=${purpose}&preview=1`,
        pdfDownloadUrl: `/api/reports/certificate?studentId=${student.id}&purpose=${purpose}`,
      },
    });
  }

  if (!isPreview) {
    await prisma.documentVerification.create({
      data: {
        code,
        docType: 'ENROLLMENT_CERT',
        studentId: student.id,
        issuedBy: user.id,
        locale: 'ru',
        issuedAt,
        payloadJson: payloadData as unknown as Prisma.InputJsonValue,
      },
    });
  }

  const pdfBuffer = await generateEnrollmentCertPdf({
    verificationCode: code,
    verifyUrl,
    purpose,
    studentName: student.user.fullName,
    iin: student.user.iin,
    course: student.course,
    groupName: student.group.name,
    specialtyCode: student.specialty.code,
    specialtyName: student.specialty.nameRu,
    fundingType: student.fundingType,
    admissionYear: student.admissionYear,
    issuedAt,
    signature,
  });

  const certTypeLabel =
    purpose === 'MILITARY'
      ? 'Справка для военкомата'
      : purpose === 'SOCIAL'
        ? 'Справка для соцзащиты'
        : 'Справка с места учёбы';
  const fileName = buildPortalFileName({
    kind: 'CERTIFICATE',
    ext: 'pdf',
    customTypeLabel: certTypeLabel,
    personName: shortPersonName(student.user.fullName),
    date: issuedAt,
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': buildContentDisposition(fileName, 'inline'),
    },
  });
}
