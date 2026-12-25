/**
 * Shared pure types, formulas, and validators for Admin Subject Catalog & Subject Card
 * (prompt-subject-card.md).
 */

export type SubjectControlKind = 'CREDIT' | 'EXAM' | 'NONE';

export interface SubjectRupCardConfig {
  planId: string;
  moduleId: string;
  /** Selected semesters in RUP (1..8) */
  semesters: number[];
  /** Selected canonical RO codes, e.g. ["РО 1.4", "РО 1.5", "РО 1.6"] */
  selectedRoCodes: string[];
  /** Academic hours per RO code per RUP semester: hoursByRoSem["РО 1.4"][3] = 12 */
  hoursByRoSem: Record<string, Record<number, number>>;
  /** Control form per RUP semester */
  controlBySem: Record<number, SubjectControlKind>;
  /** True when explicitly edited away from default RUP values */
  isManualOverride: boolean;
  /** Snapshot of default RUP total hours for yellow banner ("По РУП 72 ч, сейчас 96 ч") */
  rupDefaultHours?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface StoredSubjectCatalogRecord {
  subjectId: string;
  nameRu: string;
  nameKk: string;
  archived?: boolean;
  /** Per-RUP configurations keyed by planId */
  byPlan: Record<string, SubjectRupCardConfig>;
  updatedAt: string;
  updatedBy?: string;
}

/**
 * Official ETEC formula (prompt-subject-card.md, Section 4.6):
 * RUP semester (1..8) -> portal course & academic term (1 or 2).
 * course = floor((rupSem + 1) / 2), odd = 1st semester, even = 2nd semester.
 */
export function rupSemesterToCourseAndTerm(rupSemester: number): {
  course: number;
  term: 1 | 2;
} {
  const s = Math.max(1, Math.min(8, Math.trunc(rupSemester)));
  return {
    course: Math.floor((s + 1) / 2),
    term: s % 2 === 1 ? 1 : 2,
  };
}

export function courseAndTermToRupSemester(course: number, term: number): number {
  const c = Math.max(1, Math.min(4, Math.trunc(course || 1)));
  const t = term === 2 ? 2 : 1;
  return (c - 1) * 2 + t;
}

/**
 * Computes totals across selected ROs and selected semesters.
 */
export function computeSubjectCardTotals(cfg: {
  semesters: number[];
  selectedRoCodes: string[];
  hoursByRoSem: Record<string, Record<number, number>>;
}): {
  byRo: Record<string, number>;
  bySem: Record<number, number>;
  grandTotal: number;
} {
  const byRo: Record<string, number> = {};
  const bySem: Record<number, number> = {};
  let grandTotal = 0;

  for (const sem of cfg.semesters) {
    bySem[sem] = 0;
  }

  for (const ro of cfg.selectedRoCodes) {
    let roSum = 0;
    const semMap = cfg.hoursByRoSem[ro] || {};
    for (const sem of cfg.semesters) {
      const h = Number(semMap[sem] ?? 0);
      const safe = Number.isFinite(h) && h > 0 ? Math.trunc(h) : 0;
      roSum += safe;
      bySem[sem] = (bySem[sem] || 0) + safe;
      grandTotal += safe;
    }
    byRo[ro] = roSum;
  }

  return { byRo, bySem, grandTotal };
}

/**
 * Formats how teachers and students see the subject in Russian vs Kazakh groups
 * for a given semester (prompt-subject-card.md Section 2).
 *
 * Russian group: "ПМ 1. РО 1.4, 1.5, 1.6. Техническое обслуживание..." (or "ООМ 2. РО ...")
 * Kazakh group:  "КМ 1. ОН 1.4, 1.5, 1.6. Есептеу жүйелеріне..." (or "ЖММ 2. ОН ...")
 */
export function formatSubjectDisplayByLang(params: {
  moduleKind: 'BASIC' | 'PRO' | null;
  moduleNum: number | null;
  roCodes: string[];
  nameRu: string;
  nameKk: string;
  lang: 'ru' | 'kk';
}): string {
  const { moduleKind, moduleNum, roCodes, nameRu, nameKk, lang } = params;
  const isKk = lang === 'kk';
  const title = (isKk ? nameKk || nameRu : nameRu || nameKk).trim();

  const modPrefix =
    moduleKind && moduleNum !== null
      ? moduleKind === 'BASIC'
        ? isKk
          ? `ЖММ ${moduleNum}`
          : `ООМ ${moduleNum}`
        : isKk
        ? `КМ ${moduleNum}`
        : `ПМ ${moduleNum}`
      : '';

  const nums = roCodes
    .map((c) => c.replace(/^(?:РО|ОН)\s*/i, '').trim())
    .filter(Boolean);

  const roPrefix =
    nums.length > 0 ? `${isKk ? 'ОН' : 'РО'} ${nums.join(', ')}` : '';

  const parts = [modPrefix, roPrefix, title].filter(Boolean);
  return parts.join('. ');
}

export interface SubjectCardValidationInput {
  nameRu: string;
  moduleId: string;
  selectedRoCodes: string[];
  semesters: number[];
  hoursByRoSem: Record<string, Record<number, number>>;
  requireModuleAndRo?: boolean;
}

/**
 * Exact validation messages from prompt-subject-card.md Section 4.
 */
export function validateSubjectCard(
  input: SubjectCardValidationInput
): { ok: true } | { ok: false; error: string } {
  if (!input.nameRu || !input.nameRu.trim()) {
    return { ok: false, error: 'Введите название на русском.' };
  }
  const requireMod = input.requireModuleAndRo !== false;
  if (requireMod && !input.moduleId.trim()) {
    return { ok: false, error: 'Выберите модуль.' };
  }
  if (requireMod && input.selectedRoCodes.length === 0) {
    return { ok: false, error: 'Отметьте хотя бы один РО.' };
  }
  if (input.semesters.length === 0) {
    return { ok: false, error: 'Выберите хотя бы один семестр.' };
  }

  for (const ro of input.selectedRoCodes) {
    const semMap = input.hoursByRoSem[ro] || {};
    for (const sem of input.semesters) {
      const raw = semMap[sem];
      if (raw !== undefined && raw !== null) {
        if (!Number.isInteger(raw) || raw < 0 || raw > 999) {
          return {
            ok: false,
            error: `Часы должны быть целым числом от 0 до 999 (${ro}, ${sem} сем.).`,
          };
        }
      }
    }
  }

  const totals = computeSubjectCardTotals(input);
  for (const sem of input.semesters) {
    if ((totals.bySem[sem] || 0) <= 0) {
      return {
        ok: false,
        error: `Укажите часы за ${sem} семестр или уберите его.`,
      };
    }
  }

  return { ok: true };
}

/**
 * Official ETEC per-semester PE (Физическая культура / Дене шынықтыру) study hours
 * directly from 24-25 and 25-26 RUP sheets (C21..C25), preventing full-year 120h/180h totals
 * from leaking into a single semester!
 */
export function getOfficialPeSemesterHours(params: {
  baseGrade: 9 | 11 | null;
  course: number;
  term: number;
}): number {
  const rupSem = courseAndTermToRupSemester(params.course, params.term);
  if (params.baseGrade === 11) {
    // 11th grade RUP: 48h in sem 1, 48h in sem 2, 48h in sem 3/4
    return 48;
  }
  // 9th grade RUP: sem 1 = 54h, sem 2 = 66h, sem 3 (2nd year fall!) = 48h, sem 4 = 60h, sem 5 = 72h
  if (rupSem === 1) return 54;
  if (rupSem === 2) return 66;
  if (rupSem === 3) return 48;
  if (rupSem === 4) return 60;
  if (rupSem === 5) return 72;
  return 48;
}
