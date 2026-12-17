'use client';

import Link from 'next/link';
import * as React from 'react';
import { CLASS_TYPE_RU, cleanSubjectDisplayName } from '@/lib/labels';
import type { WeekDayInfo } from '@/lib/study-graph';
import type { LessonTimeSlot } from '@/lib/time-slots';
import { cn } from '@/lib/utils';

export interface WeeklyGridLesson {
  id: string;
  dayOfWeek: number; // 1..6
  pairNumber: number;
  startTime: string;
  endTime: string;
  subjectName: string;
  groupName?: string;
  teacherName?: string;
  building: string;
  room: string;
  classType: string;
  streamId?: string;
}

const DAYS = [
  { num: 1, short: 'Пн', full: 'Понедельник' },
  { num: 2, short: 'Вт', full: 'Вторник' },
  { num: 3, short: 'Ср', full: 'Среда' },
  { num: 4, short: 'Чт', full: 'Четверг' },
  { num: 5, short: 'Пт', full: 'Пятница' },
  { num: 6, short: 'Сб', full: 'Суббота' },
];

/**
 * Full-width Mon–Sat timetable grid (TZ 5.5 & 5.6):
 * - Desktop: columns = Mon–Sat (today highlighted), rows = 90-min time slots
 * - Mobile: single day view with day-switcher bar
 */
export function WeeklyScheduleGrid({
  lessons,
  timeSlots,
  todayDow,
  weekDays,
  weekRangeLabel,
  showJournalLink = false,
  showTeacher = false,
  showGroup = true,
  title = 'Расписание на неделю',
}: {
  lessons: WeeklyGridLesson[];
  timeSlots: LessonTimeSlot[];
  todayDow: number;
  weekDays?: WeekDayInfo[];
  weekRangeLabel?: string;
  showJournalLink?: boolean;
  showTeacher?: boolean;
  showGroup?: boolean;
  title?: string;
}) {
  const safeToday = todayDow >= 1 && todayDow <= 6 ? todayDow : 1;
  const [mobileDay, setMobileDay] = React.useState<number>(safeToday);

  // Determine active slot rows (at least the configured slots that have lessons or first 5 slots)
  const usedSlotNums = React.useMemo(() => {
    const maxUsed = lessons.reduce((m, l) => Math.max(m, l.pairNumber), 0);
    const minRows = Math.min(timeSlots.length, Math.max(4, maxUsed));
    return timeSlots.slice(0, Math.max(minRows, maxUsed));
  }, [lessons, timeSlots]);

  const byCell = React.useMemo(() => {
    const map = new Map<string, WeeklyGridLesson[]>();
    for (const l of lessons) {
      const key = `${l.dayOfWeek}:${l.pairNumber}`;
      const list = map.get(key) ?? [];
      list.push(l);
      map.set(key, list);
    }
    return map;
  }, [lessons]);

  const mobileDayLessons = React.useMemo(
    () =>
      lessons
        .filter((l) => l.dayOfWeek === mobileDay)
        .sort((a, b) => a.pairNumber - b.pairNumber),
    [lessons, mobileDay]
  );

  return (
    <div className="rounded-lg border border-slate-200/90 bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-bold text-[#182840]">{title}</h2>
          {weekRangeLabel && (
            <span className="rounded bg-[#F7F9FC] border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
              {weekRangeLabel}
            </span>
          )}
        </div>
        <Link
          href="/schedule"
          className="text-xs font-semibold text-[#EA580C] hover:underline"
        >
          Полное расписание
        </Link>
      </div>

      {/* Mobile: Single Day with Day Switcher */}
      <div className="md:hidden p-3.5 space-y-3">
        <div className="grid grid-cols-6 gap-1">
          {DAYS.map((d) => {
            const count = lessons.filter((l) => l.dayOfWeek === d.num).length;
            const active = mobileDay === d.num;
            return (
              <button
                key={d.num}
                type="button"
                onClick={() => setMobileDay(d.num)}
                className={cn(
                  'rounded-md border py-1.5 text-center text-xs font-bold transition',
                  active
                    ? 'border-[#182840] bg-[#182840] text-white'
                    : d.num === safeToday
                    ? 'border-[#EA580C]/50 bg-[#FDF2EA] text-[#C25314]'
                    : 'border-slate-200 bg-[#F7F9FC] text-slate-600'
                )}
              >
                <div>{d.short}</div>
                <div className={cn('text-[9px] font-normal', active ? 'text-slate-300' : 'text-slate-400')}>
                  {count}
                </div>
              </button>
            );
          })}
        </div>

        {mobileDayLessons.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            В этот день занятий нет
          </p>
        ) : (
          <div className="space-y-2">
            {mobileDayLessons.map((l) => (
              <div
                key={l.id}
                className="rounded-md border border-slate-200 bg-[#F7F9FC] p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#182840] tabular-nums">
                    {l.startTime}–{l.endTime}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {CLASS_TYPE_RU[l.classType] || l.classType}
                  </span>
                </div>
                <p className="text-sm font-bold text-[#182840] leading-snug">
                  {cleanSubjectDisplayName(l.subjectName)}
                </p>
                <p className="text-xs text-slate-600">
                  {showGroup && l.groupName ? `${l.groupName} · ` : ''}
                  {showTeacher && l.teacherName ? `${l.teacherName} · ` : ''}
                  {l.building}, ауд. {l.room}
                </p>
                {showJournalLink && l.streamId && (
                  <div className="pt-1">
                    <Link
                      href={`/journal?streamId=${l.streamId}`}
                      className="text-xs font-semibold text-[#EA580C] hover:underline"
                    >
                      Открыть журнал →
                    </Link>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop: Full-width Weekly Grid (Columns = Mon–Sat, Rows = Pairs / Time Slots) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse table-fixed min-w-[820px]">
          <thead>
            <tr className="border-b border-slate-200 bg-[#F7F9FC]">
              <th className="w-[104px] p-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500 border-r border-slate-200/80">
                Время
              </th>
              {DAYS.map((d) => {
                const wd = weekDays?.find((x) => x.dayOfWeek === d.num);
                const isToday = wd ? wd.isToday : d.num === safeToday;
                return (
                  <th
                    key={d.num}
                    className={cn(
                      'p-2.5 text-left text-xs font-bold border-r last:border-r-0 border-slate-200/80',
                      isToday ? 'bg-[#FDF2EA]/80 text-[#182840]' : 'text-slate-600'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div>
                        <span>{d.full}</span>
                        {wd && (
                          <span className="ml-1.5 text-[11px] font-medium text-slate-400 tabular-nums">
                            {wd.label}
                          </span>
                        )}
                      </div>
                      {isToday && (
                        <span className="rounded bg-[#182840] px-1.5 py-0.5 text-[9px] font-semibold text-white leading-none">
                          Сегодня
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80">
            {usedSlotNums.map((slot) => (
              <tr key={slot.slot} className="align-top">
                <td className="p-2.5 border-r border-slate-200/80 bg-[#F7F9FC]/60">
                  <p className="text-xs font-extrabold text-[#182840] tabular-nums">
                    {slot.start}–{slot.end}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{slot.slot} пара</p>
                </td>
                {DAYS.map((d) => {
                  const isToday = d.num === safeToday;
                  const cellLessons = byCell.get(`${d.num}:${slot.slot}`) ?? [];
                  return (
                    <td
                      key={d.num}
                      className={cn(
                        'p-2 border-r last:border-r-0 border-slate-200/80 min-h-[76px]',
                        isToday && 'bg-[#FDF2EA]/35'
                      )}
                    >
                      {cellLessons.length === 0 ? (
                        <div className="h-12" />
                      ) : (
                        <div className="space-y-1.5">
                          {cellLessons.map((l) => (
                            <div
                              key={l.id}
                              className="rounded-md border border-slate-200 bg-white p-2 space-y-1 shadow-[0_1px_2px_rgba(24,40,64,0.04)]"
                            >
                              <p className="text-[11px] font-bold text-[#182840] leading-snug line-clamp-2">
                                {cleanSubjectDisplayName(l.subjectName)}
                              </p>
                              <p className="text-[10px] text-slate-500 leading-tight">
                                {showGroup && l.groupName && (
                                  <span className="font-semibold text-slate-700">
                                    {l.groupName}
                                  </span>
                                )}
                                {showGroup && l.groupName && ' · '}
                                ауд. {l.room}
                              </p>
                              {showTeacher && l.teacherName && (
                                <p className="text-[10px] text-slate-500 truncate">
                                  {l.teacherName}
                                </p>
                              )}
                              {showJournalLink && l.streamId && (
                                <Link
                                  href={`/journal?streamId=${l.streamId}`}
                                  className="inline-block text-[10px] font-semibold text-[#EA580C] hover:underline pt-0.5"
                                >
                                  Журнал →
                                </Link>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
