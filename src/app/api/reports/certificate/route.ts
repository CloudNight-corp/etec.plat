import crypto from 'crypto';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getCurrentUser } from '@/lib/auth';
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
  const rawPurpose = searchParams.get('purpose') || 'PSC';
  const purpose = (['PSC', 'MILITARY', 'SOCIAL', 'GENERAL'].includes(rawPurpose)
    ? rawPurpose
    : 'PSC') as 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';
  const format = searchParams.get('format') || 'pdf';
  const isPreview = searchParams.get('preview') === '1' || format === 'preview';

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

  const code = isPreview
    ? `CERT-${new Date().getFullYear()}-PREVIEW`
    : `CERT-${new Date().getFullYear()}-${crypto
        .randomBytes(4)
        .toString('hex')
        .toUpperCase()}`;
  const appUrl = process.env.APP_URL || 'https://etec-platonus-kappa.vercel.app';
  const verifyUrl = `${appUrl}/verify/${code}`;
  const issuedAt = new Date();

  if (format === 'preview') {
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 160, margin: 1 });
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
        payloadJson: {
          purpose,
          studentName: student.user.fullName,
          iin: student.user.iin,
          groupName: student.group.name,
          course: student.course,
        },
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
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(
        `Spravka_${student.user.iin}.pdf`
      )}`,
    },
  });
}
