import { StatementStatus, StatementType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { calculateStreamSummary, round2, scoreToGradeMeta } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { notifyRoleGroup } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

const ALLOWED_VIEW_ROLES = [
  'TEACHER',
  'REGISTRAR',
  'DISPATCHER',
  'DEPT_HEAD',
  'DIRECTOR',
  'CURATOR',
  'ADMIN',
];

async function getPoliciesAndDeadlines() {
  const [thresholdSetting, blockSetting, creditDlSetting, examDlSetting] =
    await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
      prisma.systemSetting.findUnique({ where: { key: 'debt_hard_block_exam' } }),
      prisma.systemSetting.findUnique({ where: { key: 'credit_statement_deadline' } }),
      prisma.systemSetting.findUnique({ where: { key: 'exam_statement_deadline' } }),
    ]);
  return {
    debtThreshold: Number(thresholdSetting?.value || 100000),
    debtHardBlock: blockSetting?.value === 'true',
    deadlines: {
      creditDefault: creditDlSetting?.value || null,
      examDefault: examDlSetting?.value || null,
    },
  };
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!ALLOWED_VIEW_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const statementId = searchParams.get('id');
  const policy = await getPoliciesAndDeadlines();

  if (statementId) {
    const statement = await prisma.gradeStatement.findUnique({
      where: { id: statementId },
      include: {
        stream: {
          include: {
            subject: true,
            group: { include: { specialty: true } },
            teacher: { select: { id: true, fullName: true } },
          },
        },
        rows: {
          include: {
            student: {
              include: {
                user: { select: { fullName: true, iin: true } },
              },
            },
          },
          orderBy: { student: { user: { fullName: 'asc' } } },
        },
      },
    });
    if (!statement) {
      return NextResponse.json({ error: 'Ведомость не найдена' }, { status: 404 });
    }
    const deadline =
      statement.type === 'CREDIT'
        ? statement.stream.pk2Deadline?.toISOString() || policy.deadlines.creditDefault
        : statement.stream.examDeadline?.toISOString() || policy.deadlines.examDefault;

    return NextResponse.json({ statement, deadline, ...policy });
  }

  const isTeacher = user.role === 'TEACHER' || user.role === 'CURATOR';
  const isDirector = user.role === 'DIRECTOR';
  const streamWhere = isTeacher ? { teacherId: user.id } : {};

  const [statementsRaw, streamsRaw, groups] = await Promise.all([
    prisma.gradeStatement.findMany({
      where: isTeacher
        ? { stream: { teacherId: user.id } }
        : isDirector
        ? { status: 'APPROVED' }
        : {},
      include: {
        stream: {
          include: {
            subject: true,
            group: true,
            teacher: { select: { id: true, fullName: true } },
          },
        },
        _count: { select: { rows: true } },
        rows: { select: { finalScore: true } },
      },
      orderBy: [{ type: 'desc' }, { updatedAt: 'desc' }],
    }),
    prisma.stream.findMany({
      where: streamWhere,
      include: {
        subject: true,
        group: true,
        teacher: { select: { id: true, fullName: true } },
      },
      orderBy: { code: 'asc' },
    }),
    prisma.group.findMany({
      where: isTeacher
        ? {
            OR: [
              { curatorId: user.id },
              { streams: { some: { teacherId: user.id } } },
            ],
          }
        : undefined,
      include: { specialty: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  const statements = statementsRaw.map((st) => ({
    ...st,
    stream: {
      ...st.stream,
      subject: {
        ...st.stream.subject,
        nameRu: cleanSubjectDisplayName(st.stream.subject.nameRu),
      },
    },
  }));
  const streams = streamsRaw.map((s) => ({
    ...s,
    subject: {
      ...s.subject,
      nameRu: cleanSubjectDisplayName(s.subject.nameRu),
    },
  }));

  // Build map of which streams already have a filled/submitted Credit Statement (Step 1 of hierarchy)
  const creditReadyByStream: Record<string, boolean> = {};
  for (const st of statements) {
    if (st.type === 'CREDIT') {
      const hasAnyScore = st.rows.some((r) => r.finalScore !== null);
      creditReadyByStream[st.streamId] =
        st.status === 'SUBMITTED' || st.status === 'APPROVED' || hasAnyScore;
    }
  }

  const enrichedStatements = statements.map(({ rows, ...st }) => {
    const deadline =
      st.type === 'CREDIT'
        ? st.stream.pk2Deadline?.toISOString() || policy.deadlines.creditDefault
        : st.stream.examDeadline?.toISOString() || policy.deadlines.examDefault;
    return {
      ...st,
      filledRowsCount: rows.filter((r) => r.finalScore !== null).length,
      deadline,
    };
  });

  return NextResponse.json({
    role: user.role,
    statements: enrichedStatements,
    streams: streams.map((s) => ({
      ...s,
      creditDeadline: s.pk2Deadline?.toISOString() || policy.deadlines.creditDefault,
      examDeadline: s.examDeadline?.toISOString() || policy.deadlines.examDefault,
      hasCreditStatement: Boolean(creditReadyByStream[s.id]),
    })),
    groups,
    creditReadyByStream,
    ...policy,
  });
}

const createStatementSchema = z.object({
  streamId: z.string().min(1),
  type: z.enum(['EXAM', 'CREDIT']),
  examDate: z.string().optional(),
});

/**
 * Creates (or syncs existing) Order #130 Statement from Journal grades for a stream.
 * Enforces strict hierarchy:
 * 1. CREDIT (Зачётная ведомость) MUST be created & filled first.
 * 2. EXAM (Экзаменационная ведомость) can only be created AFTER CREDIT exists for the stream.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'CURATOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = createStatementSchema.parse(await req.json());
    const policy = await getPoliciesAndDeadlines();

    const stream = await prisma.stream.findUnique({
      where: { id: parsed.streamId },
      include: {
        subject: true,
        group: {
          include: {
            students: {
              where: { status: 'ACTIVE' },
              include: { user: { select: { fullName: true } } },
            },
          },
        },
        grades: true,
        statements: { include: { rows: true } },
      },
    });

    if (!stream) {
      return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });
    }
    if (
      (user.role === 'TEACHER' || user.role === 'CURATOR') &&
      stream.teacherId !== user.id
    ) {
      return NextResponse.json({ error: 'Нет доступа к чужому потоку' }, { status: 403 });
    }

    // Strict Hierarchy Check: Step 1 (CREDIT) -> Step 2 (EXAM)
    const existingCredit = stream.statements.find((s) => s.type === 'CREDIT');
    if (parsed.type === 'EXAM') {
      const creditHasScores =
        existingCredit &&
        (existingCredit.status === 'SUBMITTED' ||
          existingCredit.status === 'APPROVED' ||
          existingCredit.rows.some((r) => r.finalScore !== null || r.roAvg !== null));

      if (!existingCredit || !creditHasScores) {
        return NextResponse.json(
          {
            error:
              'Нарушение иерархии ведомостей: сначала необходимо создать и заполнить Зачётную ведомость (Шаг 1) по этому потоку, и только затем открывать Экзаменационную ведомость (Шаг 2).',
            code: 'CREDIT_REQUIRED_FIRST',
          },
          { status: 409 }
        );
      }
    }

    const students = stream.group.students.filter(
      (s) => stream.subgroup === 0 || s.subgroup === stream.subgroup
    );

    const prefix = parsed.type === 'EXAM' ? 'ВЭ' : 'ВЗ';
    const count = await prisma.gradeStatement.count();
    const number = `${prefix}-${new Date().getFullYear()}-${String(count + 1).padStart(3, '0')}`;

    const statement = await prisma.gradeStatement.upsert({
      where: {
        streamId_type: {
          streamId: stream.id,
          type: parsed.type as StatementType,
        },
      },
      update: {
        ...(parsed.examDate ? { examDate: new Date(parsed.examDate) } : {}),
      },
      create: {
        number,
        streamId: stream.id,
        type: parsed.type as StatementType,
        status: 'DRAFT',
        examDate: parsed.examDate ? new Date(parsed.examDate) : new Date(),
      },
    });

    // Map credit statement scores to pull into EXAM admission rating automatically
    const creditRowByStudent = new Map(
      (existingCredit?.rows ?? []).map((r) => [r.studentId, r])
    );

    for (const st of students) {
      const stGrades = stream.grades.filter((g) => g.studentId === st.id);
      const summary = calculateStreamSummary(stGrades, stream.subject.controlForm);
      const creditRow = creditRowByStudent.get(st.id);
      const admissionRating =
        parsed.type === 'EXAM'
          ? creditRow?.finalScore ?? creditRow?.roAvg ?? summary.rd
          : summary.rd;

      const blockedByDebt =
        st.fundingType === 'PAID' && st.tuitionDebt > policy.debtThreshold;

      await prisma.gradeStatementRow.upsert({
        where: {
          statementId_studentId: {
            statementId: statement.id,
            studentId: st.id,
          },
        },
        update: {
          admissionRating,
          blockedByDebt,
        },
        create: {
          statementId: statement.id,
          studentId: st.id,
          admissionRating,
          examTotalScore: parsed.type === 'EXAM' ? summary.exam : null,
          creditScore: parsed.type === 'CREDIT' ? summary.rd ?? summary.exam : null,
          finalScore: summary.finalScore,
          letter: summary.letter,
          gpa: summary.gpa,
          traditional: summary.traditionalRu,
          blockedByDebt,
        },
      });
    }

    return NextResponse.json({ statementId: statement.id, statement }, { status: 201 });
  } catch (err) {
    console.error('[Statements POST]', err);
    return NextResponse.json({ error: 'Ошибка создания ведомости' }, { status: 400 });
  }
}

const patchStatementSchema = z.object({
  statementId: z.string().optional(),
  action: z
    .enum(['SAVE_ROWS', 'SUBMIT', 'APPROVE', 'REOPEN', 'SET_DEADLINES'])
    .default('SAVE_ROWS'),
  // For SET_DEADLINES (DEPT_HEAD / ADMIN)
  streamId: z.string().optional(),
  applyAllStreams: z.boolean().optional(),
  creditDeadline: z.string().nullable().optional(),
  examDeadline: z.string().nullable().optional(),
  // For statement editing
  examDate: z.string().optional(),
  writtenStart: z.string().optional(),
  writtenEnd: z.string().optional(),
  oralStart: z.string().optional(),
  oralEnd: z.string().optional(),
  totalDurationMinutes: z.number().int().nullable().optional(),
  rows: z
    .array(
      z.object({
        id: z.string().min(1),
        ticketNumber: z.string().nullable().optional(),
        writtenScore: z.number().min(0).max(100).nullable().optional(),
        oralScore: z.number().min(0).max(100).nullable().optional(),
        examTotalScore: z.number().min(0).max(100).nullable().optional(),
        ro1: z.number().min(0).max(100).nullable().optional(),
        ro2: z.number().min(0).max(100).nullable().optional(),
        ro3: z.number().min(0).max(100).nullable().optional(),
        ro4: z.number().min(0).max(100).nullable().optional(),
        ro5: z.number().min(0).max(100).nullable().optional(),
        creditScore: z.number().min(0).max(100).nullable().optional(),
      })
    )
    .optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'CURATOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = patchStatementSchema.parse(await req.json());
    const policy = await getPoliciesAndDeadlines();

    // Dept Head sets deadlines for Credit & Exam statements
    if (parsed.action === 'SET_DEADLINES') {
      if (!['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
        return NextResponse.json(
          { error: 'Устанавливать дедлайны ведомостей может только Зав. отделением' },
          { status: 403 }
        );
      }

      const creditDate = parsed.creditDeadline ? new Date(parsed.creditDeadline) : null;
      const examDate = parsed.examDeadline ? new Date(parsed.examDeadline) : null;

      if (creditDate && examDate && examDate < creditDate) {
        return NextResponse.json(
          {
            error:
              'Дедлайн Экзаменационной ведомости не может быть раньше дедлайна Зачётной ведомости.',
          },
          { status: 400 }
        );
      }

      if (parsed.applyAllStreams || !parsed.streamId) {
        if (parsed.creditDeadline !== undefined) {
          await prisma.systemSetting.upsert({
            where: { key: 'credit_statement_deadline' },
            update: { value: parsed.creditDeadline || '' },
            create: {
              key: 'credit_statement_deadline',
              value: parsed.creditDeadline || '',
              description: 'Дедлайн сдачи Зачётной ведомости (Зав. отделением)',
            },
          });
        }
        if (parsed.examDeadline !== undefined) {
          await prisma.systemSetting.upsert({
            where: { key: 'exam_statement_deadline' },
            update: { value: parsed.examDeadline || '' },
            create: {
              key: 'exam_statement_deadline',
              value: parsed.examDeadline || '',
              description: 'Дедлайн сдачи Экзаменационной ведомости (Зав. отделением)',
            },
          });
        }
        await prisma.stream.updateMany({
          data: {
            ...(parsed.creditDeadline !== undefined ? { pk2Deadline: creditDate } : {}),
            ...(parsed.examDeadline !== undefined ? { examDeadline: examDate } : {}),
          },
        });
      } else {
        await prisma.stream.update({
          where: { id: parsed.streamId },
          data: {
            ...(parsed.creditDeadline !== undefined ? { pk2Deadline: creditDate } : {}),
            ...(parsed.examDeadline !== undefined ? { examDeadline: examDate } : {}),
          },
        });
      }

      await notifyRoleGroup(
        ['TEACHER'],
        'Установлены дедлайны ведомостей (Зав. отделением)',
        `Зачётная ведомость: ${
          creditDate ? creditDate.toLocaleDateString('ru-RU') : 'не задан'
        } • Экзаменационная ведомость: ${
          examDate ? examDate.toLocaleDateString('ru-RU') : 'не задан'
        }.`,
        '/statements',
        'STATEMENT_DEADLINE'
      );

      return NextResponse.json({ ok: true });
    }

    if (!parsed.statementId) {
      return NextResponse.json({ error: 'statementId обязателен' }, { status: 400 });
    }

    const stmt = await prisma.gradeStatement.findUnique({
      where: { id: parsed.statementId },
      include: {
        stream: { include: { subject: true } },
        rows: { include: { student: true } },
      },
    });
    if (!stmt) {
      return NextResponse.json({ error: 'Ведомость не найдена' }, { status: 404 });
    }

    if (parsed.action === 'APPROVE') {
      if (!['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
        return NextResponse.json(
          { error: 'Утверждать ведомость может только Офис-регистратор или Зав. отделением' },
          { status: 403 }
        );
      }
      await prisma.gradeStatement.update({
        where: { id: stmt.id },
        data: {
          status: 'APPROVED' as StatementStatus,
          approvedAt: new Date(),
          approvedBy: user.id,
        },
      });
      return NextResponse.json({ ok: true, status: 'APPROVED' });
    }

    if (parsed.action === 'REOPEN') {
      if (!['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      await prisma.gradeStatement.update({
        where: { id: stmt.id },
        data: { status: 'DRAFT' as StatementStatus },
      });
      return NextResponse.json({ ok: true, status: 'DRAFT' });
    }

    if (stmt.status === 'APPROVED' && user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Утверждённая ведомость заблокирована для редактирования' },
        { status: 403 }
      );
    }

    if (parsed.rows && parsed.rows.length > 0) {
      const rowMap = new Map(stmt.rows.map((r) => [r.id, r]));
      for (const r of parsed.rows) {
        const existing = rowMap.get(r.id);
        if (!existing) continue;

        const isDebtBlocked =
          existing.student.fundingType === 'PAID' &&
          existing.student.tuitionDebt > policy.debtThreshold;

        if (
          policy.debtHardBlock &&
          isDebtBlocked &&
          (r.examTotalScore !== null || r.writtenScore !== null || r.oralScore !== null)
        ) {
          return NextResponse.json(
            {
              error: `Включена жёсткая блокировка: у студента долг свыше ${policy.debtThreshold.toLocaleString('ru-RU')} ₸. Ввод экзаменационной оценки запрещён.`,
            },
            { status: 403 }
          );
        }

        let finalScore: number | null = null;
        let roAvg: number | null = null;
        let examTotal: number | null = r.examTotalScore ?? null;

        if (stmt.type === 'EXAM') {
          if (
            r.writtenScore !== null &&
            r.writtenScore !== undefined &&
            r.oralScore !== null &&
            r.oralScore !== undefined
          ) {
            examTotal = round2((r.writtenScore + r.oralScore) / 2);
          } else if (examTotal === null && (r.writtenScore ?? r.oralScore) !== null) {
            examTotal = r.writtenScore ?? r.oralScore ?? null;
          }
          const rd = existing.admissionRating;
          if (rd !== null && examTotal !== null) {
            finalScore = rd < 50 ? round2(rd * 0.6) : round2(rd * 0.6 + examTotal * 0.4);
          } else if (examTotal !== null) {
            finalScore = round2(examTotal);
          }
        } else {
          // CREDIT statement (ОН 1..5 + Зачёт)
          const ros = [r.ro1, r.ro2, r.ro3, r.ro4, r.ro5].filter(
            (v): v is number => v !== null && v !== undefined
          );
          if (ros.length > 0) {
            roAvg = round2(ros.reduce((a, b) => a + b, 0) / ros.length);
          }
          if (r.creditScore !== null && r.creditScore !== undefined && roAvg !== null) {
            finalScore = round2(roAvg * 0.6 + r.creditScore * 0.4);
          } else if (r.creditScore !== null && r.creditScore !== undefined) {
            finalScore = round2(r.creditScore);
          } else if (roAvg !== null) {
            finalScore = roAvg;
          }
        }

        const meta = finalScore !== null ? scoreToGradeMeta(finalScore) : null;

        await prisma.gradeStatementRow.update({
          where: { id: existing.id },
          data: {
            ticketNumber: r.ticketNumber ?? null,
            writtenScore: r.writtenScore ?? null,
            oralScore: r.oralScore ?? null,
            examTotalScore: examTotal,
            ro1: r.ro1 ?? null,
            ro2: r.ro2 ?? null,
            ro3: r.ro3 ?? null,
            ro4: r.ro4 ?? null,
            ro5: r.ro5 ?? null,
            roAvg,
            creditScore: r.creditScore ?? null,
            finalScore,
            letter: meta?.letter ?? null,
            gpa: meta?.gpa ?? null,
            traditional: meta?.traditionalRu ?? null,
            blockedByDebt: isDebtBlocked,
          },
        });
      }
    }

    await prisma.gradeStatement.update({
      where: { id: stmt.id },
      data: {
        ...(parsed.examDate ? { examDate: new Date(parsed.examDate) } : {}),
        ...(parsed.writtenStart !== undefined ? { writtenStart: parsed.writtenStart } : {}),
        ...(parsed.writtenEnd !== undefined ? { writtenEnd: parsed.writtenEnd } : {}),
        ...(parsed.oralStart !== undefined ? { oralStart: parsed.oralStart } : {}),
        ...(parsed.oralEnd !== undefined ? { oralEnd: parsed.oralEnd } : {}),
        ...(parsed.totalDurationMinutes !== undefined
          ? { totalDurationMinutes: parsed.totalDurationMinutes }
          : {}),
        ...(parsed.action === 'SUBMIT'
          ? {
              status: 'SUBMITTED' as StatementStatus,
              submittedAt: new Date(),
              submittedBy: user.id,
            }
          : {}),
      },
    });

    return NextResponse.json({
      ok: true,
      status: parsed.action === 'SUBMIT' ? 'SUBMITTED' : stmt.status,
    });
  } catch (err) {
    console.error('[Statements PATCH]', err);
    return NextResponse.json({ error: 'Ошибка обновления ведомости' }, { status: 400 });
  }
}
