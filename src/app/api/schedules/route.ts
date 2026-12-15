import { ClassType, WeekType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel, cacheGet, cacheSet } from '@/lib/cache';
import { notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import {
  detectScheduleCollisions,
  ScheduleWeekType,
} from '@/lib/schedule-collisions';
import { getConfiguredTimeSlots, resolveSlotTime } from '@/lib/time-slots';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const groupIdParam = searchParams.get('groupId') || '';

  const cacheKey = `schedule:v2:${user.role}:${user.id}:${groupIdParam}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  let groupFilterId: string | undefined = groupIdParam || undefined;
  let subgroupFilter: number | undefined;

  if (user.role === 'STUDENT' && user.studentProfile) {
    groupFilterId = user.studentProfile.groupId;
    subgroupFilter = user.studentProfile.subgroup;
  } else if (user.role === 'PARENT' && user.parentLinks[0]) {
    const st = await prisma.student.findUnique({
      where: { id: user.parentLinks[0].studentId },
    });
    if (st) {
      groupFilterId = st.groupId;
      subgroupFilter = st.subgroup;
    }
  }

  const streamWhere: Record<string, unknown> = {};
  if (groupFilterId) {
    streamWhere.groupId = groupFilterId;
  }
  if (subgroupFilter) {
    streamWhere.OR = [{ subgroup: 0 }, { subgroup: subgroupFilter }];
  }
  if (user.role === 'TEACHER' && !groupIdParam) {
    // Teacher sees their own classes OR substituted classes
    const schedules = await prisma.schedule.findMany({
      where: {
        OR: [
          { stream: { teacherId: user.id } },
          { substituteTeacherId: user.id },
        ],
      },
      include: {
        stream: {
          include: {
            subject: true,
            group: true,
            teacher: { select: { id: true, fullName: true } },
          },
        },
        substituteTeacher: { select: { id: true, fullName: true } },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
    });
    const [groups, streams, teachers, timeSlots] = await Promise.all([
      prisma.group.findMany({ orderBy: { name: 'asc' } }),
      prisma.stream.findMany({
        include: { subject: true, group: true, teacher: { select: { id: true, fullName: true } } },
        orderBy: { code: 'asc' },
      }),
      prisma.user.findMany({
        where: { role: 'TEACHER', isActive: true },
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' },
      }),
      getConfiguredTimeSlots(prisma),
    ]);
    const payload = { schedules, groups, streams, teachers, timeSlots };
    await cacheSet(cacheKey, payload, 60);
    return NextResponse.json(payload);
  }

  const [schedules, groups, streams, teachers, timeSlots] = await Promise.all([
    prisma.schedule.findMany({
      where: {
        ...(Object.keys(streamWhere).length > 0 ? { stream: streamWhere } : {}),
        ...(user.role === 'STUDENT' || user.role === 'PARENT'
          ? { status: 'APPROVED' }
          : {}),
      },
      include: {
        stream: {
          include: {
            subject: true,
            group: true,
            teacher: { select: { id: true, fullName: true } },
          },
        },
        substituteTeacher: { select: { id: true, fullName: true } },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
    }),
    prisma.group.findMany({ orderBy: { name: 'asc' } }),
    prisma.stream.findMany({
      include: { subject: true, group: true, teacher: { select: { id: true, fullName: true } } },
      orderBy: { code: 'asc' },
    }),
    prisma.user.findMany({
      where: { role: 'TEACHER', isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    }),
    getConfiguredTimeSlots(prisma),
  ]);

  const payload = { schedules, groups, streams, teachers, timeSlots };
  await cacheSet(cacheKey, payload, 60);
  return NextResponse.json(payload);
}

const createScheduleSchema = z.object({
  streamId: z.string().min(1),
  dayOfWeek: z.number().int().min(1).max(6),
  pairNumber: z.number().int().min(1).max(12),
  building: z.string().trim().min(1),
  room: z.string().trim().min(1),
  classType: z.enum(['LECTURE', 'LAB', 'PRACTICE', 'SROP']).default('LECTURE'),
  weekType: z.enum(['ALL', 'NUMERATOR', 'DENOMINATOR']).default('ALL'),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = createScheduleSchema.parse(await req.json());
    const stream = await prisma.stream.findUnique({ where: { id: parsed.streamId } });
    if (!stream) {
      return NextResponse.json({ error: 'Учебный поток не найден' }, { status: 404 });
    }

    const existing = await prisma.schedule.findMany({
      include: { stream: true },
    });

    const collisions = detectScheduleCollisions(
      {
        streamId: stream.id,
        dayOfWeek: parsed.dayOfWeek,
        pairNumber: parsed.pairNumber,
        building: parsed.building,
        room: parsed.room,
        weekType: parsed.weekType as ScheduleWeekType,
        teacherId: stream.teacherId,
        groupId: stream.groupId,
        subgroup: stream.subgroup,
        semester: stream.semester,
        academicYear: stream.academicYear,
      },
      existing.map((e) => ({
        id: e.id,
        streamId: e.streamId,
        dayOfWeek: e.dayOfWeek,
        pairNumber: e.pairNumber,
        building: e.building,
        room: e.room,
        weekType: e.weekType as ScheduleWeekType,
        teacherId: e.substituteTeacherId || e.stream.teacherId,
        groupId: e.stream.groupId,
        subgroup: e.stream.subgroup,
        semester: e.stream.semester,
        academicYear: e.stream.academicYear,
      }))
    );

    if (collisions.length > 0) {
      return NextResponse.json(
        {
          error: collisions.map((c) => c.message).join('; '),
          collisions,
        },
        { status: 409 }
      );
    }

    const configuredSlots = await getConfiguredTimeSlots(prisma);
    const times = resolveSlotTime(configuredSlots, parsed.pairNumber);

    const created = await prisma.schedule.create({
      data: {
        streamId: stream.id,
        dayOfWeek: parsed.dayOfWeek,
        pairNumber: parsed.pairNumber,
        startTime: times.start,
        endTime: times.end,
        room: parsed.room,
        building: parsed.building,
        classType: parsed.classType as ClassType,
        weekType: parsed.weekType as WeekType,
        status: user.role === 'DEPT_HEAD' || user.role === 'ADMIN' ? 'APPROVED' : 'DRAFT',
        approvedBy: user.role === 'DEPT_HEAD' || user.role === 'ADMIN' ? user.id : null,
      },
    });

    await cacheDel('schedule:', true);
    await notifyStaffUser({
      userId: stream.teacherId,
      title: 'Обновление расписания занятий',
      body: `Назначено занятие на ${times.start}–${times.end}, ауд. ${parsed.building}-${parsed.room}.`,
      link: '/schedule',
      type: 'SCHEDULE_CHANGE',
    });

    return NextResponse.json({ schedule: created }, { status: 201 });
  } catch (err) {
    console.error('[Schedules POST]', err);
    return NextResponse.json({ error: 'Ошибка добавления занятия' }, { status: 400 });
  }
}

const patchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('APPROVE'),
    scheduleId: z.string().min(1),
  }),
  z.object({
    action: z.literal('SUBSTITUTE'),
    scheduleId: z.string().min(1),
    substituteTeacherId: z.string().min(1),
    substitutionDate: z.string().min(4),
    substitutionNote: z.string().optional(),
  }),
  z.object({
    action: z.literal('UPDATE'),
    scheduleId: z.string().min(1),
    streamId: z.string().min(1),
    dayOfWeek: z.number().int().min(1).max(6),
    pairNumber: z.number().int().min(1).max(12),
    building: z.string().trim().min(1),
    room: z.string().trim().min(1),
    classType: z.enum(['LECTURE', 'LAB', 'PRACTICE', 'SROP']),
    weekType: z.enum(['ALL', 'NUMERATOR', 'DENOMINATOR']),
    clearSubstitution: z.boolean().optional(),
  }),
]);

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = patchSchema.parse(await req.json());

    if (parsed.action === 'APPROVE') {
      if (!['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
        return NextResponse.json(
          { error: 'Утверждать расписание может только зав. отделением (DEPT_HEAD)' },
          { status: 403 }
        );
      }
      await prisma.schedule.update({
        where: { id: parsed.scheduleId },
        data: { status: 'APPROVED', approvedBy: user.id },
      });
      await cacheDel('schedule:', true);
      return NextResponse.json({ ok: true });
    }

    if (parsed.action === 'UPDATE') {
      const existingSlot = await prisma.schedule.findUnique({
        where: { id: parsed.scheduleId },
      });
      if (!existingSlot) {
        return NextResponse.json({ error: 'Занятие не найдено' }, { status: 404 });
      }

      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: { subject: true, group: true },
      });
      if (!stream) {
        return NextResponse.json({ error: 'Учебный поток не найден' }, { status: 404 });
      }

      const allSlots = await prisma.schedule.findMany({
        include: { stream: true },
      });

      const effectiveTeacherId =
        parsed.clearSubstitution
          ? stream.teacherId
          : existingSlot.substituteTeacherId || stream.teacherId;

      const collisions = detectScheduleCollisions(
        {
          id: existingSlot.id,
          streamId: stream.id,
          dayOfWeek: parsed.dayOfWeek,
          pairNumber: parsed.pairNumber,
          building: parsed.building,
          room: parsed.room,
          weekType: parsed.weekType as ScheduleWeekType,
          teacherId: effectiveTeacherId,
          groupId: stream.groupId,
          subgroup: stream.subgroup,
          semester: stream.semester,
          academicYear: stream.academicYear,
        },
        allSlots.map((e) => ({
          id: e.id,
          streamId: e.streamId,
          dayOfWeek: e.dayOfWeek,
          pairNumber: e.pairNumber,
          building: e.building,
          room: e.room,
          weekType: e.weekType as ScheduleWeekType,
          teacherId: e.substituteTeacherId || e.stream.teacherId,
          groupId: e.stream.groupId,
          subgroup: e.stream.subgroup,
          semester: e.stream.semester,
          academicYear: e.stream.academicYear,
        }))
      );

      if (collisions.length > 0) {
        return NextResponse.json(
          {
            error: collisions.map((c) => c.message).join('; '),
            collisions,
          },
          { status: 409 }
        );
      }

      const configuredSlots = await getConfiguredTimeSlots(prisma);
      const times = resolveSlotTime(configuredSlots, parsed.pairNumber);

      const updated = await prisma.schedule.update({
        where: { id: existingSlot.id },
        data: {
          streamId: stream.id,
          dayOfWeek: parsed.dayOfWeek,
          pairNumber: parsed.pairNumber,
          startTime: times.start,
          endTime: times.end,
          building: parsed.building,
          room: parsed.room,
          classType: parsed.classType as ClassType,
          weekType: parsed.weekType as WeekType,
          ...(parsed.clearSubstitution
            ? {
                substituteTeacherId: null,
                substitutionDate: null,
                substitutionNote: null,
              }
            : {}),
        },
      });

      await cacheDel('schedule:', true);
      await notifyStaffUser({
        userId: stream.teacherId,
        title: 'Изменено занятие в расписании',
        body: `${stream.subject.nameRu} (${stream.group.name}): ${times.start}–${times.end}, ${parsed.building}, ауд. ${parsed.room}.`,
        link: '/schedule',
        type: 'SCHEDULE_CHANGE',
      });

      return NextResponse.json({ ok: true, schedule: updated });
    }

    const slot = await prisma.schedule.findUnique({
      where: { id: parsed.scheduleId },
      include: { stream: { include: { subject: true, group: true } } },
    });
    if (!slot) {
      return NextResponse.json({ error: 'Занятие не найдено' }, { status: 404 });
    }

    await prisma.schedule.update({
      where: { id: slot.id },
      data: {
        substituteTeacherId: parsed.substituteTeacherId,
        substitutionDate: new Date(parsed.substitutionDate),
        substitutionNote: parsed.substitutionNote || 'Оперативная замена преподавателя',
        status: 'APPROVED', // Instant substitution takes effect immediately
      },
    });

    await cacheDel('schedule:', true);

    const notifyTasks: Array<Promise<boolean>> = [
      notifyStaffUser({
        userId: slot.stream.teacherId,
        title: 'Оформлена замена преподавателя',
        body: `${slot.stream.subject.nameRu} (${slot.stream.group.name}), дата: ${parsed.substitutionDate}`,
        link: '/schedule',
        type: 'SCHEDULE_SUBSTITUTION',
      }),
      notifyStaffUser({
        userId: parsed.substituteTeacherId,
        title: 'Назначена замена занятия',
        body: `Вы назначены на замену: ${slot.stream.subject.nameRu} (${slot.stream.group.name}), ${slot.startTime}–${slot.endTime}, ауд. ${slot.room}`,
        link: '/schedule',
        type: 'SCHEDULE_SUBSTITUTION',
      }),
    ];
    if (slot.stream.group.curatorId) {
      notifyTasks.push(
        notifyStaffUser({
          userId: slot.stream.group.curatorId,
          title: `Замена преподавателя в группе ${slot.stream.group.name}`,
          body: `${slot.stream.subject.nameRu} (${parsed.substitutionDate}, ${slot.startTime}–${slot.endTime})`,
          link: '/schedule',
          type: 'SCHEDULE_SUBSTITUTION',
        })
      );
    }
    await Promise.all(notifyTasks);

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Ошибка обновления расписания' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  await prisma.schedule.delete({ where: { id } });
  await cacheDel('schedule:', true);
  return NextResponse.json({ ok: true });
}
