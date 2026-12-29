/**
 * Block Б-52: «Тарифы стипендии»
 * Versioned scholarship tariff rates (4S / 3W), markups (0%, +15%, +30%, +75%),
 * effective dates (so rate changes never retroactively alter past approved months),
 * qualification-based tariff resolution (3W* vs 4S*), and payment-period to session mapping.
 */

export const STIPEND_TARIFFS_SETTING_KEY = 'stipend_tariffs_history_json';
export const STIPEND_PERIOD_SESSIONS_SETTING_KEY = 'stipend_period_sessions_json';
export const GROUP_QUALIFICATIONS_SETTING_KEY = 'group_qualifications_json';

export type StipendTariffCode = '4S' | '3W';
export type StipendKindRu = 'Обычная' | 'Повышенная' | 'Сирота' | 'Инвалид';

export interface StipendTariffVersion {
  id: string;
  /** ISO date YYYY-MM-DD from which this tariff version applies */
  effectiveFrom: string;
  /** Base monthly amount for 4S (специалисты среднего звена), ₸ */
  base4S: number;
  /** Base monthly amount for 3W (рабочие квалификации), ₸ */
  base3W: number;
  /** Markup percentages */
  markupStandardPct: number; // 0
  markupEnhancedPct: number; // 15
  markupOrphanPct: number; // 30
  markupDisabilityPct: number; // 75 (only vision or hearing)
  /** Legal basis */
  source: string;
  /** Confirmed by college accounting? Until true, UI shows "Предварительно" */
  confirmedByAccounting: boolean;
  confirmedAt?: string | null;
  confirmedByName?: string | null;
  /** Switch tariff resolution from legacy specialty code to group qualification code (3W/4S) */
  useQualificationTariff: boolean;
}

export interface StipendPeriodSessionRule {
  id: string;
  /** e.g. "2026-07" .. "2026-12" */
  fromMonth: string;
  toMonth: string;
  /** Human-readable label shown in UI */
  titleRu: string;
  /** Source session description */
  sessionSourceRu: string;
  /** Whether portal has grades for this session (false for summer 2026 -> Excel import) */
  hasPortalGrades: boolean;
  academicYear: string;
  semester: number;
}

export interface GroupQualificationMeta {
  groupName: string;
  specialtyCode: string;
  specialtyName: string;
  qualificationCode: string;
  qualificationName: string;
  baseEducation: '9' | '11';
  languageRu: string;
  tariff: StipendTariffCode;
}

export const DEFAULT_TARIFF_VERSIONS: StipendTariffVersion[] = [
  {
    id: 'pp-rk-116-2026-09',
    effectiveFrom: '2026-09-01',
    base4S: 41896,
    base3W: 43574,
    markupStandardPct: 0,
    markupEnhancedPct: 15,
    markupOrphanPct: 30,
    markupDisabilityPct: 75,
    source: 'ПП РК от 07.02.2008 № 116 (действующая редакция)',
    confirmedByAccounting: false,
    confirmedAt: null,
    confirmedByName: null,
    useQualificationTariff: false,
  },
];

export const DEFAULT_PERIOD_SESSION_RULES: StipendPeriodSessionRule[] = [
  {
    id: '2026-h2-summer',
    fromMonth: '2026-07',
    toMonth: '2026-12',
    titleRu: 'Июль – декабрь 2026, по итогам летней сессии 2026',
    sessionSourceRu: 'Летняя сессия 2026 (загружено из Excel)',
    hasPortalGrades: false,
    academicYear: '2026-2027',
    semester: 0,
  },
  {
    id: '2027-h1-sem1',
    fromMonth: '2027-01',
    toMonth: '2027-06',
    titleRu: 'Январь – июнь 2027, по итогам 1 полугодия',
    sessionSourceRu: '1 полугодие 2026–2027',
    hasPortalGrades: true,
    academicYear: '2026-2027',
    semester: 1,
  },
];

/**
 * Canonical ETEC group qualification catalog (matches Excel template & college standards).
 * Note: Software Engineering specialty code is standardized as 06130100.
 */
export function inferGroupQualificationMeta(params: {
  groupName: string;
  specialtyCode?: string | null;
  specialtyName?: string | null;
  language?: string | null;
  qualificationCode?: string | null;
  qualificationName?: string | null;
}): GroupQualificationMeta {
  const g = (params.groupName || '').trim();
  const upper = g.toUpperCase();
  const baseEducation: '9' | '11' = /\b11-/.test(g) ? '11' : '9';
  const langLower = String(params.language || '').toLowerCase();
  const languageRu = langLower === 'kk' || langLower.includes('каз') ? 'казахский язык' : 'русский язык';

  let specialtyCode = (params.specialtyCode || '').trim();
  let specialtyName = (params.specialtyName || '').trim();
  let qualificationCode = (params.qualificationCode || '').trim();
  let qualificationName = (params.qualificationName || '').trim();

  if (upper.startsWith('МВТИИС') || upper.startsWith('КВТИИС')) {
    specialtyCode = '06120100';
    specialtyName = 'Вычислительная техника и информационные сети';
    qualificationCode = qualificationCode || '3W06120101';
    qualificationName = qualificationName || 'Оператор компьютерного аппаратного обеспечения';
  } else if (upper.startsWith('МОПУАТО') || upper.startsWith('КОПУАТО')) {
    specialtyCode = '10410300';
    specialtyName = 'Организация перевозок и управление движением на автомобильном транспорте';
    qualificationCode = qualificationCode || '3W10410301';
    qualificationName = qualificationName || 'Оператор по обработке документов';
  } else if (upper.startsWith('МОПУАТ') || upper.startsWith('КОПУАТ')) {
    specialtyCode = '10410300';
    specialtyName = 'Организация перевозок и управление движением на автомобильном транспорте';
    qualificationCode = qualificationCode || '4S10410302';
    qualificationName = qualificationName || 'Техник';
  } else if (upper.startsWith('МТОРАЭ') || upper.startsWith('КТОРАЭ')) {
    specialtyCode = '07161300';
    specialtyName = 'Техническое обслуживание, ремонт и эксплуатация автомобильного транспорта';
    qualificationCode = qualificationCode || '3W07161302';
    qualificationName = qualificationName || 'Электрик по ремонту автомобильного электрооборудования';
  } else if (upper.startsWith('МТОРАС') || upper.startsWith('КТОРАС')) {
    specialtyCode = '07161300';
    specialtyName = 'Техническое обслуживание, ремонт и эксплуатация автомобильного транспорта';
    qualificationCode = qualificationCode || '3W07161301';
    qualificationName = qualificationName || 'Слесарь по ремонту автомобилей';
  } else if (upper.startsWith('МТОРАМ') || upper.startsWith('КТОРАМ')) {
    specialtyCode = '07161300';
    specialtyName = 'Техническое обслуживание, ремонт и эксплуатация автомобильного транспорта';
    qualificationCode = qualificationCode || '3W07161303';
    qualificationName = qualificationName || 'Мастер по ремонту автомобильного транспорта';
  } else if (upper.startsWith('МТОРЭ') || upper.startsWith('КТОРЭ')) {
    specialtyCode = '07130700';
    specialtyName = 'Техническое обслуживание, ремонт и эксплуатация электромеханического оборудования';
    qualificationCode = qualificationCode || '4S07130704';
    qualificationName = qualificationName || 'Техник-электромеханик';
  } else if (upper.startsWith('МПО') || upper.startsWith('КПО')) {
    specialtyCode = '06130100';
    specialtyName = 'Программное обеспечение (по видам)';
    qualificationCode = qualificationCode || '4S06130103';
    qualificationName = qualificationName || 'Разработчик программного обеспечения';
  }

  // Standardize Software Engineering code per prompt section 3
  if (specialtyCode === '06130103' || specialtyName.toLowerCase().includes('программное обеспечение')) {
    specialtyCode = '06130100';
  }

  const tariff: StipendTariffCode = qualificationCode.toUpperCase().startsWith('3W') ? '3W' : '4S';

  return {
    groupName: g,
    specialtyCode,
    specialtyName,
    qualificationCode,
    qualificationName,
    baseEducation,
    languageRu,
    tariff,
  };
}

export function formatGroupDescriptionLine(meta: GroupQualificationMeta): string {
  const baseLabel = meta.baseEducation === '11' ? 'на базе 11-го класса' : 'на базе 9-го класса';
  return `${meta.specialtyCode} «${meta.specialtyName}»\n${meta.qualificationCode} «${meta.qualificationName}», ${baseLabel}, ${meta.languageRu}`;
}

export function parseTariffVersions(raw: string | null | undefined): StipendTariffVersion[] {
  if (!raw) return DEFAULT_TARIFF_VERSIONS;
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length > 0) return arr as StipendTariffVersion[];
  } catch {
    // fallback
  }
  return DEFAULT_TARIFF_VERSIONS;
}

export function parsePeriodSessionRules(raw: string | null | undefined): StipendPeriodSessionRule[] {
  if (!raw) return DEFAULT_PERIOD_SESSION_RULES;
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length > 0) return arr as StipendPeriodSessionRule[];
  } catch {
    // fallback
  }
  return DEFAULT_PERIOD_SESSION_RULES;
}

/**
 * Resolves the tariff version effective on a given YYYY-MM-DD (or YYYY-MM) date.
 */
export function getTariffForDate(
  versions: StipendTariffVersion[],
  dateOrMonth: string
): StipendTariffVersion {
  const target = dateOrMonth.length === 7 ? `${dateOrMonth}-01` : dateOrMonth;
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  let chosen = sorted[0] || DEFAULT_TARIFF_VERSIONS[0];
  for (const v of sorted) {
    if (v.effectiveFrom <= target) chosen = v;
  }
  return chosen;
}

/**
 * Exact rounded stipend amount for a tariff & kind per ПП РК № 116:
 * round(base * (1 + markup/100)) to nearest integer tenge per student.
 */
export function computeStipendAmount(
  tariff: StipendTariffCode,
  kind: StipendKindRu,
  rates: Pick<
    StipendTariffVersion,
    'base4S' | 'base3W' | 'markupStandardPct' | 'markupEnhancedPct' | 'markupOrphanPct' | 'markupDisabilityPct'
  >
): { amount: number; markupPct: number } {
  const base = tariff === '3W' ? rates.base3W : rates.base4S;
  let markupPct = rates.markupStandardPct;
  if (kind === 'Повышенная') markupPct = rates.markupEnhancedPct;
  else if (kind === 'Сирота') markupPct = rates.markupOrphanPct;
  else if (kind === 'Инвалид') markupPct = rates.markupDisabilityPct;

  return {
    amount: Math.round(base * (1 + markupPct / 100)),
    markupPct,
  };
}

/**
 * Resolves group tariff either by qualification code (3W/4S, new accurate mode)
 * or legacy specialty code (07161300/07130700) until accounting confirms the switch.
 */
export function resolveGroupTariff(params: {
  groupName: string;
  specialtyCode?: string | null;
  qualificationCode?: string | null;
  useQualificationTariff: boolean;
  legacyWorkerSpecialtyCodes?: string[];
}): StipendTariffCode {
  if (params.useQualificationTariff) {
    const qCode = (params.qualificationCode || '').trim().toUpperCase();
    if (qCode.startsWith('3W')) return '3W';
    if (qCode.startsWith('4S')) return '4S';
    return inferGroupQualificationMeta({
      groupName: params.groupName,
      specialtyCode: params.specialtyCode,
    }).tariff;
  }
  const cleanSpec = (params.specialtyCode || '').trim();
  const workerCodes = params.legacyWorkerSpecialtyCodes || ['07161300', '07130700'];
  return workerCodes.some((c) => cleanSpec.startsWith(c)) ? '3W' : '4S';
}
