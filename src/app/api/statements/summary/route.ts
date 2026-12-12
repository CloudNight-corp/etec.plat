import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { calculateStreamSummary } from '@/lib/grading';
import { prisma } from '@/lib/prisma';
import {
  evaluateStudentSummary,
  generateGroupSummaryXlsx,
  scoreToTraditionalNumeric,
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
  const groupId = searchParams.get('groupId');
  const semester = Number(searchParams.get('semester') || 1);
  const format = searchParams.get('format') || 'json';

  if (!groupId) {
    return NextResponse.json({ error: 'groupId обязателен' }, { status: 400 });
  }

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
          where: { semester },
          include: {
            subject: true,
            grades: true,
            statements: { include: { rows: true } },
          },
          orderBy: { subject: { nameRu: 'asc' } },
        },
      },
    }),
    prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
  ]);

  if (!group) {
    return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
  }

  const debtThreshold = Number(thresholdSetting?.value || 100000);
  const academicYear = group.streams[0]?.academicYear || '2026-2027';

  const subjects = group.streams.map((s) => ({
    streamId: s.id,
    subjectCode: s.subject.code,
    subjectName: s.subject.nameRu,
    hoursTotal: s.subject.hoursTotal,
    controlFormLabel:
      s.subject.controlForm === 'EXAM'
        ? 'Экзамен'
        : s.subject.controlForm === 'DIFF_CREDIT'
        ? 'Диф. зачёт'
        : 'Практика',
  }));

  const students = group.students.map((st, idx) => {
    const scoresByStream: Record<
      string,
      { score: number | null; letter: string | null; trad5: number | null }
    > = {};
    const scoresArray: Array<number | null> = [];

    for (const stream of group.streams) {
      // Prefer saved/approved statement row score, fallback to live Journal calculation
      const stmtRow = stream.statements
        .flatMap((sm) => sm.rows)
        .find((r) => r.studentId === st.id && r.finalScore !== null);

      let score: number | null = stmtRow?.finalScore ?? null;
      let letter: string | null = stmtRow?.letter ?? null;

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
      subjects,
      students,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="summary_${encodeURIComponent(group.name)}_sem${semester}.xlsx"`,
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
    group: { id: group.id, name: group.name, course: group.course },
    semester,
    subjects,
    students,
    stats,
  });
}
