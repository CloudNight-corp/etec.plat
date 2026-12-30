import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName, formatSemesterPeriod } from '@/lib/file-name';
import { calculateStreamSummary } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { generateStatementPdf, generateStatementXlsx } from '@/lib/reports';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'DEPT_HEAD', 'REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const streamId = searchParams.get('streamId') || '';
  const format = searchParams.get('format') === 'xlsx' ? 'xlsx' : 'pdf';

  const stream = await prisma.stream.findUnique({
    where: { id: streamId },
    include: {
      subject: true,
      group: true,
      teacher: { select: { fullName: true } },
    },
  });

  if (!stream) {
    return NextResponse.json({ error: 'Учебный поток не найден' }, { status: 404 });
  }

  const students = await prisma.student.findMany({
    where: {
      groupId: stream.groupId,
      status: 'ACTIVE',
      ...(stream.subgroup > 0 ? { subgroup: stream.subgroup } : {}),
    },
    include: {
      user: { select: { fullName: true, iin: true } },
      grades: { where: { streamId: stream.id } },
    },
    orderBy: { user: { fullName: 'asc' } },
  });

  const rows = students.map((st, idx) => {
    const sum = calculateStreamSummary(st.grades, stream.subject.controlForm);
    return {
      index: idx + 1,
      fullName: st.user.fullName,
      iin: st.user.iin,
      pk1: sum.pk1,
      pk2: sum.pk2,
      rd: sum.rd,
      admittedToExam: sum.admittedToExam,
      exam: sum.exam,
      finalScore: sum.finalScore,
      letter: sum.letter,
      gpa: sum.gpa,
    };
  });

  const reportData = {
    streamCode: stream.code,
    subjectName: cleanSubjectDisplayName(stream.subject.nameRu),
    subjectCode: stream.subject.code,
    credits: stream.subject.credits,
    groupName: stream.group.name,
    teacherName: stream.teacher.fullName,
    semester: stream.semester,
    academicYear: stream.academicYear,
    generatedAt: new Date(),
    rows,
  };

  const subjClean = cleanSubjectDisplayName(stream.customTitleRu || stream.subject.nameRu);
  const periodLabel = formatSemesterPeriod(stream.semester, stream.academicYear);

  if (format === 'xlsx') {
    const buf = await generateStatementXlsx(reportData);
    const fileName = buildPortalFileName({
      kind: 'JOURNAL',
      ext: 'xlsx',
      groupName: stream.group.name,
      subjectName: subjClean,
      period: periodLabel,
    });
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
      },
    });
  }

  const buf = await generateStatementPdf(reportData);
  const pdfFileName = buildPortalFileName({
    kind: 'JOURNAL',
    ext: 'pdf',
    groupName: stream.group.name,
    subjectName: subjClean,
    period: periodLabel,
  });
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': buildContentDisposition(pdfFileName, 'inline'),
    },
  });
}
