import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { calculateCumulativeGpa, calculateStreamSummary } from '@/lib/grading';
import { prisma } from '@/lib/prisma';
import { generateTranscriptPdf } from '@/lib/reports';
import { AppLocale, pickLocalized, pickLocalizedQualification } from '@/lib/utils';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const rawLocale = searchParams.get('locale');
  const locale: AppLocale =
    rawLocale === 'kk' || rawLocale === 'en' ? rawLocale : 'ru';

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

  const streams = await prisma.stream.findMany({
    where: {
      groupId: student.groupId,
      OR: [{ subgroup: 0 }, { subgroup: student.subgroup }],
    },
    include: {
      subject: true,
      grades: { where: { studentId: student.id } },
    },
    orderBy: [{ academicYear: 'asc' }, { semester: 'asc' }],
  });

  const rows = streams.map((s) => {
    const sum = calculateStreamSummary(s.grades, s.subject.controlForm);
    const traditional =
      locale === 'kk'
        ? sum.traditionalKk
        : locale === 'en'
        ? sum.traditionalEn
        : sum.traditionalRu;

    return {
      semester: s.semester,
      subjectCode: s.subject.code,
      subjectName: pickLocalized(s.subject, locale),
      credits: s.subject.credits,
      finalScore: sum.finalScore,
      letter: sum.letter,
      gpa: sum.gpa,
      traditional,
    };
  });

  const cumulativeGpa = calculateCumulativeGpa(
    rows.map((r) => ({ gpa: r.gpa, credits: r.credits }))
  );

  const code = `TR-${new Date().getFullYear()}-${crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
  const appUrl = process.env.APP_URL || 'http://localhost:3000';
  const verifyUrl = `${appUrl}/verify/${code}`;

  await prisma.documentVerification.create({
    data: {
      code,
      docType: 'TRANSCRIPT',
      studentId: student.id,
      issuedBy: user.id,
      locale,
      payloadJson: {
        studentName: student.user.fullName,
        iin: student.user.iin,
        groupName: student.group.name,
        specialtyCode: student.specialty.code,
        cumulativeGpa,
      },
    },
  });

  const pdfBuffer = await generateTranscriptPdf({
    locale,
    verificationCode: code,
    verifyUrl,
    studentName: student.user.fullName,
    iin: student.user.iin,
    groupName: student.group.name,
    specialtyCode: student.specialty.code,
    specialtyName: pickLocalized(student.specialty, locale),
    qualificationName: pickLocalizedQualification(student.specialty, locale),
    fundingType: student.fundingType,
    course: student.course,
    cumulativeGpa,
    issuedAt: new Date(),
    rows,
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(
        `Transcript_${student.user.iin}_${locale}.pdf`
      )}`,
    },
  });
}
