import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { generateEnrollmentCertPdf } from '@/lib/reports';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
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

  const code = `CERT-${new Date().getFullYear()}-${crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
  const appUrl = process.env.APP_URL || 'http://localhost:3000';
  const verifyUrl = `${appUrl}/verify/${code}`;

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
    issuedAt: new Date(),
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
