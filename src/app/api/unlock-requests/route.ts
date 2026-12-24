import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { recalculateStudentGpa } from '@/lib/gpa-service';
import { round2, scoreToGradeMeta } from '@/lib/grading';
import { cleanSubjectDisplayName, labelGradeType } from '@/lib/labels';
import { notifyRoleGroup, notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import {
  generateLessonDatesForStream,
  getGroupStudyGraph,
} from '@/lib/study-graph';

const ALLOWED_ROLES = ['TEACHER', 'CURATOR', 'DISPATCHER', 'DEPT_HEAD', 'ADMIN'];
const CREDIT_STATEMENT_WEEK_MARKER = 99;

function formatCellValue(score: number | null, attendance: string | null): string {
  if (attendance === 'NU') return 'н/у';
  if (attendance === 'NP') return 'н/п';
  if (score !== null && score !== undefined) return `${score}`;
  return 'нет оценки';
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const isReviewer = user.role === 'DEPT_HEAD' || user.role === 'ADMIN';

  const [requests, auditLogs, studyGraph] = await Promise.all([
    prisma.gradeUnlockRequest.findMany({
      where: isReviewer ? undefined : { teacherId: user.id },
      include: {
        teacher: { select: { id: true, fullName: true } },
        reviewer: { select: { id: true, fullName: true } },
        grade: {
          include: {
            student: {
              include: {
                user: { select: { fullName: true, iin: true } },
                group: { select: { name: true } },
              },
            },
            stream: {
              include: {
                subject: true,
                group: { select: { name: true } },
                schedules: { select: { dayOfWeek: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    isReviewer
      ? prisma.auditLog.findMany({
          where: { entityType: 'GRADE' },
          include: {
            actor: { select: { fullName: true } },
            approver: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        })
      : Promise.resolve([]),
    getGroupStudyGraph(prisma),
  ]);

  // Precompute per-stream lesson date plans so cards show readable labels
  const streamPlanCache = new Map<string, ReturnType<typeof generateLessonDatesForStream>>();
  const enrichedRequests = requests.map((r) => {
    let lessonDateLabel: string | null = null;
    if (r.grade.weekNumber === CREDIT_STATEMENT_WEEK_MARKER) {
      lessonDateLabel = 'Зачётная ведомость (ОН / РО)';
    } else if (r.grade.gradeType === 'EXAM') {
      lessonDateLabel = 'Экзаменационная ведомость';
    } else if (r.grade.gradeType === 'CURRENT') {
      let plan = streamPlanCache.get(r.grade.streamId);
      if (!plan) {
        plan = generateLessonDatesForStream({
          graph: studyGraph,
          groupName: r.grade.stream.group.name,
          scheduledDaysOfWeek: r.grade.stream.schedules.map((sc) => sc.dayOfWeek),
          semester: r.grade.stream.semester,
        });
        streamPlanCache.set(r.grade.streamId, plan);
      }
      const slot = plan.slots.find((s) => s.slotIndex === r.grade.weekNumber);
      lessonDateLabel = slot ? `${slot.label} (${slot.weekdayShort})` : `Занятие #${r.grade.weekNumber}`;
    } else {
      lessonDateLabel = labelGradeType(r.grade.gradeType);
    }

    return {
      ...r,
      lessonDateLabel,
    };
  });

  return NextResponse.json({ requests: enrichedRequests, auditLogs });
}

const createUnlockByGradeSchema = z.object({
  gradeId: z.string().min(1),
  newScore: z.number().min(0).max(100).nullable(),
  newAttendance: z.enum(['PRESENT', 'NU', 'NP']).default('PRESENT'),
  reason: z.string().trim().min(5),
  documentRef: z.string().trim().min(2),
});

const createUnlockByTargetSchema = z.object({
  streamId: z.string().min(1),
  studentId: z.string().min(1),
  gradeType: z.enum(['CREDIT_STATEMENT', 'EXAM', 'PK1', 'PK2']).default('CREDIT_STATEMENT'),
  weekNumber: z.number().int().min(1).max(99).optional(),
  newScore: z.number().min(0).max(100).nullable(),
  newAttendance: z.enum(['PRESENT', 'NU', 'NP']).default('PRESENT'),
  reason: z.string().trim().min(5),
  documentRef: z.string().trim().min(2),
});

const createUnlockSchema = z.union([createUnlockByGradeSchema, createUnlockByTargetSchema]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = createUnlockSchema.parse(body);

    let grade: {
      id: string;
      streamId: string;
      studentId: string;
      weekNumber: number;
      gradeType: string;
      score: number | null;
      attendance: 'PRESENT' | 'NU' | 'NP';
      stream: {
        id: string;
        teacherId: string;
        semester: number;
        subject: { nameRu: string };
        group: { name: string };
      };
      student: { user: { fullName: string } };
    } | null = null;

    if ('gradeId' in parsed) {
      grade = await prisma.grade.findUnique({
        where: { id: parsed.gradeId },
        include: {
          stream: { include: { subject: true, group: true } },
          student: { include: { user: true } },
        },
      });
      if (!grade) {
        return NextResponse.json({ error: 'Оценка не найдена' }, { status: 404 });
      }
      if (
        ['TEACHER', 'CURATOR', 'DISPATCHER'].includes(user.role) &&
        grade.stream.teacherId !== user.id
      ) {
        return NextResponse.json({ error: 'Нет доступа к этому потоку' }, { status: 403 });
      }
    } else {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: { subject: true, group: true },
      });
      if (!stream) {
        return NextResponse.json({ error: 'Учебный поток не найден' }, { status: 404 });
      }
      if (
        ['TEACHER', 'CURATOR', 'DISPATCHER'].includes(user.role) &&
        stream.teacherId !== user.id
      ) {
        return NextResponse.json(
          { error: 'Можно подавать заявки только по своим дисциплинам и группам' },
          { status: 403 }
        );
      }

      const student = await prisma.student.findUnique({
        where: { id: parsed.studentId },
        include: { user: true },
      });
      if (!student || student.groupId !== stream.groupId) {
        return NextResponse.json(
          { error: 'Студент не найден в выбранной группе' },
          { status: 404 }
        );
      }

      const isCreditStatement = parsed.gradeType === 'CREDIT_STATEMENT';
      const dbGradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM' =
        parsed.gradeType === 'CREDIT_STATEMENT' ? 'CURRENT' : parsed.gradeType;
      const resolvedWeekNumber = isCreditStatement
        ? CREDIT_STATEMENT_WEEK_MARKER
        : parsed.gradeType === 'PK1'
        ? 7
        : parsed.gradeType === 'PK2'
        ? 15
        : parsed.gradeType === 'EXAM'
        ? 16
        : parsed.weekNumber ?? 1;

      // Lookup current statement score if unlocking a Credit or Exam statement
      let currentStatementScore: number | null = null;
      if (isCreditStatement || parsed.gradeType === 'EXAM') {
        const stmtRow = await prisma.gradeStatementRow.findFirst({
          where: {
            studentId: student.id,
            statement: {
              streamId: stream.id,
              type: isCreditStatement ? 'CREDIT' : 'EXAM',
            },
          },
          select: { finalScore: true, creditScore: true, roAvg: true, examTotalScore: true },
        });
        if (stmtRow) {
          currentStatementScore = isCreditStatement
            ? stmtRow.finalScore ?? stmtRow.creditScore ?? stmtRow.roAvg
            : stmtRow.finalScore ?? stmtRow.examTotalScore;
        }
      }

      grade = await prisma.grade.upsert({
        where: {
          studentId_streamId_weekNumber_gradeType: {
            studentId: student.id,
            streamId: stream.id,
            weekNumber: resolvedWeekNumber,
            gradeType: dbGradeType,
          },
        },
        update:
          currentStatementScore !== null
            ? { score: currentStatementScore }
            : {},
        create: {
          studentId: student.id,
          streamId: stream.id,
          weekNumber: resolvedWeekNumber,
          gradeType: dbGradeType,
          score: currentStatementScore,
          attendance: 'PRESENT',
          isLocked: true,
          lockedAt: new Date(),
        },
        include: {
          stream: { include: { subject: true, group: true } },
          student: { include: { user: true } },
        },
      });
    }

    const existingPending = await prisma.gradeUnlockRequest.findFirst({
      where: {
        gradeId: grade.id,
        status: 'PENDING',
      },
    });
    if (existingPending) {
      return NextResponse.json(
        { error: 'По этой оценке уже есть активная заявка на рассмотрении' },
        { status: 409 }
      );
    }

    const finalNewScore = parsed.newAttendance === 'PRESENT' ? parsed.newScore : null;

    const requestRecord = await prisma.gradeUnlockRequest.create({
      data: {
        gradeId: grade.id,
        teacherId: user.id,
        oldScore: grade.score,
        newScore: finalNewScore,
        oldAttendance: grade.attendance,
        newAttendance: parsed.newAttendance,
        reason: parsed.reason,
        documentRef: parsed.documentRef,
        status: 'PENDING',
      },
    });

    await notifyRoleGroup(
      ['DEPT_HEAD'],
      'Новая заявка на разблокировку оценки',
      `${user.fullName}: ${grade.student.user.fullName} (${cleanSubjectDisplayName(grade.stream.subject.nameRu)}, ${formatCellValue(grade.score, grade.attendance)} → ${formatCellValue(finalNewScore, parsed.newAttendance)}), основание: ${parsed.documentRef}`,
      '/unlock-requests',
      'UNLOCK_REQUEST'
    );

    return NextResponse.json({ request: requestRecord }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Заполните предмет, студента, новое значение, причину (от 5 символов) и документ-основание' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: 'Ошибка создания заявки' }, { status: 500 });
  }
}

const reviewSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewComment: z.string().optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Подтверждать разблокировку оценки может только зав. отделением (DEPT_HEAD)' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = reviewSchema.parse(body);

    const existing = await prisma.gradeUnlockRequest.findUnique({
      where: { id: parsed.id },
      include: {
        grade: {
          include: {
            student: { include: { user: true } },
            stream: { include: { subject: true } },
          },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }
    if (existing.status !== 'PENDING') {
      return NextResponse.json({ error: 'Заявка уже рассмотрена' }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.gradeUnlockRequest.update({
        where: { id: existing.id },
        data: {
          status: parsed.decision,
          reviewedBy: user.id,
          reviewComment: parsed.reviewComment || null,
          reviewedAt: new Date(),
        },
      });

      if (parsed.decision === 'APPROVED') {
        await tx.grade.update({
          where: { id: existing.gradeId },
          data: {
            score: existing.newScore,
            attendance: existing.newAttendance ?? 'PRESENT',
            isLocked: true,
            lockedAt: new Date(),
          },
        });

        // Also sync directly to the corresponding Credit or Exam Statement row!
        const isCreditStmtUnlock =
          existing.grade.weekNumber === CREDIT_STATEMENT_WEEK_MARKER;
        const isExamStmtUnlock = existing.grade.gradeType === 'EXAM';

        if ((isCreditStmtUnlock || isExamStmtUnlock) && existing.newScore !== null) {
          const stmt = await tx.gradeStatement.findFirst({
            where: {
              streamId: existing.grade.streamId,
              type: isCreditStmtUnlock ? 'CREDIT' : 'EXAM',
            },
            include: {
              rows: { where: { studentId: existing.grade.studentId } },
            },
          });
          const targetRow = stmt?.rows[0];
          if (targetRow) {
            const newScore = round2(existing.newScore);
            const meta = scoreToGradeMeta(newScore);
            if (isCreditStmtUnlock) {
              await tx.gradeStatementRow.update({
                where: { id: targetRow.id },
                data: {
                  creditScore: newScore,
                  finalScore: newScore,
                  letter: meta.letter,
                  gpa: meta.gpa,
                  traditional: meta.traditionalRu,
                },
              });
            } else {
              const rd = targetRow.admissionRating;
              const finalScore =
                rd !== null
                  ? rd < 50
                    ? round2(rd * 0.6)
                    : round2(rd * 0.6 + newScore * 0.4)
                  : newScore;
              const examMeta = scoreToGradeMeta(finalScore);
              await tx.gradeStatementRow.update({
                where: { id: targetRow.id },
                data: {
                  examTotalScore: newScore,
                  finalScore,
                  letter: examMeta.letter,
                  gpa: examMeta.gpa,
                  traditional: examMeta.traditionalRu,
                },
              });
            }
          }
        }

        await tx.auditLog.create({
          data: {
            entityType: 'GRADE',
            entityId: existing.gradeId,
            action: 'GRADE_UNLOCK_APPROVED',
            oldValueJson: {
              score: existing.oldScore,
              attendance: existing.oldAttendance,
            },
            newValueJson: {
              score: existing.newScore,
              attendance: existing.newAttendance,
            },
            actorId: existing.teacherId,
            approverId: user.id,
            reason: existing.reason,
            documentRef: existing.documentRef,
          },
        });
      }
    });

    if (parsed.decision === 'APPROVED') {
      await recalculateStudentGpa(existing.grade.studentId);
    }

    await notifyStaffUser({
      userId: existing.teacherId,
      title:
        parsed.decision === 'APPROVED'
          ? 'Заявка на разблокировку оценки одобрена'
          : 'Заявка на разблокировку оценки отклонена',
      body: `${existing.grade.student.user.fullName} • ${cleanSubjectDisplayName(existing.grade.stream.subject.nameRu)} (${existing.documentRef})`,
      link:
        existing.grade.weekNumber === CREDIT_STATEMENT_WEEK_MARKER ||
        existing.grade.gradeType === 'EXAM'
          ? '/statements'
          : `/journal?streamId=${existing.grade.streamId}`,
      type: 'UNLOCK_DECISION',
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Неверные параметры решения' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Ошибка обработки заявки' }, { status: 500 });
  }
}
