/**
 * Б-66: Блок «Этап группы на дату» — единый календарь по группам для расписания,
 * журнала, практики, экзаменов, вычитки, студента и родителя.
 *
 * Хранится в едином ключе `group_study_graph_json` (опубликованный) и
 * `group_study_graph_draft_json` (черновик диспетчера до публикации) в `system_settings`.
 */

import {
  formatRuShortDate,
  getMondayOfWeek,
  normalizeGraphGroupKey,
  parseIsoDateUTC,
  shiftIsoDays,
  type GroupStudyGraphMap,
  type GroupStudyPeriod,
  type StudyPeriodKind,
} from '@/lib/study-graph';

export const GROUP_CALENDAR_DRAFT_KEY = 'group_study_graph_draft_json';
export const GROUP_CALENDAR_HISTORY_KEY = 'group_study_graph_history_json';
export const GROUP_CALENDAR_HOLIDAYS_KEY = 'group_study_graph_holidays_json';

export type ExtendedStageKind = StudyPeriodKind | 'GRADUATION';

export interface CalendarStageItem extends Omit<GroupStudyPeriod, 'kind'> {
  kind: ExtendedStageKind;
  note?: string;
}

export interface GroupCalendarDraftPayload {
  academicYear: string;
  groups: Record<string, CalendarStageItem[]>;
  holidays: string[];
  updatedAt?: string;
  updatedByName?: string;
}

export interface CalendarHistorySnapshot {
  id: string;
  publishedAt: string;
  actorId: string;
  actorName: string;
  summary: string;
  graph: GroupStudyGraphMap;
  holidays: string[];
}

export const STAGE_META: Record<
  ExtendedStageKind,
  { code: string; label: string; short: string; colorBg: string; colorText: string; isTeaching: boolean }
> = {
  THEORY: { code: 'Т', label: 'Теория', short: 'Т', colorBg: '#DBEAFE', colorText: '#1E40AF', isTeaching: true },
  PO: { code: 'ПО', label: 'Производственное обучение', short: 'ПО', colorBg: '#E0E7FF', colorText: '#3730A3', isTeaching: true },
  UP: { code: 'УП', label: 'Учебная практика', short: 'УП', colorBg: '#DCFCE7', colorText: '#166534', isTeaching: false },
  PP: { code: 'ПП', label: 'Производственная практика', short: 'ПП', colorBg: '#D1FAE5', colorText: '#065F46', isTeaching: false },
  AA: { code: 'С', label: 'Сессия (АА)', short: 'С', colorBg: '#FEF3C7', colorText: '#92400E', isTeaching: false },
  IA: { code: 'ИА', label: 'Итоговая аттестация', short: 'ИА', colorBg: '#FFEDD5', colorText: '#9A3412', isTeaching: false },
  VACATION: { code: 'К', label: 'Каникулы', short: 'К', colorBg: '#F1F5F9', colorText: '#475569', isTeaching: false },
  GRADUATION: { code: 'В', label: 'Выпуск', short: 'В', colorBg: '#F3E8FF', colorText: '#6B21A8', isTeaching: false },
};

const EXCEL_LETTER_TO_STAGE: Record<string, ExtendedStageKind> = {
  Т: 'THEORY',
  T: 'THEORY',
  ПО: 'PO',
  УП: 'UP',
  ПП: 'PP',
  С: 'AA',
  АА: 'AA',
  AA: 'AA',
  ИА: 'IA',
  К: 'VACATION',
  K: 'VACATION',
  В: 'GRADUATION',
};

export function mapExcelLetterToStage(raw: string): ExtendedStageKind | null {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean || clean === '?' || clean === '-' || clean === '—') return null;
  return EXCEL_LETTER_TO_STAGE[clean] || null;
}

export interface GroupStageOnDateResult {
  date: string;
  isHoliday: boolean;
  currentStage: CalendarStageItem | null;
  currentLabel: string;
  isTeachingDay: boolean;
  nextStage: CalendarStageItem | null;
  nextLabel: string | null;
  nextStartDate: string | null;
  summaryText: string;
}

/**
 * Единая функция «Этап группы на дату» (Б-66):
 * возвращает текущий этап, является ли день учебным, и следующий этап с датой начала.
 */
export function getGroupStageOnDate(
  periods: CalendarStageItem[],
  dateIso: string,
  holidays: string[] = []
): GroupStageOnDateResult {
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  const isHoliday = holidays.includes(dateIso);
  const current = sorted.find((p) => dateIso >= p.start && dateIso <= p.end) || null;
  const next = sorted.find((p) => p.start > (current ? current.end : dateIso)) || null;

  const currentLabel = isHoliday
    ? 'Праздничный день'
    : current
      ? STAGE_META[current.kind]?.label || current.kind
      : 'Не указано';
  const isTeachingDay = !isHoliday && Boolean(current && STAGE_META[current.kind]?.isTeaching);
  const nextLabel = next ? STAGE_META[next.kind]?.label || next.kind : null;
  const nextStartDate = next ? next.start : null;

  let summaryText = `Сейчас: ${currentLabel}.`;
  if (next && nextLabel) {
    summaryText += ` С ${formatRuShortDate(next.start)} — ${nextLabel.toLowerCase()}.`;
  }

  return {
    date: dateIso,
    isHoliday,
    currentStage: current,
    currentLabel,
    isTeachingDay,
    nextStage: next,
    nextLabel,
    nextStartDate,
    summaryText,
  };
}

/**
 * Точное число недель теории (включая половины недель!) у группы в заданном полугодии.
 */
export function countTheoryWeeksInSemester(
  periods: CalendarStageItem[],
  semester: 1 | 2
): number {
  let days = 0;
  for (const p of periods) {
    if (p.semester !== semester) continue;
    if (p.kind !== 'THEORY') continue;
    const s = parseIsoDateUTC(p.start).getTime();
    const e = parseIsoDateUTC(p.end).getTime();
    if (e >= s) {
      days += Math.floor((e - s) / 86400000) + 1;
    }
  }
  return Math.round((days / 7) * 10) / 10;
}

export interface CalendarValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  practiceHoursByCalendar: number;
}

/**
 * Проверка календаря группы до сохранения:
 * - этапы одной группы не пересекаются (ошибка);
 * - нет дней без этапа между первым и последним этапом (предупреждение);
 * - часы практики (1 неделя = 36 часов) сходятся с РУП (предупреждение, сохранить можно).
 */
export function validateGroupPeriods(
  periods: CalendarStageItem[],
  rupPracticeHours?: number
): CalendarValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur.end < cur.start) {
      errors.push(`Этап ${STAGE_META[cur.kind]?.label || cur.kind}: дата окончания (${cur.end}) раньше начала (${cur.start}).`);
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (cur.start <= prev.end) {
        errors.push(
          `Пересечение этапов: ${STAGE_META[prev.kind]?.short} (${prev.start}..${prev.end}) и ${STAGE_META[cur.kind]?.short} (${cur.start}..${cur.end}).`
        );
      } else {
        const expectedNext = shiftIsoDays(prev.end, 1);
        if (cur.start > expectedNext) {
          warnings.push(`Есть дни без этапа между ${prev.end} и ${cur.start}.`);
        }
      }
    }
  }

  let practiceDays = 0;
  for (const p of sorted) {
    if (p.kind === 'UP' || p.kind === 'PP') {
      const s = parseIsoDateUTC(p.start).getTime();
      const e = parseIsoDateUTC(p.end).getTime();
      if (e >= s) practiceDays += Math.floor((e - s) / 86400000) + 1;
    }
  }
  const practiceHoursByCalendar = Math.round((practiceDays / 7) * 36);
  if (
    typeof rupPracticeHours === 'number' &&
    rupPracticeHours > 0 &&
    Math.abs(practiceHoursByCalendar - rupPracticeHours) > 18
  ) {
    warnings.push(
      `Часы практики по календарю (${practiceHoursByCalendar} ч, 1 нед. = 36 ч) расходятся с РУП (${rupPracticeHours} ч).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    practiceHoursByCalendar,
  };
}

export interface CalendarPublishImpact {
  affectedGroups: string[];
  shiftedPairsCount: number;
  gradedDatesBecomingNonTeaching: Array<{ groupName: string; date: string; gradesCount: number }>;
  summaryLines: string[];
}

/**
 * Предпросмотр последствий «Что изменится» перед публикацией черновика календаря.
 */
export function computeCalendarPublishImpact(params: {
  prevGraph: Record<string, CalendarStageItem[]>;
  nextGraph: Record<string, CalendarStageItem[]>;
  weeklyPairsByGroup: Record<string, number>;
  gradedDatesByGroup: Record<string, Array<{ date: string; gradesCount: number }>>;
  holidays: string[];
}): CalendarPublishImpact {
  const { prevGraph, nextGraph, weeklyPairsByGroup, gradedDatesByGroup, holidays } = params;
  const affectedGroups: string[] = [];
  let shiftedPairsCount = 0;
  const gradedDatesBecomingNonTeaching: Array<{ groupName: string; date: string; gradesCount: number }> = [];

  const allKeys = new Set([...Object.keys(prevGraph), ...Object.keys(nextGraph)]);
  for (const key of allKeys) {
    const prev = prevGraph[key] || [];
    const next = nextGraph[key] || [];
    if (JSON.stringify(prev) === JSON.stringify(next)) continue;
    affectedGroups.push(key);

    const prevSem1Weeks = countTheoryWeeksInSemester(prev, 1);
    const nextSem1Weeks = countTheoryWeeksInSemester(next, 1);
    const prevSem2Weeks = countTheoryWeeksInSemester(prev, 2);
    const nextSem2Weeks = countTheoryWeeksInSemester(next, 2);
    const diffWeeks = Math.abs(nextSem1Weeks - prevSem1Weeks) + Math.abs(nextSem2Weeks - prevSem2Weeks);
    shiftedPairsCount += Math.round(diffWeeks * (weeklyPairsByGroup[key] || 0));

    for (const gd of gradedDatesByGroup[key] || []) {
      const wasTeaching = getGroupStageOnDate(prev, gd.date, holidays).isTeachingDay;
      const nowTeaching = getGroupStageOnDate(next, gd.date, holidays).isTeachingDay;
      if (wasTeaching && !nowTeaching) {
        gradedDatesBecomingNonTeaching.push({
          groupName: key,
          date: gd.date,
          gradesCount: gd.gradesCount,
        });
      }
    }
  }

  const summaryLines: string[] = [];
  summaryLines.push(`Затронуто групп: ${affectedGroups.length}`);
  summaryLines.push(`Изменится / сдвинется пар: ~${shiftedPairsCount}`);
  if (gradedDatesBecomingNonTeaching.length > 0) {
    summaryLines.push(
      `Внимание: ${gradedDatesBecomingNonTeaching.length} дат с оценками перестают быть учебными (столбцы и оценки в журнале сохранятся).`
    );
  } else {
    summaryLines.push('Конфликтов с уже выставленными оценками в журнале нет.');
  }

  return {
    affectedGroups,
    shiftedPairsCount,
    gradedDatesBecomingNonTeaching,
    summaryLines,
  };
}

/** Генерирует список понедельников учебного года (с 01.09.2026 по 30.06.2027) для таблицы календаря */
export function buildAcademicYearWeeks(startIso = '2026-08-31', weeksCount = 44): Array<{
  weekIndex: number;
  mondayIso: string;
  sundayIso: string;
  label: string;
  monthLabel: string;
}> {
  const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const startMon = getMondayOfWeek(startIso);
  const out = [];
  for (let i = 0; i < weeksCount; i++) {
    const mon = shiftIsoDays(startMon, i * 7);
    const sun = shiftIsoDays(mon, 6);
    const mIdx = parseIsoDateUTC(mon).getUTCMonth();
    out.push({
      weekIndex: i + 1,
      mondayIso: mon,
      sundayIso: sun,
      label: formatRuShortDate(mon),
      monthLabel: MONTHS[mIdx] || '',
    });
  }
  return out;
}

/** Поиск периодов группы по нормализованному ключу */
export function findPeriodsForGroup(
  groupsMap: Record<string, CalendarStageItem[]>,
  groupName: string
): CalendarStageItem[] {
  if (groupsMap[groupName]) return groupsMap[groupName];
  const norm = normalizeGraphGroupKey(groupName);
  for (const [k, v] of Object.entries(groupsMap)) {
    if (normalizeGraphGroupKey(k) === norm) return v;
  }
  return [];
}
