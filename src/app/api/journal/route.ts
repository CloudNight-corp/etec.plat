import { AttendanceMark, GradeType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { getGradeLockHours, recalculateStudentGpa } from '@/lib/gpa-service';
import {
  calculateCurrentAverage,
  calculateStreamSummary,
  getGradeLockStatus,
} from '@/lib/grading';
import { prisma } from '@/lib/prisma';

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
  const lockHours = await getGradeLockHours();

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
        grades: {
          where: { studentId: student.id },
          orderBy: [{ weekNumber: 'asc' }],
        },
      },
      orderBy: [{ semester: 'asc' }, { code: 'asc' }],
    });

    const formatted = streams.map((s) => ({
      id: s.id,
      code: s.code,
      semester: s.semester,
      academicYear: s.academicYear,
      subject: s.subject,
      teacherName: s.teacher.fullName,
      grades: s.grades.map((g) => ({
        ...g,
        lockStatus: getGradeLockStatus(g, s, lockHours),
      })),
      summary: calculateStreamSummary(s.grades, s.subject.controlForm),
    }));

    return NextResponse.json({
      mode: 'STUDENT',
      lockHours,
      streams: formatted,
    });
  }

  // Staff view (TEACHER, DEPT_HEAD, CURATOR, ADMIN)
  const whereStream: Record<string, unknown> = {};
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
      streams: [],
      activeStream: null,
      rows: [],
    });
  }

  const students = await prisma.student.findMany({
    where: {
      groupId: activeStream.groupId,
      status: 'ACTIVE',
      ...(activeStream.subgroup > 0 ? { subgroup: activeStream.subgroup } : {}),
    },
    include: {
      user: { select: { id: true, fullName: true, iin: true } },
      grades: {
        where: { streamId: activeStream.id },
      },
    },
    orderBy: { user: { fullName: 'asc' } },
  });

  const rows = students.map((st) => ({
    studentId: st.id,
    fullName: st.user.fullName,
    iin: st.user.iin,
    subgroup: st.subgroup,
    grades: st.grades.map((g) => ({
      ...g,
      lockStatus: getGradeLockStatus(g, activeStream, lockHours),
    })),
    summary: calculateStreamSummary(st.grades, activeStream.subject.controlForm),
  }));

  return NextResponse.json({
    mode: 'STAFF',
    lockHours,
    streams,
    activeStream,
    rows,
  });
}

const upsertGradeSchema = z.object({
  action: z.enum(['UPSERT_GRADE', 'AUTO_CALC_PK', 'CLOSE_PERIOD']).default('UPSERT_GRADE'),
  streamId: z.string().min(1),
  studentId: z.string().optional(),
  weekNumber: z.number().int().min(1).max(16).optional(),
  gradeType: z.enum(['CURRENT', 'PK1', 'PK2', 'EXAM']).optional(),
  score: z.number().min(0).max(100).nullable().optional(),
  attendance: z.enum(['PRESENT', 'NU', 'NP']).optional(),
  period: z.enum(['PK1', 'PK2', 'EXAM']).optional(),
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
      include: { subject: true },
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

    const lockHours = await getGradeLockHours();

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
      const students = await prisma.student.findMany({
        where: {
          groupId: stream.groupId,
          status: 'ACTIVE',
          ...(stream.subgroup > 0 ? { subgroup: stream.subgroup } : {}),
        },
        include: { grades: { where: { streamId: stream.id } } },
      });

      for (const st of students) {
        const pk1Val = calculateCurrentAverage(st.grades, 1, 7);
        const pk2Val = calculateCurrentAverage(st.grades, 8, 15);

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

    const gradeType = parsed.gradeType as GradeType;
    const weekNumber =
      gradeType === 'PK1' ? 7 : gradeType === 'PK2' ? 15 : gradeType === 'EXAM' ? 16 : parsed.weekNumber;

    // Check Grade-Lock BEFORE allowing direct API edit
    const existing = await prisma.grade.findUnique({
      where: {
        studentId_streamId_weekNumber_gradeType: {
          studentId: parsed.studentId,
          streamId: stream.id,
          weekNumber,
          gradeType,
        },
      },
    });

    if (existing) {
      const lockStatus = getGradeLockStatus(existing, stream, lockHours);
      if (lockStatus.locked) {
        return NextResponse.json(
          {
            error:
              'Ячейка заблокирована (Grade-Lock). Прямое редактирование через API запрещено — оформите заявку в grade_unlock_requests.',
            code: 'GRADE_LOCKED',
            gradeId: existing.id,
            reason: lockStatus.reason,
          },
          { status: 403 }
        );
      }
    } else {
      // Also prevent creating new cells inside a closed period
      const periodLock = getGradeLockStatus(
        { date: new Date(), weekNumber, gradeType, isLocked: false },
        stream,
        lockHours
      );
      if (periodLock.locked) {
        return NextResponse.json(
          {
            error: 'Аттестационный период закрыт. Создание новой оценки заблокировано.',
            code: 'PERIOD_CLOSED',
          },
          { status: 403 }
        );
      }
    }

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
