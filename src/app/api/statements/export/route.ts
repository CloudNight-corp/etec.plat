import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName } from '@/lib/file-name';
import { compareKzRu } from '@/lib/kz-sort';
import { extractContingentMeta } from '@/lib/contingent-meta';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { generateStatementPdf } from '@/lib/reports';
import {
  buildStatementSubjectHeader,
  resolveOutcomesForStatement,
} from '@/lib/rup-outcomes';
import {
  getBindingForStatement,
  getRupOutcomesCatalog,
} from '@/lib/rup-outcomes-db';
import {
  generateOrder130CreditXlsx,
  generateOrder130ExamXlsx,
} from '@/lib/statements-export';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (
    !['TEACHER', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'CURATOR', 'ADMIN'].includes(
      user.role
    )
  ) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const statementId = searchParams.get('statementId');
  const format = searchParams.get('format') || 'xlsx';
  const scope = (searchParams.get('scope') || 'all').toLowerCase(); // all | regular | distance
  const studentIdsParam = (searchParams.get('studentIds') || '').trim();
  const filterStudentIds = studentIdsParam
    ? new Set(studentIdsParam.split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  if (!statementId) {
    return NextResponse.json({ error: 'statementId обязателен' }, { status: 400 });
  }

  const stmt = await prisma.gradeStatement.findUnique({
    where: { id: statementId },
    include: {
      stream: {
        include: {
          subject: true,
          group: { include: { specialty: true } },
          teacher: { select: { fullName: true } },
        },
      },
      rows: {
        include: {
          student: {
            include: {
              user: { select: { fullName: true, iin: true, widgetConfigJson: true } },
            },
          },
        },
        orderBy: { student: { user: { fullName: 'asc' } } },
      },
    },
  });

  if (!stmt) {
    return NextResponse.json({ error: 'Ведомость не найдена' }, { status: 404 });
  }

  const isRowDistance = (row: (typeof stmt.rows)[number]) => {
    const meta = extractContingentMeta(row.student.user.widgetConfigJson);
    return (
      /дистанц/i.test(row.student.studyForm || '') ||
      Boolean(meta?.specialCategories.includes('DISTANCE_LEARNING'))
    );
  };

  let exportRows = (filterStudentIds
    ? stmt.rows.filter((r) => filterStudentIds.has(r.studentId))
    : [...stmt.rows]
  ).sort((a, b) => compareKzRu(a.student.user.fullName, b.student.user.fullName));

  if (!filterStudentIds) {
    if (scope === 'regular') {
      exportRows = exportRows.filter((r) => !isRowDistance(r));
    } else if (scope === 'distance') {
      exportRows = exportRows.filter((r) => isRowDistance(r));
    }
  }

  const isIndividualExport = Boolean(filterStudentIds && exportRows.length > 0);
  const isDistanceExport = !isIndividualExport && scope === 'distance';
  const exportNumber = isIndividualExport
    ? `${stmt.number} (Инд.)`
    : isDistanceExport
    ? `${stmt.number} (ДО)`
    : stmt.number;
  const filenameSuffix = isDistanceExport ? '_DO' : isIndividualExport ? '_IND' : '';

  const cleanSubjName = cleanSubjectDisplayName(
    stmt.stream.group.language === 'kk'
      ? stmt.stream.customTitleKk || stmt.stream.subject.nameKk || stmt.stream.subject.nameRu
      : stmt.stream.customTitleRu || stmt.stream.subject.nameRu
  );
  const effectiveHoursTotal =
    stmt.stream.customHoursTotal ?? stmt.stream.subject.hoursTotal;
  const siblingStmts = await prisma.gradeStatement.findMany({
    where: { streamId: stmt.streamId },
    select: { type: true },
  });
  const courseworkApplies =
    stmt.stream.courseworkEnabled &&
    (stmt.type === 'CREDIT' || !siblingStmts.some((s) => s.type === 'CREDIT'));
  const [rupCatalog, manualBinding] = await Promise.all([
    getRupOutcomesCatalog(),
    getBindingForStatement(stmt.id, stmt.streamId),
  ]);
  const resolvedRo = resolveOutcomesForStatement({
    catalog: rupCatalog,
    groupName: stmt.stream.group.name,
    specialtyCode: stmt.stream.group.specialty?.code,
    admissionYear: stmt.stream.group.admissionYear,
    subjectName: cleanSubjName,
    manualBinding,
  });
  const subjHeader = buildStatementSubjectHeader({
    subjectName: cleanSubjName,
    module: resolvedRo.module,
    activeOutcomes: resolvedRo.activeOutcomes,
  });

  if (format === 'pdf') {
    const buffer = await generateStatementPdf({
      streamCode: stmt.stream.code,
      subjectCode: stmt.stream.subject.code,
      subjectName: subjHeader.fullLine,
      credits: stmt.stream.subject.credits,
      groupName: stmt.stream.group.name,
      teacherName: stmt.stream.teacher.fullName,
      semester: stmt.stream.semester,
      academicYear: stmt.stream.academicYear,
      generatedAt: new Date(),
      courseworkEnabled: courseworkApplies,
      courseworkHours: stmt.stream.courseworkHours,
      hoursTotal: effectiveHoursTotal,
      rows: exportRows.map((r, i) => ({
        index: i + 1,
        fullName: r.student.user.fullName,
        iin: r.student.user.iin,
        pk1: r.admissionRating,
        pk2: r.admissionRating,
        rd: r.roAvg ?? r.admissionRating,
        courseworkScore: r.courseworkScore,
        admittedToExam: r.admissionRating === null || r.admissionRating >= 50,
        exam: stmt.type === 'EXAM' ? r.examTotalScore : r.creditScore,
        finalScore: r.finalScore,
        letter: r.letter,
        gpa: r.gpa,
      })),
    });

    const pdfFileName = buildPortalFileName({
      kind: stmt.type === 'EXAM' ? 'EXAM_STATEMENT' : 'CREDIT_STATEMENT',
      ext: 'pdf',
      docNumber: exportNumber,
      groupName: stmt.stream.group.name,
      subjectName: cleanSubjName,
      statusTag: filenameSuffix ? filenameSuffix.replace(/^_+/, '') : undefined,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': buildContentDisposition(pdfFileName, 'attachment'),
      },
    });
  }

  const specText = `${stmt.stream.group.specialty.code} ${stmt.stream.group.specialty.nameRu}`;

  if (stmt.type === 'EXAM') {
    const buffer = await generateOrder130ExamXlsx({
      number: exportNumber,
      subjectCode: stmt.stream.subject.code,
      subjectName: cleanSubjName,
      formattedSubjectLine: subjHeader.fullLine,
      course: stmt.stream.group.course,
      semester: stmt.stream.semester,
      groupName: stmt.stream.group.name,
      specialtyText: specText,
      qualificationText: stmt.stream.group.specialty.qualificationRu,
      examinerName: stmt.stream.teacher.fullName,
      examDate: stmt.examDate,
      writtenStart: stmt.writtenStart,
      writtenEnd: stmt.writtenEnd,
      oralStart: stmt.oralStart,
      oralEnd: stmt.oralEnd,
      totalDurationMinutes: stmt.totalDurationMinutes,
      rows: exportRows.map((r, i) => ({
        index: i + 1,
        fullName: r.student.user.fullName,
        admissionRating: r.admissionRating,
        ticketNumber: r.ticketNumber,
        writtenScore: r.writtenScore,
        oralScore: r.oralScore,
        examTotalScore: r.examTotalScore,
        finalScore: r.finalScore,
        letter: r.letter,
        gpa: r.gpa,
      })),
    });
    const examFileName = buildPortalFileName({
      kind: 'EXAM_STATEMENT',
      ext: 'xlsx',
      docNumber: exportNumber,
      groupName: stmt.stream.group.name,
      subjectName: cleanSubjName,
      statusTag: filenameSuffix ? filenameSuffix.replace(/^_+/, '') : undefined,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(examFileName, 'attachment'),
      },
    });
  }

  const buffer = await generateOrder130CreditXlsx({
    number: exportNumber,
    academicYear: stmt.stream.academicYear,
    subjectCode: stmt.stream.subject.code,
    subjectName: cleanSubjName,
    formattedSubjectLine: subjHeader.fullLine,
    course: stmt.stream.group.course,
    semester: stmt.stream.semester,
    groupName: stmt.stream.group.name,
    specialtyText: specText,
    teacherName: stmt.stream.teacher.fullName,
    examDate: stmt.examDate,
    courseworkEnabled: courseworkApplies,
    courseworkHours: stmt.stream.courseworkHours,
    courseworkLabelRu: stmt.stream.courseworkLabelRu,
    courseworkLabelKk: stmt.stream.courseworkLabelKk,
    hoursTotal: effectiveHoursTotal,
    linkedModuleLabel: resolvedRo.module
      ? `${resolvedRo.module.code} — ${resolvedRo.module.titleRu}`
      : null,
    linkedOutcomes: resolvedRo.activeOutcomes.map((o) => ({
      code: o.code,
      codeKk: o.codeKk,
      titleRu: o.titleRu,
      titleKk: o.titleKk,
    })),
    rows: exportRows.map((r, i) => ({
      index: i + 1,
      fullName: r.student.user.fullName,
      ro1: r.ro1,
      ro2: r.ro2,
      ro3: r.ro3,
      ro4: r.ro4,
      ro5: r.ro5,
      courseworkScore: r.courseworkScore,
      roAvg: r.roAvg,
      creditScore: r.creditScore ?? r.roAvg,
      finalScore: r.finalScore,
      letter: r.letter,
      gpa: r.gpa,
      traditional: r.traditional,
    })),
  });

  const creditFileName = buildPortalFileName({
    kind: 'CREDIT_STATEMENT',
    ext: 'xlsx',
    docNumber: exportNumber,
    groupName: stmt.stream.group.name,
    subjectName: cleanSubjName,
    statusTag: filenameSuffix ? filenameSuffix.replace(/^_+/, '') : undefined,
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': buildContentDisposition(creditFileName, 'attachment'),
    },
  });
}
