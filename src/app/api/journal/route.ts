import { AttendanceMark, GradeType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { getGradeLockHours, recalculateStudentGpa } from '@/lib/gpa-service';
import {
  calculateCurrentAverage,
  calculateStreamSummary,
  getGradeLockStatus,
} from '@/lib/grading';
import { prisma } from '@/lib/prisma';
import {
  getAllowedActiveStudentsForStream,
  isStudentAllowedInStream,
} from '@/lib/subgroups-db';
import {
  generateLessonDatesForStream,
  getAlmatyTodayIso,
  getGroupStudyGraph,
} from '@/lib/study-graph';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const streamId = searchParams.get('streamId');
  const academicYear = searchParams.get('academicYear') || '2026-2027';
  const semester = searchParams.get('semester')
    ? Number(searchParams.get('semester'))
    : undefined;
  const [lockHours, studyGraph] = await Promise.all([
    getGradeLockHours(),
    getGroupStudyGraph(prisma),
  ]);
  const todayIso = getAlmatyTodayIso();

  // Student or Parent view
  if (user.role === 'STUDENT' || user.role === 'PARENT') {
    const targetStudentId =
      user.role === 'STUDENT'
        ? user.studentProfile?.id
        : user.parentLinks[0]?.studentId;

    if (!targetStudentId) {
      return NextResponse.json({ streams: [], grades: [] });
    }

    const student = await prisma.student.findUnique({
      where: { id: targetStudentId },
      include: { group: true },
    });
    if (!student) {
      return NextResponse.json({ streams: [], grades: [] });
    }

    const streams = await prisma.stream.findMany({
      where: {
        groupId: student.groupId,
        OR: [{ subgroup: 0 }, { subgroup: student.subgroup }],
        ...(academicYear !== 'ALL' ? { academicYear } : {}),
        ...(semester ? { semester } : {}),
      },
      include: {
        subject: true,
        teacher: { select: { id: true, fullName: true } },
        schedules: { select: { dayOfWeek: true } },
        grades: {
          where: { studentId: student.id },
          orderBy: [{ weekNumber: 'asc' }],
        },
      },
      orderBy: [{ semester: 'asc' }, { code: 'asc' }],
    });

    const formatted = streams.map((s) => {
      const datePlan = generateLessonDatesForStream({
        graph: studyGraph,
        groupName: student.group.name,
        scheduledDaysOfWeek: s.schedules.map((sc) => sc.dayOfWeek),
        semester: s.semester,
      });
      return {
        id: s.id,
        code: s.code,
        semester: s.semester,
        academicYear: s.academicYear,
        subject: s.subject,
        teacherName: s.teacher.fullName,
        lessonDates: datePlan.slots,
        studyPeriodLabel: datePlan.summaryLabel,
        grades: s.grades.map((g) => ({
          ...g,
          lockStatus: getGradeLockStatus(g, s, lockHours),
        })),
        summary: calculateStreamSummary(s.grades, s.subject.controlForm),
      };
    });

    return NextResponse.json({
      mode: 'STUDENT',
      lockHours,
      todayIso,
      streams: formatted,
    });
  }

  // Staff view (TEACHER, DEPT_HEAD, CURATOR, ADMIN)
  const whereStream: Record<string, unknown> = { isArchived: false };
  if (academicYear !== 'ALL') whereStream.academicYear = academicYear;
  if (semester) whereStream.semester = semester;

  if (user.role === 'TEACHER') {
    whereStream.teacherId = user.id;
  } else if (user.role === 'DISPATCHER') {
    whereStream.OR = [{ teacherId: user.id }, { group: { curatorId: user.id } }];
  } else if (user.role === 'CURATOR') {
    whereStream.group = { curatorId: user.id };
  }

  const streams = await prisma.stream.findMany({
    where: whereStream,
    include: {
      subject: true,
      group: true,
      teacher: { select: { id: true, fullName: true } },
    },
    orderBy: [{ academicYear: 'desc' }, { semester: 'asc' }, { code: 'asc' }],
  });

  const activeStream =
    streams.find((s) => s.id === streamId) ?? streams[0] ?? null;

  if (!activeStream) {
    return NextResponse.json({
      mode: 'STAFF',
      lockHours,
      todayIso,
      streams: [],
      activeStream: null,
      lessonDates: [],
      studyPeriodLabel: '',
      rows: [],
    });
  }

  const [{ studentIds: allowedStudentIds, subgroupByStudentId }, streamSchedules] = await Promise.all([
    getAllowedActiveStudentsForStream(activeStream),
    prisma.schedule.findMany({
      where: { streamId: activeStream.id },
      select: { dayOfWeek: true },
    }),
  ]);

  const students = await prisma.student.findMany({
    where: {
      id: { in: allowedStudentIds },
      status: 'ACTIVE',
    },
    include: {
      user: { select: { id: true, fullName: true, iin: true } },
      grades: {
        where: { streamId: activeStream.id },
      },
    },
    orderBy: { user: { fullName: 'asc' } },
  });

  const datePlan = generateLessonDatesForStream({
    graph: studyGraph,
    groupName: activeStream.group.name,
    scheduledDaysOfWeek: streamSchedules.map((sc) => sc.dayOfWeek),
    semester: activeStream.semester,
  });

  // Per ETEC policy (Dec 23): Electronic Journal cells are never time-locked for teachers;
  // deadlines apply exclusively to Statements (Зачётная / Экзаменационная ведомость).
  const rows = [...students]
    .sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName))
    .map((st) => ({
    studentId: st.id,
    fullName: st.user.fullName,
    iin: st.user.iin,
    subgroup: subgroupByStudentId.get(st.id) ?? st.subgroup,
    grades: st.grades.map((g) => ({
      ...g,
      lockStatus: { locked: false, reason: null },
    })),
    summary: calculateStreamSummary(st.grades, activeStream.subject.controlForm),
  }));

  return NextResponse.json({
    mode: 'STAFF',
    lockHours,
    todayIso,
    streams,
    activeStream,
    lessonDates: datePlan.slots,
    studyPeriodLabel: datePlan.summaryLabel,
    rows,
  });
}

const upsertGradeSchema = z.object({
  action: z
    .enum(['UPSERT_GRADE', 'BATCH_UPSERT', 'AUTO_CALC_PK', 'CLOSE_PERIOD'])
    .default('UPSERT_GRADE'),
  streamId: z.string().min(1),
  studentId: z.string().optional(),
  weekNumber: z.number().int().min(1).max(60).optional(),
  gradeType: z.enum(['CURRENT', 'PK1', 'PK2', 'EXAM']).optional(),
  score: z.number().min(0).max(100).nullable().optional(),
  attendance: z.enum(['PRESENT', 'NU', 'NP']).optional(),
  period: z.enum(['PK1', 'PK2', 'EXAM']).optional(),
  editSource: z.enum(['input', 'fill', 'paste', 'clear', 'undo', 'redo']).optional(),
  items: z
    .array(
      z.object({
        studentId: z.string().min(1),
        weekNumber: z.number().int().min(1).max(60),
        gradeType: z.enum(['CURRENT', 'PK1', 'PK2', 'EXAM']),
        score: z.number().min(0).max(100).nullable(),
        attendance: z.enum(['PRESENT', 'NU', 'NP']),
      })
    )
    .optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['TEACHER', 'DISPATCHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = upsertGradeSchema.parse(body);

    const stream = await prisma.stream.findUnique({
      where: { id: parsed.streamId },
      include: { subject: true, group: true, schedules: { select: { dayOfWeek: true } } },
    });
    if (!stream) {
      return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });
    }
    if ((user.role === 'TEACHER' || user.role === 'DISPATCHER') && stream.teacherId !== user.id) {
      return NextResponse.json(
        { error: 'Можно редактировать только свои учебные потоки' },
        { status: 403 }
      );
    }

    const [lockHours, studyGraph] = await Promise.all([
    getGradeLockHours(),
    getGroupStudyGraph(prisma),
  ]);
  const todayIso = getAlmatyTodayIso();

    if (parsed.action === 'BATCH_UPSERT') {
      const items = parsed.items || [];
      if (items.length === 0) {
        return NextResponse.json({ ok: true, count: 0 });
      }

      // Server-side subgroup access guard (Б-28): teacher of subgroup 1 cannot edit subgroup 2 students even by direct API request
      if (stream.subgroup > 0) {
        const { studentIds: allowedIds } = await getAllowedActiveStudentsForStream(stream);
        const allowedSet = new Set(allowedIds);
        const unauthorized = items.find((it) => !allowedSet.has(it.studentId));
        if (unauthorized) {
          return NextResponse.json(
            { error: 'Доступ запрещён: студент относится к другой подгруппе.' },
            { status: 403 }
          );
        }
      }

      const SOURCE_LABELS: Record<string, string> = {
        input: 'ввод',
        fill: 'протягивание',
        paste: 'вставка',
        clear: 'очистка',
        undo: 'отмена',
        redo: 'повтор',
      };
      const sourceLabel = SOURCE_LABELS[parsed.editSource || 'input'] || 'ввод';

      const touchedStudents = new Set<string>();
      await prisma.$transaction(async (tx) => {
        for (const it of items) {
          touchedStudents.add(it.studentId);
          const isCleared = it.attendance === 'PRESENT' && it.score === null;
          const existing = await tx.grade.findUnique({
            where: {
              studentId_streamId_weekNumber_gradeType: {
                studentId: it.studentId,
                streamId: stream.id,
                weekNumber: it.weekNumber,
                gradeType: it.gradeType as GradeType,
              },
            },
          });

          if (isCleared) {
            if (existing) {
              await tx.grade.delete({ where: { id: existing.id } });
              await tx.auditLog.create({
                data: {
                  entityType: 'Grade',
                  entityId: existing.id,
                  action: `Журнал (${it.gradeType} #${it.weekNumber}): ${existing.attendance === 'PRESENT' ? existing.score ?? '—' : existing.attendance} → —`,
                  reason: `Способ: ${sourceLabel}`,
                  actorId: user.id,
                },
              });
            }
            continue;
          }

          const saved = await tx.grade.upsert({
            where: {
              studentId_streamId_weekNumber_gradeType: {
                studentId: it.studentId,
                streamId: stream.id,
                weekNumber: it.weekNumber,
                gradeType: it.gradeType as GradeType,
              },
            },
            update: {
              score: it.attendance === 'PRESENT' ? it.score : null,
              attendance: it.attendance as AttendanceMark,
              date: new Date(),
            },
            create: {
              streamId: stream.id,
              studentId: it.studentId,
              weekNumber: it.weekNumber,
              gradeType: it.gradeType as GradeType,
              score: it.attendance === 'PRESENT' ? it.score : null,
              attendance: it.attendance as AttendanceMark,
              date: new Date(),
            },
          });

          const oldLabel = existing
            ? existing.attendance === 'PRESENT'
              ? String(existing.score ?? '—')
              : existing.attendance
            : '—';
          const newLabel =
            it.attendance === 'PRESENT' ? String(it.score ?? '—') : it.attendance;

          if (oldLabel !== newLabel) {
            await tx.auditLog.create({
              data: {
                entityType: 'Grade',
                entityId: saved.id,
                action: `Журнал (${it.gradeType} #${it.weekNumber}): ${oldLabel} → ${newLabel}`,
                reason: `Способ: ${sourceLabel}`,
                actorId: user.id,
              },
            });
          }
        }
      });

      for (const sid of touchedStudents) {
        await recalculateStudentGpa(sid);
      }

      return NextResponse.json({ ok: true, count: items.length });
    }

    if (parsed.action === 'CLOSE_PERIOD') {
      const period = parsed.period;
      if (!period) {
        return NextResponse.json({ error: 'Укажите период' }, { status: 400 });
      }
      await prisma.$transaction(async (tx) => {
        if (period === 'PK1') {
          await tx.stream.update({ where: { id: stream.id }, data: { pk1Closed: true } });
          await tx.grade.updateMany({
            where: {
              streamId: stream.id,
              OR: [{ gradeType: 'PK1' }, { gradeType: 'CURRENT', weekNumber: { lte: 7 } }],
            },
            data: { isLocked: true, lockedAt: new Date() },
          });
        } else if (period === 'PK2') {
          await tx.stream.update({ where: { id: stream.id }, data: { pk2Closed: true } });
          await tx.grade.updateMany({
            where: {
              streamId: stream.id,
              OR: [{ gradeType: 'PK2' }, { gradeType: 'CURRENT', weekNumber: { gte: 8, lte: 15 } }],
            },
            data: { isLocked: true, lockedAt: new Date() },
          });
        } else if (period === 'EXAM') {
          await tx.stream.update({ where: { id: stream.id }, data: { examClosed: true } });
          await tx.grade.updateMany({
            where: { streamId: stream.id, gradeType: 'EXAM' },
            data: { isLocked: true, lockedAt: new Date() },
          });
        }
      });

      return NextResponse.json({ ok: true });
    }

    if (parsed.action === 'AUTO_CALC_PK') {
      const [{ studentIds: allowedIds }, studyGraph] = await Promise.all([
        getAllowedActiveStudentsForStream(stream),
        getGroupStudyGraph(prisma),
      ]);
      const students = await prisma.student.findMany({
        where: { id: { in: allowedIds }, status: 'ACTIVE' },
        include: { grades: { where: { streamId: stream.id } } },
      });

      const datePlan = generateLessonDatesForStream({
        graph: studyGraph,
        groupName: stream.group.name,
        scheduledDaysOfWeek: stream.schedules.map((sc) => sc.dayOfWeek),
        semester: stream.semester,
      });
      const totalSlots = Math.max(datePlan.slots.length, 2);
      const midSlot = Math.ceil(totalSlots / 2);

      for (const st of students) {
        const pk1Val = calculateCurrentAverage(st.grades, 1, midSlot);
        const pk2Val = calculateCurrentAverage(st.grades, midSlot + 1, Math.max(totalSlots, 60));

        if (pk1Val !== null && !stream.pk1Closed) {
          const existingPk1 = st.grades.find((g) => g.gradeType === 'PK1');
          const lock = existingPk1
            ? getGradeLockStatus(existingPk1, stream, lockHours)
            : { locked: false };
          if (!lock.locked) {
            await prisma.grade.upsert({
              where: {
                studentId_streamId_weekNumber_gradeType: {
                  studentId: st.id,
                  streamId: stream.id,
                  weekNumber: 7,
                  gradeType: 'PK1',
                },
              },
              update: { score: pk1Val, attendance: 'PRESENT', date: new Date() },
              create: {
                studentId: st.id,
                streamId: stream.id,
                weekNumber: 7,
                gradeType: 'PK1',
                score: pk1Val,
                attendance: 'PRESENT',
              },
            });
          }
        }

        if (pk2Val !== null && !stream.pk2Closed) {
          const existingPk2 = st.grades.find((g) => g.gradeType === 'PK2');
          const lock = existingPk2
            ? getGradeLockStatus(existingPk2, stream, lockHours)
            : { locked: false };
          if (!lock.locked) {
            await prisma.grade.upsert({
              where: {
                studentId_streamId_weekNumber_gradeType: {
                  studentId: st.id,
                  streamId: stream.id,
                  weekNumber: 15,
                  gradeType: 'PK2',
                },
              },
              update: { score: pk2Val, attendance: 'PRESENT', date: new Date() },
              create: {
                studentId: st.id,
                streamId: stream.id,
                weekNumber: 15,
                gradeType: 'PK2',
                score: pk2Val,
                attendance: 'PRESENT',
              },
            });
          }
        }

        await recalculateStudentGpa(st.id);
      }

      return NextResponse.json({ ok: true });
    }

    // UPSERT_GRADE
    if (!parsed.studentId || !parsed.weekNumber || !parsed.gradeType) {
      return NextResponse.json({ error: 'Недостаточно данных оценки' }, { status: 400 });
    }

    // Server-side subgroup access guard (Б-28)
    if (stream.subgroup > 0) {
      const allowed = await isStudentAllowedInStream(stream, parsed.studentId);
      if (!allowed) {
        return NextResponse.json(
          { error: 'Доступ запрещён: студент относится к другой подгруппе.' },
          { status: 403 }
        );
      }
    }

    const gradeType = parsed.gradeType as GradeType;
    const weekNumber =
      gradeType === 'PK1' ? 7 : gradeType === 'PK2' ? 15 : gradeType === 'EXAM' ? 16 : parsed.weekNumber;

    // Electronic Journal editing is unlocked for teachers; deadlines apply only to Statements.

    // Check admission rule before entering EXAM grade (unless DIFF_CREDIT/PRACTICE)
    if (
      gradeType === 'EXAM' &&
      stream.subject.controlForm === 'EXAM'
    ) {
      const stGrades = await prisma.grade.findMany({
        where: { studentId: parsed.studentId, streamId: stream.id },
      });
      const summary = calculateStreamSummary(stGrades, stream.subject.controlForm);
      if (!summary.admittedToExam) {
        return NextResponse.json(
          {
            error:
              'Студент не допущен к экзамену (Рейтинг допуска РД < 50 баллов).',
          },
          { status: 400 }
        );
      }
    }

    const attendance = (parsed.attendance ?? 'PRESENT') as AttendanceMark;
    const finalScore = attendance === 'PRESENT' ? (parsed.score ?? null) : null;

    const saved = await prisma.grade.upsert({
      where: {
        studentId_streamId_weekNumber_gradeType: {
          studentId: parsed.studentId,
          streamId: stream.id,
          weekNumber,
          gradeType,
        },
      },
      update: {
        score: finalScore,
        attendance,
        date: new Date(),
      },
      create: {
        studentId: parsed.studentId,
        streamId: stream.id,
        weekNumber,
        gradeType,
        score: finalScore,
        attendance,
      },
    });

    await recalculateStudentGpa(parsed.studentId);

    return NextResponse.json({ grade: saved });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Неверные параметры оценки' }, { status: 400 });
    }
    console.error('[Journal POST]', err);
    return NextResponse.json({ error: 'Ошибка сохранения оценки' }, { status: 500 });
  }
}
