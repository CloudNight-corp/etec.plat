import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';

const DAY_NAMES: Record<number, string> = {
  1: 'Понедельник',
  2: 'Вторник',
  3: 'Среда',
  4: 'Четверг',
  5: 'Пятница',
  6: 'Суббота',
};

/**
 * TZ Section 5.3: Вычитка преподавателей (for Dispatcher).
 * Hours are computed purely from Schedule (1 pair = 90 min = 2 academic hours),
 * grouped by day, week total, and month total (x 4 weeks).
 * Substitutions do NOT affect вычитка hours; NO comparison with tarification plan.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'TEACHER', 'CURATOR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const isTeacherOnly = user.role === 'TEACHER' || user.role === 'CURATOR';

  const [teachers, schedules] = await Promise.all([
    prisma.user.findMany({
      where: isTeacherOnly
        ? { id: user.id }
        : { role: 'TEACHER', isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    }),
    prisma.schedule.findMany({
      where: isTeacherOnly ? { stream: { teacherId: user.id } } : undefined,
      include: {
        stream: {
          include: {
            subject: { select: { nameRu: true } },
            group: { select: { name: true } },
            teacher: { select: { id: true, fullName: true } },
          },
        },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
    }),
  ]);

  const HOURS_PER_PAIR = 2; // 90-minute college pair = 2 academic hours

  const byTeacher = new Map<
    string,
    {
      teacherId: string;
      fullName: string;
      hoursByDay: Record<number, number>;
      weeklyPairs: number;
      weeklyHours: number;
      monthlyHours: number;
      lessons: Array<{
        id: string;
        dayOfWeek: number;
        dayLabel: string;
        startTime: string;
        endTime: string;
        subjectName: string;
        groupName: string;
        room: string;
        hours: number;
      }>;
    }
  >();

  for (const t of teachers) {
    byTeacher.set(t.id, {
      teacherId: t.id,
      fullName: t.fullName,
      hoursByDay: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
      weeklyPairs: 0,
      weeklyHours: 0,
      monthlyHours: 0,
      lessons: [],
    });
  }

  for (const s of schedules) {
    // TZ 5.3: Substitutions do NOT affect вычитка — always credit stream.teacherId
    const tid = s.stream.teacherId;
    let entry = byTeacher.get(tid);
    if (!entry) {
      entry = {
        teacherId: tid,
        fullName: s.stream.teacher.fullName,
        hoursByDay: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
        weeklyPairs: 0,
        weeklyHours: 0,
        monthlyHours: 0,
        lessons: [],
      };
      byTeacher.set(tid, entry);
    }

    entry.hoursByDay[s.dayOfWeek] = (entry.hoursByDay[s.dayOfWeek] || 0) + HOURS_PER_PAIR;
    entry.weeklyPairs += 1;
    entry.weeklyHours += HOURS_PER_PAIR;
    entry.monthlyHours = entry.weeklyHours * 4;
    entry.lessons.push({
      id: s.id,
      dayOfWeek: s.dayOfWeek,
      dayLabel: DAY_NAMES[s.dayOfWeek] || `День ${s.dayOfWeek}`,
      startTime: s.startTime,
      endTime: s.endTime,
      subjectName: cleanSubjectDisplayName(s.stream.subject.nameRu),
      groupName: s.stream.group.name,
      room: s.room,
      hours: HOURS_PER_PAIR,
    });
  }

  const rows = Array.from(byTeacher.values()).sort((a, b) => {
    if (b.weeklyHours !== a.weeklyHours) return b.weeklyHours - a.weeklyHours;
    return compareKzRu(a.fullName, b.fullName);
  });

  const activeTeachersCount = rows.filter((r) => r.weeklyHours > 0).length;
  const totalWeeklyHours = rows.reduce((s, r) => s + r.weeklyHours, 0);
  const totalMonthlyHours = rows.reduce((s, r) => s + r.monthlyHours, 0);

  return NextResponse.json({
    hoursPerPair: HOURS_PER_PAIR,
    isTeacherView: isTeacherOnly,
    summary: {
      activeTeachersCount,
      totalWeeklyHours,
      totalMonthlyHours,
      totalPairsPerWeek: schedules.length,
    },
    teachers: rows,
  });
}
