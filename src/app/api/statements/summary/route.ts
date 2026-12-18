import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { calculateStreamSummary } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  evaluateStudentSummary,
  generateGroupSummaryXlsx,
  scoreToTraditionalNumeric,
  SUMMARY_PERIOD_LABELS,
  SummaryPeriod,
} from '@/lib/statements-export';

const VALID_PERIODS: SummaryPeriod[] = [
  'SEM1',
  'SEM2',
  'YEAR_1',
  'YEARS_3',
  'YEARS_4',
  'ALL',
];

function parsePeriod(rawPeriod: string | null, rawSemester: string | null): SummaryPeriod {
  if (rawPeriod && VALID_PERIODS.includes(rawPeriod as SummaryPeriod)) {
    return rawPeriod as SummaryPeriod;
  }
  if (rawSemester === '2') return 'SEM2';
  return 'SEM1';
}

function parseRequestMeta(comment: string | null): { period?: string; groupId?: string } {
  if (!comment) return {};
  try {
    return JSON.parse(comment) as { period?: string; groupId?: string };
  } catch {
    return {};
  }
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  let groupId = searchParams.get('groupId') || '';
  const rawSemester = searchParams.get('semester');
  const requestedYear = searchParams.get('academicYear') || '2026-2027';
  const period = parsePeriod(searchParams.get('period'), rawSemester);
  const semester = period === 'SEM2' ? 2 : 1;
  const format = searchParams.get('format') || 'json';

  const isStaff = [
    'TEACHER',
    'REGISTRAR',
    'DEPT_HEAD',
    'DIRECTOR',
    'CURATOR',
    'ADMIN',
  ].includes(user.role);

  // Students MUST have Registrar-approved access request for Summary Statement!
  if (user.role === 'STUDENT') {
    if (!user.studentProfile) {
      return NextResponse.json({ error: 'Профиль обучающегося не найден' }, { status: 403 });
    }
    groupId = user.studentProfile.groupId;

    const approvedRequests = await prisma.serviceRequest.findMany({
      where: {
        studentId: user.studentProfile.id,
        category: 'SUMMARY_ACCESS',
        status: 'READY',
      },
    });

    const hasApprovedAccess = approvedRequests.some((reqItem) => {
      const meta = parseRequestMeta(reqItem.comment);
      return meta.period === period || meta.period === 'ALL';
    });

    if (!hasApprovedAccess) {
      return NextResponse.json(
        {
          error:
            'Доступ к сводной ведомости закрыт. Отправьте запрос Офис-регистратору и дождитесь одобрения.',
          code: 'ACCESS_APPROVAL_REQUIRED',
        },
        { status: 403 }
      );
    }
  } else if (!isStaff) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (!groupId) {
    return NextResponse.json({ error: 'groupId обязателен' }, { status: 400 });
  }

  const streamWhere =
    period === 'SEM1'
      ? { semester: 1 }
      : period === 'SEM2'
      ? { semester: 2 }
      : period === 'YEAR_1'
      ? { academicYear: requestedYear }
      : {}; // YEARS_3 / YEARS_4 / ALL include all available academic years for the group

  const [group, thresholdSetting] = await Promise.all([
    prisma.group.findUnique({
      where: { id: groupId },
      include: {
        specialty: true,
        students: {
          where: { status: 'ACTIVE' },
          include: { user: { select: { fullName: true, iin: true } } },
          orderBy: { user: { fullName: 'asc' } },
        },
        streams: {
          where: streamWhere,
          include: {
            subject: true,
            grades: true,
            statements: { include: { rows: true } },
          },
          orderBy: [
            { academicYear: 'asc' },
            { semester: 'asc' },
            { subject: { nameRu: 'asc' } },
          ],
        },
      },
    }),
    prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
  ]);

  if (!group) {
    return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
  }

  const debtThreshold = Number(thresholdSetting?.value || 100000);
  const years = Array.from(new Set(group.streams.map((s) => s.academicYear))).sort();
  const academicYear =
    years.length > 1
      ? `${years[0]} — ${years[years.length - 1]}`
      : years[0] || '2026-2027';
  const periodLabel = SUMMARY_PERIOD_LABELS[period];

  const subjects = group.streams.map((s) => {
    const hasExamStmt = s.statements.some((sm) => sm.type === 'EXAM');
    const hasCreditStmt = s.statements.some((sm) => sm.type === 'CREDIT');
    const cleanName = cleanSubjectDisplayName(s.subject.nameRu);
    return {
      streamId: s.id,
      subjectCode: s.subject.code,
      subjectName:
        period === 'SEM1' || period === 'SEM2'
          ? cleanName
          : `${cleanName} (${s.academicYear}, ${s.semester} сем.)`,
      hoursTotal: s.subject.hoursTotal,
      academicYear: s.academicYear,
      semester: s.semester,
      controlFormLabel: hasExamStmt
        ? 'Экзамен'
        : hasCreditStmt
        ? 'Зачёт'
        : s.subject.controlForm === 'EXAM'
        ? 'Экзамен'
        : s.subject.controlForm === 'DIFF_CREDIT'
        ? 'Диф. зачёт'
        : 'Практика',
    };
  });

  const students = group.students.map((st, idx) => {
    const scoresByStream: Record<
      string,
      { score: number | null; letter: string | null; trad5: number | null }
    > = {};
    const scoresArray: Array<number | null> = [];

    for (const stream of group.streams) {
      // Strict hierarchy priority:
      // 1) EXAM statement row (if exam was held & graded)
      // 2) CREDIT statement row (always filled first)
      // 3) Live Journal calculation fallback
      const examStmt = stream.statements.find((sm) => sm.type === 'EXAM');
      const creditStmt = stream.statements.find((sm) => sm.type === 'CREDIT');

      const examRow = examStmt?.rows.find(
        (r) => r.studentId === st.id && r.finalScore !== null
      );
      const creditRow = creditStmt?.rows.find(
        (r) => r.studentId === st.id && r.finalScore !== null
      );
      const preferredRow = examRow ?? creditRow;

      let score: number | null = preferredRow?.finalScore ?? null;
      let letter: string | null = preferredRow?.letter ?? null;

      if (score === null) {
        const stGrades = stream.grades.filter((g) => g.studentId === st.id);
        const calc = calculateStreamSummary(stGrades, stream.subject.controlForm);
        score = calc.finalScore ?? calc.rd;
        letter = calc.letter;
      }

      const trad5 = scoreToTraditionalNumeric(score);
      scoresByStream[stream.id] = { score, letter, trad5 };
      scoresArray.push(score);
    }

    const evaluation = evaluateStudentSummary({
      fundingType: st.fundingType,
      tuitionDebt: st.tuitionDebt,
      debtThreshold,
      scores: scoresArray,
    });

    return {
      index: idx + 1,
      studentId: st.id,
      fullName: st.user.fullName,
      fundingType: st.fundingType,
      fundingSource: st.fundingSource,
      tuitionDebt: st.tuitionDebt,
      scoresByStream,
      evaluation,
    };
  });

  if (format === 'xlsx') {
    const buffer = await generateGroupSummaryXlsx({
      academicYear,
      groupName: group.name,
      course: group.course,
      semester,
      periodLabel,
      subjects,
      students,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(
          `Svodnaya_vedomost_${group.name}_${period}.xlsx`
        )}`,
      },
    });
  }

  const stats = {
    totalStudents: students.length,
    enhancedCount: students.filter((s) => s.evaluation.tier === 'ENHANCED').length,
    standardCount: students.filter((s) => s.evaluation.tier === 'STANDARD').length,
    lostCount: students.filter((s) => s.evaluation.tier === 'LOST').length,
    paidDebtCount: students.filter((s) => s.evaluation.tier === 'PAID_DEBT').length,
    debtThreshold,
  };

  return NextResponse.json({
    academicYear,
    period,
    periodLabel,
    group: { id: group.id, name: group.name, course: group.course },
    semester,
    subjects,
    students,
    stats,
  });
}
