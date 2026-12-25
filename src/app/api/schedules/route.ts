import { ClassType, WeekType } from '@prisma/client';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel, cacheGet, cacheSet } from '@/lib/cache';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import {
  detectScheduleCollisions,
  ScheduleWeekType,
} from '@/lib/schedule-collisions';
import {
  getGroupPeriodOnDate,
  getGroupStudyGraph,
  getNextTheoryStart,
  getWeekMeta,
  isGroupStudyingOnDate,
  STUDY_PERIOD_LABELS,
} from '@/lib/study-graph';
import {
  getConfiguredTimeSlots,
  getDayBellOverrides,
  resolveSlotTime,
} from '@/lib/time-slots';

const ACTIVE_CHILD_COOKIE = 'etec_active_child';

function computeOverlapMap(
  slots: Array<{
    id: string;
    streamId: string;
    dayOfWeek: number;
    pairNumber: number;
    building: string;
    room: string;
    substituteTeacherId: string | null;
    stream: {
      teacherId: string;
      groupId: string;
      subgroup: number;
      semester: number;
      academicYear: string;
    };
  }>
): Record<string, string[]> {
  const candidates = slots.map((e) => ({
    id: e.id,
    streamId: e.streamId,
    dayOfWeek: e.dayOfWeek,
    pairNumber: e.pairNumber,
    building: e.building,
    room: e.room,
    weekType: 'ALL' as ScheduleWeekType,
    teacherId: e.substituteTeacherId || e.stream.teacherId,
    groupId: e.stream.groupId,
    subgroup: e.stream.subgroup,
    semester: e.stream.semester,
    academicYear: e.stream.academicYear,
  }));

  const map: Record<string, string[]> = {};
  for (let i = 0; i < slots.length; i++) {
    const cols = detectScheduleCollisions(candidates[i], candidates);
    if (cols.length > 0) {
      map[slots[i].id] = Array.from(new Set(cols.map((c) => c.message)));
    }
  }
  return map;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const groupIdParam = searchParams.get('groupId') || '';
  const weekStartParam = searchParams.get('weekStart') || '';
  const showAllParam =
    searchParams.get('showAll') === '1' && ['DISPATCHER', 'ADMIN'].includes(user.role);
  const weekMeta = getWeekMeta(weekStartParam);

  const cookieStore = await cookies();
  const activeChildId =
    user.role === 'PARENT'
      ? cookieStore.get(ACTIVE_CHILD_COOKIE)?.value || user.parentLinks[0]?.studentId || ''
      : '';

  const cacheKey = `schedule:v4:${user.role}:${user.id}:${groupIdParam}:${activeChildId}:${weekMeta.weekStart}:${showAllParam ? 'all' : 'graph'}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  let groupFilterId: string | undefined = groupIdParam || undefined;
  let subgroupFilter: number | undefined;

  if (user.role === 'STUDENT' && user.studentProfile) {
    groupFilterId = user.studentProfile.groupId;
    subgroupFilter = user.studentProfile.subgroup;
  } else if (user.role === 'PARENT' && activeChildId) {
    const st = await prisma.student.findUnique({ where: { id: activeChildId } });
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

  const scheduleWhere =
    user.role === 'TEACHER' && !groupIdParam
      ? {
          OR: [{ stream: { teacherId: user.id } }, { substituteTeacherId: user.id }],
        }
      : Object.keys(streamWhere).length > 0
      ? { stream: streamWhere }
      : {};

  const [schedules, allCollegeSchedules, groups, streams, teachers, curatedGroups, timeSlots, dayOverrides, studyGraph] =
    await Promise.all([
      prisma.schedule.findMany({
        where: scheduleWhere,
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
      ['DISPATCHER', 'ADMIN'].includes(user.role)
        ? prisma.schedule.findMany({
            include: {
              stream: {
                include: {
                  subject: { select: { nameRu: true } },
                  group: { select: { id: true, name: true } },
                  teacher: { select: { id: true, fullName: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      prisma.group.findMany({
        select: {
          id: true,
          name: true,
          course: true,
          specialty: { select: { nameRu: true } },
        },
        orderBy: { name: 'asc' },
      }),
      ['DISPATCHER', 'ADMIN'].includes(user.role)
        ? prisma.stream.findMany({
            include: {
              subject: true,
              group: true,
              teacher: { select: { id: true, fullName: true } },
            },
            orderBy: { code: 'asc' },
          })
        : Promise.resolve([]),
      ['DISPATCHER', 'ADMIN'].includes(user.role)
        ? prisma.user.findMany({
            where: { role: { in: ['TEACHER', 'DISPATCHER', 'DEPT_HEAD'] }, isActive: true },
            select: { id: true, fullName: true },
            orderBy: { fullName: 'asc' },
          })
        : Promise.resolve([]),
      ['TEACHER', 'CURATOR', 'DISPATCHER', 'DEPT_HEAD'].includes(user.role)
        ? prisma.group.findMany({
            where: { curatorId: user.id },
            select: { id: true, name: true, course: true },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      getConfiguredTimeSlots(prisma),
      getDayBellOverrides(prisma),
      getGroupStudyGraph(prisma),
    ]);

  const dayDateByDow = new Map<number, { date: string; label: string }>();
  for (const d of weekMeta.days) {
    dayDateByDow.set(d.dayOfWeek, { date: d.date, label: d.label });
  }

  // Filter lessons by per-group Study Process Graph (unless Dispatcher toggles master template mode)
  const inactiveGroupMap = new Map<
    string,
    { groupName: string; kind: string; statusLabel: string; nextTheoryStart: string | null }
  >();
  const activeGroupNames = new Set<string>();

  const filteredSchedules = schedules.filter((s) => {
    const gName = s.stream.group.name;
    const dayInfo = dayDateByDow.get(s.dayOfWeek);
    if (!dayInfo) return true;
    const active = isGroupStudyingOnDate(studyGraph, gName, dayInfo.date);
    if (active) {
      activeGroupNames.add(gName);
      return true;
    }
    if (!inactiveGroupMap.has(gName)) {
      const period = getGroupPeriodOnDate(studyGraph, gName, dayInfo.date);
      const kind = period?.kind || 'VACATION';
      inactiveGroupMap.set(gName, {
        groupName: gName,
        kind,
        statusLabel: STUDY_PERIOD_LABELS[kind] || kind,
        nextTheoryStart: getNextTheoryStart(studyGraph, gName, weekMeta.weekStart),
      });
    }
    return showAllParam;
  });

  // Only list groups that had NO active theory days on this week as inactive
  const inactiveGroups = Array.from(inactiveGroupMap.values())
    .filter((ig) => !activeGroupNames.has(ig.groupName))
    .sort((a, b) => a.groupName.localeCompare(b.groupName, 'ru'));

  const overlapMap =
    allCollegeSchedules.length > 0 ? computeOverlapMap(allCollegeSchedules) : {};

  const payload = {
    schedules: filteredSchedules.map((s) => {
      const dayInfo = dayDateByDow.get(s.dayOfWeek);
      return {
        ...s,
        lessonDate: dayInfo?.date || null,
        lessonDateLabel: dayInfo?.label || null,
        overlaps: overlapMap[s.id] || [],
        stream: {
          ...s.stream,
          subject: {
            ...s.stream.subject,
            nameRu: cleanSubjectDisplayName(s.stream.subject.nameRu),
          },
        },
      };
    }),
    weekMeta,
    inactiveGroups,
    showAll: showAllParam,
    totalTemplateSchedules: schedules.length,
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      course: g.course,
      specialtyName: g.specialty?.nameRu || '',
    })),
    allCollegeSlots: allCollegeSchedules.map((sc) => ({
      id: sc.id,
      streamId: sc.streamId,
      dayOfWeek: sc.dayOfWeek,
      pairNumber: sc.pairNumber,
      startTime: sc.startTime,
      endTime: sc.endTime,
      room: sc.room,
      building: sc.building,
      classType: sc.classType,
      teacherId: sc.substituteTeacherId || sc.stream.teacherId,
      teacherName: sc.stream.teacher.fullName,
      groupId: sc.stream.groupId,
      groupName: sc.stream.group.name,
      subjectName: cleanSubjectDisplayName(sc.stream.subject.nameRu),
    })),
    curatedGroups,
    streams: streams.map((st) => ({
      ...st,
      subject: {
        ...st.subject,
        nameRu: cleanSubjectDisplayName(st.subject.nameRu),
      },
    })),
    teachers,
    timeSlots,
    dayOverrides,
    canManage: ['DISPATCHER', 'ADMIN'].includes(user.role),
    canEditBellSchedule: ['DISPATCHER', 'REGISTRAR', 'ADMIN'].includes(user.role),
  };

  await cacheSet(cacheKey, payload, 45);
  return NextResponse.json(payload);
}

const createScheduleSchema = z.object({
  streamId: z.string().min(1),
  dayOfWeek: z.number().int().min(1).max(6),
  pairNumber: z.number().int().min(1).max(12),
  building: z.string().trim().min(1),
  room: z.string().trim().min(1),
  classType: z.enum(['LECTURE', 'LAB', 'PRACTICE', 'SROP']).default('LECTURE'),
  allowOverlap: z.boolean().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Редактировать расписание может только диспетчер расписания' },
      { status: 403 }
    );
  }

  try {
    const parsed = createScheduleSchema.parse(await req.json());
    const stream = await prisma.stream.findUnique({
      where: { id: parsed.streamId },
      include: { subject: true, group: true },
    });
    if (!stream) {
      return NextResponse.json({ error: 'Учебный поток не найден' }, { status: 404 });
    }

    const existing = await prisma.schedule.findMany({ include: { stream: true } });

    const collisions = detectScheduleCollisions(
      {
        streamId: stream.id,
        dayOfWeek: parsed.dayOfWeek,
        pairNumber: parsed.pairNumber,
        building: parsed.building,
        room: parsed.room,
        weekType: 'ALL',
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
        weekType: 'ALL' as ScheduleWeekType,
        teacherId: e.substituteTeacherId || e.stream.teacherId,
        groupId: e.stream.groupId,
        subgroup: e.stream.subgroup,
        semester: e.stream.semester,
        academicYear: e.stream.academicYear,
      }))
    );

    // TZ 5.3 & 6.5: Overlaps are ALLOWED after confirmation!
    if (collisions.length > 0 && !parsed.allowOverlap) {
      return NextResponse.json(
        {
          warning: true,
          canForceOverlap: true,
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
        weekType: 'ALL' as WeekType,
        status: 'APPROVED',
        approvedBy: user.id,
      },
    });

    await cacheDel('schedule:', true);
    await notifyStaffUser({
      userId: stream.teacherId,
      title: 'Обновление расписания занятий',
      body: `${cleanSubjectDisplayName(stream.subject.nameRu)} (${stream.group.name}): ${times.start}–${times.end}, ${parsed.building}, ауд. ${parsed.room}.`,
      link: '/schedule',
      type: 'SCHEDULE_CHANGE',
    });

    return NextResponse.json(
      { schedule: created, hasOverlap: collisions.length > 0 },
      { status: 201 }
    );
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
    clearSubstitution: z.boolean().optional(),
    allowOverlap: z.boolean().optional(),
  }),
]);

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = patchSchema.parse(await req.json());

    if (parsed.action === 'APPROVE') {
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

      const allSlots = await prisma.schedule.findMany({ include: { stream: true } });
      const effectiveTeacherId = parsed.clearSubstitution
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
          weekType: 'ALL',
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
          weekType: 'ALL' as ScheduleWeekType,
          teacherId: e.substituteTeacherId || e.stream.teacherId,
          groupId: e.stream.groupId,
          subgroup: e.stream.subgroup,
          semester: e.stream.semester,
          academicYear: e.stream.academicYear,
        }))
      );

      if (collisions.length > 0 && !parsed.allowOverlap) {
        return NextResponse.json(
          {
            warning: true,
            canForceOverlap: true,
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
          weekType: 'ALL',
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
        body: `${cleanSubjectDisplayName(stream.subject.nameRu)} (${stream.group.name}): ${times.start}–${times.end}, ${parsed.building}, ауд. ${parsed.room}.`,
        link: '/schedule',
        type: 'SCHEDULE_CHANGE',
      });

      return NextResponse.json({
        ok: true,
        schedule: updated,
        hasOverlap: collisions.length > 0,
      });
    }

    // SUBSTITUTE (TZ 5.3: substitution only affects schedule, NOT teaching hours audit)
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
        status: 'APPROVED',
      },
    });

    await cacheDel('schedule:', true);
    await Promise.all([
      notifyStaffUser({
        userId: slot.stream.teacherId,
        title: 'Оформлена замена преподавателя',
        body: `${cleanSubjectDisplayName(slot.stream.subject.nameRu)} (${slot.stream.group.name}), дата: ${parsed.substitutionDate}`,
        link: '/schedule',
        type: 'SCHEDULE_SUBSTITUTION',
      }),
      notifyStaffUser({
        userId: parsed.substituteTeacherId,
        title: 'Назначена замена занятия',
        body: `Вы назначены на замену: ${cleanSubjectDisplayName(slot.stream.subject.nameRu)} (${slot.stream.group.name}), ${slot.startTime}–${slot.endTime}, ауд. ${slot.room}`,
        link: '/schedule',
        type: 'SCHEDULE_SUBSTITUTION',
      }),
    ]);

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Ошибка обновления расписания' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  await prisma.schedule.delete({ where: { id } });
  await cacheDel('schedule:', true);
  return NextResponse.json({ ok: true });
}
