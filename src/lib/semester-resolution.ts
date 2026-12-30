/**
 * Б-64: Блок «Предмет на два полугодия» и единое правило определения полугодия ведомости.
 *
 * Правила:
 * 1. Полугодие утверждённой/сданной ведомости определяется по дате сдачи/утверждения и РУП,
 *    а не только по полю stream.semester: если ведомость сдана/утверждена в августе–декабре,
 *    она относится к 1 полугодию, даже если поток записан на semester = 2
 *    (например, ВЗ-2026-301 КМН 9-25-2, ВЭ-2026-216 и ВЭ-2026-217 КПО 9-23-1).
 * 2. Если предмет продолжается во 2 полугодии — в 1 полугодии он виден в сводной с пометкой «продолжается».
 * 3. Единая функция используется на экране сводной, в Excel, печати, транскрипте и стипендии.
 */

export interface StatementSemesterInput {
  status: string;
  approvedAt?: Date | string | null;
  submittedAt?: Date | string | null;
  examDate?: Date | string | null;
  createdAt?: Date | string | null;
}

function toValidDate(raw?: Date | string | null): Date | null {
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Определяет фактическое полугодие (1 или 2) для ведомости.
 * Для сданных/утверждённых ведомостей приоритет имеет фактическая дата сдачи/утверждения:
 * - Август–декабрь (месяцы 8..12) → 1 полугодие
 * - Январь–июль (месяцы 1..7) → 2 полугодие (если это не декабрьская сдача)
 * Для черновиков используется полугодие потока (streamSemester).
 */
export function resolveStatementEffectiveSemester(
  stmt: StatementSemesterInput,
  streamSemester: number
): 1 | 2 {
  const isPublished = stmt.status === 'APPROVED' || stmt.status === 'SUBMITTED';
  if (isPublished) {
    const refDate =
      toValidDate(stmt.approvedAt) ||
      toValidDate(stmt.submittedAt) ||
      toValidDate(stmt.examDate) ||
      toValidDate(stmt.createdAt);
    if (refDate) {
      const month = refDate.getMonth() + 1; // 1..12
      if (month >= 8 && month <= 12) return 1;
      if (month >= 1 && month <= 7) return 2;
    }
  }
  return streamSemester === 2 ? 2 : 1;
}

/** Проверяет, относится ли ведомость к выбранному полугодию (1 или 2) */
export function isStatementInTargetSemester(
  stmt: StatementSemesterInput,
  streamSemester: number,
  targetSemester: 1 | 2
): boolean {
  return resolveStatementEffectiveSemester(stmt, streamSemester) === targetSemester;
}

export type ExcludedStatementReason = 'черновик' | 'не сдана' | 'другое полугодие';

/**
 * Определяет причину, почему ведомость НЕ вошла в сводную выбранного полугодия.
 * Возвращает null, если ведомость ДОЛЖНА войти в сводную.
 */
export function classifyExcludedStatementReason(
  stmt: StatementSemesterInput,
  streamSemester: number,
  targetSemester: 1 | 2
): ExcludedStatementReason | null {
  if (stmt.status === 'DRAFT') {
    return 'черновик';
  }
  if (stmt.status !== 'APPROVED' && stmt.status !== 'SUBMITTED') {
    return 'не сдана';
  }
  const effective = resolveStatementEffectiveSemester(stmt, streamSemester);
  if (effective !== targetSemester) {
    return 'другое полугодие';
  }
  return null;
}

/** Нормализация названия предмета для сопоставления между 1 и 2 полугодием */
export function normalizeSubjectKeyForTwoSemesters(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zа-яқғұүөәіһң0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Находит предметы группы, которые идут и в 1, и во 2 полугодии одного учебного года.
 * Возвращает Set нормализованных ключей предметов (для пометки «продолжается» в 1 полугодии).
 */
export function detectTwoSemesterSubjects(
  streams: Array<{ semester: number; subjectName: string }>
): Set<string> {
  const semMap = new Map<string, Set<number>>();
  for (const s of streams) {
    const key = normalizeSubjectKeyForTwoSemesters(s.subjectName);
    if (!key) continue;
    if (!semMap.has(key)) semMap.set(key, new Set());
    semMap.get(key)!.add(s.semester);
  }
  const continuing = new Set<string>();
  for (const [key, sems] of semMap.entries()) {
    if (sems.has(1) && sems.has(2)) {
      continuing.add(key);
    }
  }
  return continuing;
}
