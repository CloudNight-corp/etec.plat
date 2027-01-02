/**
 * Б-68: Блок «Переключатель семестра» — единый расчёт номера семестра (1–8) по курсу.
 *
 * Формула: Номер семестра = (курс − 1) × 2 + полугодие.
 * В базе данных поле `semester` остаётся 1 или 2, данные не переписываются.
 * Для прошлых учебных лет курс пересчитывается по году поступления, а не по нынешнему курсу.
 */

export function computeSemesterNumber(course: number, half: 1 | 2): number {
  const safeCourse = Math.max(1, Math.min(6, Math.round(course || 1)));
  const safeHalf: 1 | 2 = half === 2 ? 2 : 1;
  return (safeCourse - 1) * 2 + safeHalf;
}

/** Вычисляет курс группы в указанном учебном году (например, "2025-2026") по году поступления */
export function computeCourseForAcademicYear(
  admissionYear: number,
  academicYear: string,
  fallbackCourse = 1
): number {
  const m = String(academicYear || '').match(/^(\d{4})/);
  if (!m || !admissionYear) return Math.max(1, fallbackCourse);
  const startYear = Number(m[1]);
  const course = startYear - admissionYear + 1;
  return Math.max(1, Math.min(6, course));
}

/** «4 семестр (2 полугодие 2026–2027)» */
export function formatSemesterFullLabel(
  course: number,
  half: 1 | 2,
  academicYear = '2026-2027'
): string {
  const semNum = computeSemesterNumber(course, half);
  const yearLabel = academicYear.replace('-', '–');
  return `${semNum} семестр (${half} полугодие ${yearLabel})`;
}

/** «2 курс, 3–4 семестр» */
export function formatCourseSemestersRange(course: number): string {
  const s1 = computeSemesterNumber(course, 1);
  const s2 = computeSemesterNumber(course, 2);
  return `${course} курс, ${s1}–${s2} семестр`;
}

/** 9 выпущенных групп без часов и пар (переносятся во вкладку «Выпущенные» без удаления из БД) */
export const GRADUATED_GROUP_NAMES = new Set<string>([
  'КПО 9-22-2',
  'МОПУАТ 9-22-1',
  'МПО 9-22-1',
  'МТОРА 9-22-1',
  'МТОРА 9-22-2',
  'МТОРЭ 9-22-1',
  'КМН 9-23-2',
  'МПО 11-23-1',
  'МПО 11-23-2',
]);

export function isGraduatedGroupName(groupName: string): boolean {
  const norm = String(groupName || '').trim().replace(/\s+/g, ' ');
  return GRADUATED_GROUP_NAMES.has(norm);
}
