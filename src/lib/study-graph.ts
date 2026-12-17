import type { PrismaClient } from '@prisma/client';

export const GROUP_STUDY_GRAPH_KEY = 'group_study_graph_json';

export type StudyPeriodKind =
  | 'THEORY'
  | 'PO'
  | 'UP'
  | 'PP'
  | 'AA'
  | 'IA'
  | 'VACATION';

export const STUDY_PERIOD_LABELS: Record<StudyPeriodKind, string> = {
  THEORY: 'Теоретическое обучение',
  PO: 'Производственное обучение (ПО)',
  UP: 'Учебная практика (УП)',
  PP: 'Производственная практика (ПП)',
  AA: 'Промежуточная аттестация (АА)',
  IA: 'Итоговая аттестация (ИА)',
  VACATION: 'Каникулы',
};

export interface GroupStudyPeriod {
  start: string; // YYYY-MM-DD (inclusive)
  end: string; // YYYY-MM-DD (inclusive)
  kind: StudyPeriodKind;
  semester: 1 | 2;
}

export interface GroupStudyGraphMap {
  academicYear: string;
  groups: Record<string, GroupStudyPeriod[]>;
}

export interface JournalLessonSlot {
  slotIndex: number; // 1..N (maps to Grade.weekNumber)
  date: string; // YYYY-MM-DD
  label: string; // DD.MM
  weekdayShort: string; // Пн..Сб
}

export interface WeekDayInfo {
  dayOfWeek: number; // 1=Mon..6=Sat
  date: string; // YYYY-MM-DD
  label: string; // DD.MM
  shortDay: string;
  fullDay: string;
  isToday: boolean;
}

const KZ_HOLIDAYS = new Set([
  '2026-10-25', // Republic Day
  '2026-10-26',
  '2026-12-16', // Independence Day
  '2027-01-01',
  '2027-01-02',
  '2027-03-08',
  '2027-03-21',
  '2027-03-22',
  '2027-03-23',
  '2027-05-01',
  '2027-05-07',
  '2027-05-09',
  '2027-05-10',
]);

const WEEKDAY_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const WEEKDAY_FULL = [
  'Воскресенье',
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
];

export function normalizeGraphGroupKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/қ/g, 'к')
    .replace(/ғ/g, 'г')
    .replace(/ұ/g, 'у')
    .replace(/ү/g, 'у')
    .replace(/ө/g, 'о')
    .replace(/ә/g, 'а')
    .replace(/і/g, 'и')
    .replace(/һ/g, 'х')
    .replace(/ң/g, 'н')
    .replace(/(?:^|[\s\-–—])(вп|нд|тех-эл|тех|д)(?=$|[\s\-–—])/g, ' ')
    .replace(/[\s\-–—_]+/g, '')
    .replace(/^ума/, 'уиа')
    .trim();
}

export function formatIsoDateUTC(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDateUTC(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function formatRuShortDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}`;
}

export function formatRuFullDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

/**
 * Returns today's date in Asia/Almaty (UTC+5) as YYYY-MM-DD.
 */
export function getAlmatyTodayIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + 5 * 3600 * 1000);
  return formatIsoDateUTC(shifted);
}

/**
 * Returns the Monday (YYYY-MM-DD) of the week containing `dateIso`.
 */
export function getMondayOfWeek(dateIso: string): string {
  const d = parseIsoDateUTC(dateIso);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return formatIsoDateUTC(d);
}

export function shiftIsoDays(dateIso: string, deltaDays: number): string {
  const d = parseIsoDateUTC(dateIso);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return formatIsoDateUTC(d);
}

export function getWeekMeta(weekStartParam?: string | null, todayIso = getAlmatyTodayIso()) {
  const baseDate =
    weekStartParam && /^\d{4}-\d{2}-\d{2}$/.test(weekStartParam)
      ? weekStartParam
      : todayIso;
  const monday = getMondayOfWeek(baseDate);
  const days: WeekDayInfo[] = [];

  for (let i = 0; i < 6; i++) {
    const iso = shiftIsoDays(monday, i);
    const dow = i + 1;
    days.push({
      dayOfWeek: dow,
      date: iso,
      label: formatRuShortDate(iso),
      shortDay: WEEKDAY_SHORT[dow],
      fullDay: WEEKDAY_FULL[dow],
      isToday: iso === todayIso,
    });
  }

  const saturday = days[5].date;
  const yearLabel = saturday.slice(0, 4);
  return {
    weekStart: monday,
    weekEnd: saturday,
    prevWeekStart: shiftIsoDays(monday, -7),
    nextWeekStart: shiftIsoDays(monday, 7),
    todayIso,
    rangeLabel: `${formatRuShortDate(monday)} – ${formatRuShortDate(saturday)}.${yearLabel}`,
    days,
  };
}

export function getPeriodsForGroup(
  graph: GroupStudyGraphMap | null | undefined,
  groupName: string
): GroupStudyPeriod[] | null {
  if (!graph || !graph.groups) return null;
  if (graph.groups[groupName]) return graph.groups[groupName];
  const targetKey = normalizeGraphGroupKey(groupName);
  if (graph.groups[targetKey]) return graph.groups[targetKey];
  for (const [k, periods] of Object.entries(graph.groups)) {
    if (normalizeGraphGroupKey(k) === targetKey) {
      return periods;
    }
  }
  return null;
}

export function getGroupPeriodOnDate(
  graph: GroupStudyGraphMap | null | undefined,
  groupName: string,
  isoDate: string
): GroupStudyPeriod | null {
  const periods = getPeriodsForGroup(graph, groupName);
  if (periods && periods.length > 0) {
    const found = periods.find((p) => isoDate >= p.start && isoDate <= p.end);
    if (found) return found;
    // Outside explicitly defined ranges (e.g. late summer) -> vacation
    return { start: isoDate, end: isoDate, kind: 'VACATION', semester: isoDate < '2027-01-18' ? 1 : 2 };
  }

  // Fallback for groups not in the 2-4 course graph (e.g. 1st course): standard ETEC 2026-2027 semester dates
  if (isoDate >= '2026-09-01' && isoDate <= '2026-12-27') {
    return { start: '2026-09-01', end: '2026-12-27', kind: 'THEORY', semester: 1 };
  }
  if (isoDate >= '2027-01-18' && isoDate <= '2027-06-13') {
    return { start: '2027-01-18', end: '2027-06-13', kind: 'THEORY', semester: 2 };
  }
  return { start: isoDate, end: isoDate, kind: 'VACATION', semester: isoDate < '2027-01-18' ? 1 : 2 };
}

export function isGroupStudyingOnDate(
  graph: GroupStudyGraphMap | null | undefined,
  groupName: string,
  isoDate: string
): boolean {
  if (KZ_HOLIDAYS.has(isoDate)) return false;
  const dow = parseIsoDateUTC(isoDate).getUTCDay();
  if (dow === 0) return false; // Sunday
  const period = getGroupPeriodOnDate(graph, groupName, isoDate);
  return period?.kind === 'THEORY';
}

export function getNextTheoryStart(
  graph: GroupStudyGraphMap | null | undefined,
  groupName: string,
  afterIsoDate: string
): string | null {
  const periods = getPeriodsForGroup(graph, groupName);
  if (!periods) return null;
  const future = periods
    .filter((p) => p.kind === 'THEORY' && p.end >= afterIsoDate)
    .sort((a, b) => a.start.localeCompare(b.start));
  if (future.length === 0) return null;
  return future[0].start > afterIsoDate ? future[0].start : afterIsoDate;
}

/**
 * Generates the exact ordered list of real calendar lesson dates for a stream's Electronic Journal,
 * strictly following the group's THEORY windows in the official 2026-2027 Study Process Graph
 * and the stream's scheduled weekday(s).
 */
export function generateLessonDatesForStream(params: {
  graph: GroupStudyGraphMap | null | undefined;
  groupName: string;
  scheduledDaysOfWeek: number[]; // unique 1..6 (e.g. [1, 3, 5])
  semester: number; // 1 or 2
}): {
  slots: JournalLessonSlot[];
  theoryRanges: Array<{ start: string; end: string }>;
  summaryLabel: string;
} {
  const { graph, groupName, semester } = params;
  const sem: 1 | 2 = semester === 2 ? 2 : 1;

  const periods = getPeriodsForGroup(graph, groupName);
  let theoryPeriods = (periods || []).filter((p) => p.kind === 'THEORY' && p.semester === sem);

  if (theoryPeriods.length === 0) {
    // Fallback to standard semester dates if group has no explicit THEORY entry for that semester
    theoryPeriods =
      sem === 1
        ? [{ start: '2026-09-01', end: '2026-12-27', kind: 'THEORY', semester: 1 }]
        : [{ start: '2027-01-18', end: '2027-06-13', kind: 'THEORY', semester: 2 }];
  }

  // Merge adjacent theory periods for clean display
  const sorted = [...theoryPeriods].sort((a, b) => a.start.localeCompare(b.start));
  const theoryRanges: Array<{ start: string; end: string }> = [];
  for (const tp of sorted) {
    const prev = theoryRanges[theoryRanges.length - 1];
    if (prev && shiftIsoDays(prev.end, 1) === tp.start) {
      prev.end = tp.end;
    } else {
      theoryRanges.push({ start: tp.start, end: tp.end });
    }
  }

  const dows = Array.from(
    new Set(params.scheduledDaysOfWeek.filter((d) => d >= 1 && d <= 6))
  ).sort((a, b) => a - b);
  // If stream has no schedule slot yet, default to Mon & Thu inside its theory window
  const effectiveDows = dows.length > 0 ? dows : [1, 4];
  const dowSet = new Set(effectiveDows);

  const slots: JournalLessonSlot[] = [];
  for (const range of theoryRanges) {
    let cur = range.start;
    while (cur <= range.end) {
      if (!KZ_HOLIDAYS.has(cur)) {
        const jsDow = parseIsoDateUTC(cur).getUTCDay(); // 0=Sun..6=Sat
        if (jsDow >= 1 && jsDow <= 6 && dowSet.has(jsDow)) {
          slots.push({
            slotIndex: slots.length + 1,
            date: cur,
            label: formatRuShortDate(cur),
            weekdayShort: WEEKDAY_SHORT[jsDow],
          });
        }
      }
      cur = shiftIsoDays(cur, 1);
      if (slots.length >= 48) break;
    }
    if (slots.length >= 48) break;
  }

  // Edge case: very short 1-week window where scheduled weekday fell on a holiday
  if (slots.length === 0 && theoryRanges.length > 0) {
    let cur = theoryRanges[0].start;
    while (cur <= theoryRanges[0].end && slots.length < 5) {
      const jsDow = parseIsoDateUTC(cur).getUTCDay();
      if (jsDow >= 1 && jsDow <= 5 && !KZ_HOLIDAYS.has(cur)) {
        slots.push({
          slotIndex: slots.length + 1,
          date: cur,
          label: formatRuShortDate(cur),
          weekdayShort: WEEKDAY_SHORT[jsDow],
        });
      }
      cur = shiftIsoDays(cur, 1);
    }
  }

  const summaryLabel = theoryRanges
    .map((r) => `${formatRuFullDate(r.start)} – ${formatRuFullDate(r.end)}`)
    .join(', ');

  return { slots, theoryRanges, summaryLabel };
}

export function parseGroupStudyGraphJson(raw: string | null | undefined): GroupStudyGraphMap | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GroupStudyGraphMap;
    if (!parsed || typeof parsed !== 'object' || !parsed.groups) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getGroupStudyGraph(prisma: PrismaClient): Promise<GroupStudyGraphMap | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: GROUP_STUDY_GRAPH_KEY },
  });
  return parseGroupStudyGraphJson(row?.value);
}
