/**
 * Central Russian/Kazakh human-readable labels, data sanitizers, and course computation
 * (TZ Sections 2.3 & 7: zero internal English codes, zero auto-codes, clean typos/names).
 */

export const STUDENT_STATUS_RU: Record<string, string> = {
  ACTIVE: 'Обучается',
  ACADEMIC_LEAVE: 'Академ. отпуск',
  EXPELLED: 'Отчислен',
  GRADUATED: 'Выпускник',
};

export const FUNDING_TYPE_RU: Record<string, string> = {
  STATE_GRANT: 'Грант',
  PAID: 'Платное',
};

export const FUNDING_SOURCE_RU: Record<string, string> = {
  MB: 'Грант (МБ)',
  RB: 'Грант (РБ)',
  PAID: 'Платное',
};

export const GRADE_TYPE_RU: Record<string, string> = {
  CURRENT: 'Текущая',
  PK1: 'РК1',
  PK2: 'РК2',
  EXAM: 'Экзамен',
  FINAL: 'Итоговая',
};

export const CONTROL_FORM_RU: Record<string, string> = {
  EXAM: 'Экзамен',
  DIFF_CREDIT: 'Диф. зачёт',
  PRACTICE: 'Практика',
};

export const STATEMENT_STATUS_RU: Record<string, string> = {
  DRAFT: 'Черновик',
  SUBMITTED: 'На проверке',
  APPROVED: 'Утверждена',
  RETURNED: 'На доработке',
};

export const CLASS_TYPE_RU: Record<string, string> = {
  LECTURE: 'Лекция',
  LAB: 'ЛПЗ',
  PRACTICE: 'Практика',
  SROP: 'СРОП',
};

export function labelStudentStatus(code: string | null | undefined): string {
  if (!code) return '—';
  return STUDENT_STATUS_RU[code] || code;
}

export function labelFundingType(code: string | null | undefined): string {
  if (!code) return '—';
  return FUNDING_TYPE_RU[code] || FUNDING_SOURCE_RU[code] || code;
}

export function labelGradeType(code: string | null | undefined): string {
  if (!code) return 'Оценка';
  return GRADE_TYPE_RU[code] || code;
}

export function labelControlForm(code: string | null | undefined): string {
  if (!code) return '—';
  return CONTROL_FORM_RU[code] || code;
}

export function labelStatementStatus(code: string | null | undefined): string {
  if (!code) return '—';
  return STATEMENT_STATUS_RU[code] || code;
}

export function cleanPersonName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .replace(/[\s.,;]+$/g, '')
    .trim();
}

export function formatOrderNumber(num: string): string {
  const cleaned = num.replace(/№+/g, '').replace(/\s+/g, ' ').trim();
  return cleaned ? `№ ${cleaned}` : '№ —';
}

export function cleanSubjectDisplayName(name: string): string {
  return name
    .replace(/\[[A-Z0-9_-]{4,}\]\s*/g, '')
    .replace(/Финпансы/gi, 'Финансы')
    .replace(/поанирование/gi, 'планирование')
    .replace(/програмирование/gi, 'программирование')
    .replace(/\s+не\s+дел\.?$/i, '')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizePaymentNote(note: string | null | undefined): string {
  if (!note) return '';
  const cleaned = note.replace(/\?{2,}/g, '').replace(/\s+/g, ' ').trim();
  if (/нет\s+оплаты\s+пока\s+уведомление/i.test(cleaned)) {
    return 'Направлено уведомление о задолженности';
  }
  return cleaned;
}

/**
 * TZ Section 2.3:
 * Course is computed from the group code: second number = admission year.
 * Example: "МПО 9-25-2" -> admission year 2025 -> in 2026-2027 academic year = 2nd course.
 */
export function computeCourseFromGroupCode(
  groupName: string,
  fallbackCourse = 1,
  academicYearStart = 2026
): number {
  // Match pattern like "9-25-2", "11-24-1", "9-23-3" -> capture second number (admission year 2-digit)
  const m = /\b(?:9|11)\s*[-–]\s*(\d{2})(?:\s*[-–]\s*\d+)?/i.exec(groupName);
  if (m) {
    const admissionYear = 2000 + Number(m[1]);
    const course = academicYearStart - admissionYear + 1;
    if (course >= 1 && course <= 5) return course;
  }
  // Fallback: match "-25-" or "-24-"
  const m2 = /[-–]\s*(2[1-9])\b/.exec(groupName);
  if (m2) {
    const admissionYear = 2000 + Number(m2[1]);
    const course = academicYearStart - admissionYear + 1;
    if (course >= 1 && course <= 5) return course;
  }
  return Math.max(1, Math.min(4, fallbackCourse || 1));
}

export interface CourseGroupedList<T> {
  course: number;
  label: string;
  items: T[];
}

export function groupItemsByCourse<T extends { name: string; course?: number }>(
  groups: T[],
  academicYearStart = 2026
): CourseGroupedList<T>[] {
  const byCourse = new Map<number, T[]>();
  for (const g of groups) {
    const c = computeCourseFromGroupCode(g.name, g.course ?? 1, academicYearStart);
    const arr = byCourse.get(c) ?? [];
    arr.push(g);
    byCourse.set(c, arr);
  }
  return Array.from(byCourse.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([course, items]) => ({
      course,
      label: `${course} курс`,
      items: items.sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    }));
}
