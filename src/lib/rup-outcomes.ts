/**
 * Pure (client- & server-safe) types and matching logic for Official ETEC RUP
 * Modules (ЖММ/ООМ/БМ/КМ/ПМ) and Learning Outcomes (ОН/РО) across cohorts
 * 2024-2025 (поступившие в 2024) and 2025-2026 (поступившие в 2025).
 */

export type RupCohort = '2023-2024' | '2024-2025' | '2025-2026';

export interface RupOutcome {
  /** Canonical Russian code, e.g. "РО 7.1" */
  code: string;
  /** Canonical Kazakh code, e.g. "ОН 7.1" */
  codeKk: string;
  /** Outcome description in Russian */
  titleRu: string;
  /** Outcome description in Kazakh */
  titleKk: string;
  /** Child disciplines listed under this outcome in the official RUP */
  disciplines: string[];
}

export interface RupModule {
  /** Unique module id inside plan, e.g. "KM-7" or "OOM-2" */
  id: string;
  /** Primary display code, e.g. "КМ 7" or "ООМ 2" or "БМ 2" */
  code: string;
  /** Bilingual alt code, e.g. "ПМ 7" or "ЖММ 2" */
  altCode: string;
  /** BASIC = ООМ/ЖММ/БМ, PRO = КМ/ПМ */
  kind: 'BASIC' | 'PRO';
  /** Module numeric index */
  num: number;
  titleRu: string;
  titleKk: string;
  outcomes: RupOutcome[];
  disciplines: string[];
}

export interface RupPlan {
  /** Stable plan identifier, e.g. "2025-2026:dual:06130100:11:mpo-11kl" */
  id: string;
  cohort: RupCohort;
  isDual: boolean;
  sheetName: string;
  label: string;
  specialtyCode: string;
  specialtyNameRu: string;
  baseGrade: 9 | 11 | null;
  durationYears: number | null;
  /** Group prefix tags matched to this plan, e.g. ["МПО", "КПО"] */
  groupPrefixes: string[];
  modules: RupModule[];
}

export interface RupOutcomesCatalog {
  version: number;
  updatedAt: string;
  plans: RupPlan[];
}

export interface StreamRoBinding {
  planId: string;
  moduleId: string;
  /** Optional explicit ordered subset (up to 5) of outcome codes mapped to columns ro1..ro5 */
  selectedOutcomeCodes?: string[];
  updatedBy?: string;
  updatedAt?: string;
}

export type RoMatchSource =
  | 'MANUAL'
  | 'AUTO_OUTCOME'
  | 'AUTO_MODULE_CODE'
  | 'AUTO_DISCIPLINE'
  | 'AUTO_TITLE'
  | 'AMBIGUOUS'
  | 'PLAN_ONLY'
  | 'NONE';

/**
 * Cleans broken mid-word line-wrap hyphens copied from RUP Excel/Word tables
 * (e.g. "информационно-коммуникацион-ных" -> "информационно-коммуникационных").
 */
export function cleanRupDisplayText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\u00ad/g, '')
    .replace(/коммуникацион-\s*ных/gi, 'коммуникационных')
    .replace(/коммуни-\s*кац/gi, 'коммуникац')
    .replace(/жизнедея-\s*тельн/gi, 'жизнедеятельн')
    .replace(/эксплуа-\s*тац/gi, 'эксплуатац')
    .replace(/әлеумет-\s*тану/gi, 'әлеуметтану')
    .replace(/информаци-\s*онн/gi, 'информационн')
    .replace(/технологи-\s*ческ/gi, 'технологическ')
    .replace(/профессиональ-\s*н/gi, 'профессиональн')
    .replace(/автоматизиро-\s*ван/gi, 'автоматизирован')
    .replace(/([а-яёәіңғүұқөһ]{4,})-\s+([а-яёәіңғүұқөһ]{2,})/gi, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeOutcome(o: RupOutcome): RupOutcome {
  return {
    ...o,
    titleRu: cleanRupDisplayText(o.titleRu),
    titleKk: cleanRupDisplayText(o.titleKk),
    disciplines: o.disciplines.map((d) => cleanRupDisplayText(d)),
  };
}

function sanitizeModule(m: RupModule): RupModule {
  return {
    ...m,
    titleRu: cleanRupDisplayText(m.titleRu),
    titleKk: cleanRupDisplayText(m.titleKk),
    outcomes: m.outcomes.map(sanitizeOutcome),
    disciplines: m.disciplines.map((d) => cleanRupDisplayText(d)),
  };
}

export interface RupPlanSummary {
  id: string;
  cohort: RupCohort;
  isDual: boolean;
  label: string;
  specialtyCode: string;
  baseGrade: 9 | 11 | null;
  modulesCount: number;
  outcomesCount: number;
}

export interface ResolvedStatementOutcomes {
  plan: {
    id: string;
    cohort: RupCohort;
    isDual: boolean;
    label: string;
    specialtyCode: string;
    baseGrade: 9 | 11 | null;
  } | null;
  module: RupModule | null;
  /** Ordered outcomes mapped directly to ro1..ro5 (up to 5 columns) */
  activeOutcomes: RupOutcome[];
  /** All outcomes defined for the matched module (may be > 5, e.g. 6) */
  allModuleOutcomes: RupOutcome[];
  /** All modules in the resolved plan (for switching in UI) */
  availableModules: Array<{
    id: string;
    code: string;
    altCode: string;
    kind: 'BASIC' | 'PRO';
    titleRu: string;
    outcomesCount: number;
  }>;
  /** All plans in the catalog (for manual plan switching in UI) */
  availablePlans: RupPlanSummary[];
  matchSource: RoMatchSource;
  /** True when user explicitly bound this module/outcomes */
  isManualBinding: boolean;
  /** Non-empty when multiple modules (e.g. ООМ 2 and ПМ 2) match the same РО X.Y without clear disambiguation */
  ambiguousModules?: Array<{ id: string; code: string; titleRu: string }>;
}

export function normalizeCyrillicCodes(input: string): string {
  return input
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/K/g, 'К')
    .replace(/M/g, 'М')
    .replace(/P/g, 'Р')
    .replace(/O/g, 'О')
    .replace(/H/g, 'Н')
    .replace(/B/g, 'В')
    .replace(/C/g, 'С')
    .replace(/T/g, 'Т')
    .replace(/A/g, 'А')
    .replace(/E/g, 'Е');
}

function normalizeSearchTokens(text: string): string[] {
  let s = text
    .toLowerCase()
    .replace(/ё/g, 'е')
    // Normalize frequent schedule/RUP typos ("пердприниматель...", "пердприятия")
    .replace(/пердпри/g, 'предпри')
    .replace(/детелей/g, 'деталей')
    // Rejoin obvious mid-word line-wraps from Excel/Word RUPs ("коммуни-кационные", "жизнедея-тельности")
    .replace(/коммуни-\s*кац/g, 'коммуникац')
    .replace(/жизнедея-\s*тельн/g, 'жизнедеятельн')
    .replace(/эксплуа-\s*тац/g, 'эксплуатац')
    .replace(/әлеумет-\s*тану/g, 'әлеуметтану');

  // Expand standard college PE abbreviations & Kazakh equivalents so 2023/2024/2025 plans all match ООМ 1 / БМ 1
  if (
    /(?:физ\.?\s*культ|физическ\w*\s+культ|дене\s+шынықт|дене\s+қасиет)/i.test(s)
  ) {
    s += ' физическая культура дене шынықтыру развитие совершенствование физических качеств';
  }

  return Array.from(
    new Set(
      s
        .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 3)
    )
  );
}

/**
 * Checks whether two normalized Russian/Kazakh tokens match despite inflection or 1-edit typo/transposition
 * (e.g. "предпринимательской" <-> "предпринимательства", "прокуроский" <-> "прокурорский").
 */
function tokensFuzzyMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5) return false;
  // Shared stem for Russian/Kazakh inflections (e.g. "планирование" vs "планирования", "предпринимательской" vs "предпринимательства")
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  if (minLen >= 6 && maxLen - minLen <= 3 && a.slice(0, minLen - 2) === b.slice(0, minLen - 2)) {
    return true;
  }
  if (minLen >= 10 && a.slice(0, 9) === b.slice(0, 9)) {
    return true;
  }
  if (Math.abs(a.length - b.length) > 1) return false;
  // Optimal string alignment (Damerau-Levenshtein distance <= 1, handles single typo or adjacent transposition)
  let i = 0;
  while (i < minLen && a[i] === b[i]) i++;
  let j = a.length - 1;
  let k = b.length - 1;
  while (j >= i && k >= i && a[j] === b[k]) {
    j--;
    k--;
  }
  const remA = a.slice(i, j + 1);
  const remB = b.slice(i, k + 1);
  if (remA.length <= 1 && remB.length <= 1) return true;
  if (remA.length === 2 && remB.length === 2 && remA[0] === remB[1] && remA[1] === remB[0]) {
    return true;
  }
  return false;
}

function countFuzzyOverlap(sourceTokens: string[], targetTokens: string[]): number {
  let count = 0;
  for (const t of targetTokens) {
    if (sourceTokens.some((st) => tokensFuzzyMatch(st, t))) {
      count++;
    }
  }
  return count;
}

export interface ParsedGroupMeta {
  prefix: string;
  baseGrade: 9 | 11 | null;
  admissionShortYear: number | null;
  cohort: RupCohort | null;
}

/**
 * Parses ETEC group names such as:
 * - "МПО 11-25-3" -> prefix "МПО", baseGrade 11, admissionShortYear 25, cohort "2025-2026"
 * - "КПО 9-24-2" -> prefix "КПО", baseGrade 9, admissionShortYear 24, cohort "2024-2025"
 * - "МОПУАТО 9-25-1" -> prefix "МОПУАТО", baseGrade 9, admissionShortYear 25, cohort "2025-2026"
 */
export function parseGroupMeta(
  groupName: string,
  fallbackAdmissionYear?: number | null
): ParsedGroupMeta {
  const clean = normalizeCyrillicCodes(groupName || '').toUpperCase();

  let prefix = '';
  const pm = clean.match(/^([А-ЯЁІҢҒҮҰҚӨҺ]+(?:\s+[СМЭ])?)/i);
  if (pm) {
    prefix = pm[1].replace(/\s+/g, '').toUpperCase();
  }

  let baseGrade: 9 | 11 | null = null;
  let admissionShortYear: number | null = null;

  const numMatch = clean.match(/(?:^|[\s-])(9|11)\s*[-–]\s*(\d{2})(?:\s*[-–]|$)/);
  if (numMatch) {
    baseGrade = Number(numMatch[1]) === 11 ? 11 : 9;
    admissionShortYear = Number(numMatch[2]);
  } else {
    const yrOnly = clean.match(/[-–]\s*(2[1-9])(?:\s*[-–]|$)/);
    if (yrOnly) admissionShortYear = Number(yrOnly[1]);
  }

  if (admissionShortYear === null && fallbackAdmissionYear && fallbackAdmissionYear >= 2020) {
    admissionShortYear = fallbackAdmissionYear % 100;
  }

  let cohort: RupCohort | null = null;
  if (admissionShortYear !== null) {
    if (admissionShortYear >= 25) cohort = '2025-2026';
    else if (admissionShortYear === 24) cohort = '2024-2025';
    else cohort = '2023-2024';
  }

  return { prefix, baseGrade, admissionShortYear, cohort };
}

/**
 * Infers group prefixes & specialty code from a RUP sheet name when parsing or matching.
 */
export function inferSheetClassification(sheetName: string, parsedSpecCode: string): {
  specialtyCode: string;
  baseGrade: 9 | 11 | null;
  durationYears: number | null;
  groupPrefixes: string[];
  variantTag: string;
} {
  const s = normalizeCyrillicCodes(sheetName).toUpperCase();

  let baseGrade: 9 | 11 | null = null;
  if (/11\s*КЛ/i.test(s)) baseGrade = 11;
  else if (/9\s*КЛ/i.test(s)) baseGrade = 9;

  let durationYears: number | null = null;
  const dm = s.match(/(\d)\s*Г/i);
  if (dm) durationYears = Number(dm[1]);

  let specialtyCode = parsedSpecCode || '';
  let groupPrefixes: string[] = [];
  let variantTag = 'main';

  if (/МВТИИС|МВТ/i.test(s)) {
    specialtyCode = specialtyCode || '06120100';
    groupPrefixes = ['МВТИИС', 'КВТИИС', 'ВТИИС', 'ВТ', 'КВТ'];
    variantTag = 'mvtiis';
  } else if (/МОПУАТО|ОПЕР/i.test(s)) {
    specialtyCode = specialtyCode || '10410300';
    groupPrefixes = ['МОПУАТО', 'КОПУАТО', 'ОПУАТО'];
    variantTag = 'mopuato-oper';
  } else if (/МОПУАТ|МОПУТ/i.test(s)) {
    specialtyCode = specialtyCode || '10410300';
    groupPrefixes = ['МОПУАТ', 'КОПУАТ', 'МОПУТ', 'КОПУТ', 'ОПУАТ'];
    variantTag = 'mopuat-tech';
  } else if (/МПО/i.test(s)) {
    specialtyCode = specialtyCode || '06130100';
    groupPrefixes = ['МПО', 'КПО', 'ПО'];
    variantTag = baseGrade === 11 ? 'mpo-11' : 'mpo-9';
  } else if (/МТОР\s*Э|МТОРЭ/i.test(s)) {
    specialtyCode = specialtyCode || '07130700';
    groupPrefixes = ['МТОРЭ', 'КТОРЭ', 'ТОРЭ'];
    variantTag = 'mtore';
  } else if (/МТОРА.*ЭЛЕК|ЭЛЕКТРИ/i.test(s)) {
    specialtyCode = specialtyCode || '07161300';
    groupPrefixes = ['МТОРАЭ', 'КТОРАЭ', 'МТОРАЭЛЕК'];
    variantTag = 'mtora-elec';
  } else if (/МТОР\s*С(?:[\s,.\-]|$)/i.test(s)) {
    specialtyCode = specialtyCode || '07161300';
    groupPrefixes = ['МТОРС', 'МТОРАС', 'КТОРС'];
    variantTag = 'mtor-s';
  } else if (/МТОР\s*М(?:[\s,.\-]|$)/i.test(s)) {
    specialtyCode = specialtyCode || '07161300';
    groupPrefixes = ['МТОРМ', 'МТОРАМ', 'КТОРАМ'];
    variantTag = 'mtor-m';
  } else if (/МТОРА/i.test(s)) {
    specialtyCode = specialtyCode || '07161300';
    groupPrefixes = ['МТОРА', 'КТОРА', 'ТОРА', 'МТОРАМ'];
    variantTag = 'mtora-tech';
  } else if (/ПРАВОВЕД/i.test(s)) {
    specialtyCode = specialtyCode || '04210100';
    groupPrefixes = ['КЮР', 'ЮР', 'ПР', 'ПРАВ'];
    variantTag = 'law';
  } else if (/МЕНЕДЖ/i.test(s)) {
    specialtyCode = specialtyCode || '04130100';
    groupPrefixes = ['КМН', 'МН', 'ММН', 'МЕН'];
    variantTag = 'mgmt';
  } else if (/УЧЕТ|АУДИТ/i.test(s)) {
    specialtyCode = specialtyCode || '04110100';
    groupPrefixes = ['УИА', 'КУИА', 'УА', 'КУА', 'БУ'];
    variantTag = 'audit';
  } else if (/МАРКЕТ/i.test(s)) {
    specialtyCode = specialtyCode || '04140100';
    groupPrefixes = ['КМК', 'МК', 'ММК', 'МР', 'КМР'];
    variantTag = 'marketing';
  }

  return { specialtyCode, baseGrade, durationYears, groupPrefixes, variantTag };
}

function scorePlanForGroup(
  plan: RupPlan,
  meta: ParsedGroupMeta,
  specialtyCode?: string | null
): number {
  let score = 0;

  // Cohort match is strong (23-24 = 2023 intake, 24-25 = 2024 intake, 25-26 = 2025 intake)
  if (meta.cohort) {
    if (plan.cohort === meta.cohort) score += 75;
    else if (meta.cohort === '2023-2024' && plan.cohort === '2024-2025') score += 15;
    else score -= 10;
  }

  // Exact prefix match is strongest signal for distinguishing variants (e.g. МОПУАТО vs МОПУАТ, МТОРАМ vs МТОРА)
  const pUpper = meta.prefix.toUpperCase();
  if (pUpper) {
    if (plan.groupPrefixes.includes(pUpper)) {
      score += 120;
    } else if (
      plan.groupPrefixes.some((gp) => pUpper.startsWith(gp) || gp.startsWith(pUpper))
    ) {
      score += 75;
    }
  }

  // Specialty code match
  const cleanSpec = (specialtyCode || '').replace(/\D/g, '');
  if (cleanSpec && plan.specialtyCode && plan.specialtyCode === cleanSpec) {
    score += 55;
  }

  // Base grade (9 кл vs 11 кл)
  if (meta.baseGrade !== null && plan.baseGrade !== null) {
    if (plan.baseGrade === meta.baseGrade) score += 35;
    else score -= 15;
  }

  return score;
}

/**
 * Extracts explicit outcome numbers (e.g., "2.1", "2.2", "1.1", "7.3") from a subject name.
 */
export function extractExplicitOutcomeNums(subjectName: string): string[] {
  const norm = normalizeCyrillicCodes(subjectName);
  const found: string[] = [];
  const regex = /(?:О\.?\s*Н\.?|Р\.?\s*О\.?)\s*(\d+\.\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(norm)) !== null) {
    if (!found.includes(m[1])) found.push(m[1]);
  }
  return found;
}

/**
 * Extracts explicit module code (e.g., { kind: 'PRO', num: 7 } for "КМ 7" or "ПМ 07").
 */
export function extractExplicitModuleRef(subjectName: string): {
  kind: 'BASIC' | 'PRO';
  num: number;
} | null {
  const norm = normalizeCyrillicCodes(subjectName);
  const m = norm.match(
    /(?:^|[\s([,;:/])(ЖММ|ООМ|БМ|КМ|ПМ)\s*[-–]?\s*0?(\d+)(?:[\s.)\],;:/]|$)/i
  );
  if (!m) return null;
  const tag = m[1].toUpperCase();
  const num = Number(m[2]);
  if (!Number.isFinite(num)) return null;
  const kind: 'BASIC' | 'PRO' =
    tag === 'ЖММ' || tag === 'ООМ' || tag === 'БМ' ? 'BASIC' : 'PRO';
  return { kind, num };
}

function summarizePlans(plans: RupPlan[]): RupPlanSummary[] {
  return plans.map((p) => ({
    id: p.id,
    cohort: p.cohort,
    isDual: p.isDual,
    label: p.label,
    specialtyCode: p.specialtyCode,
    baseGrade: p.baseGrade,
    modulesCount: p.modules.length,
    outcomesCount: p.modules.reduce((acc, m) => acc + m.outcomes.length, 0),
  }));
}

function summarizeModules(plan: RupPlan) {
  return plan.modules.map((m) => ({
    id: m.id,
    code: m.code,
    altCode: m.altCode,
    kind: m.kind,
    titleRu: m.titleRu,
    outcomesCount: m.outcomes.length,
  }));
}

function outcomeSortKey(code: string): [number, number, string] {
  const m = code.match(/(\d+)\.(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), code];
  const m1 = code.match(/(\d+)/);
  if (m1) return [Number(m1[1]), 0, code];
  return [999, 999, code];
}

/**
 * Sorts outcomes naturally: РО 2.1, РО 2.2, РО 2.3 (instead of click order like 2.3, 2.1, 2.2).
 */
export function sortOutcomesNaturally<T extends { code: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const [a1, a2, as] = outcomeSortKey(a.code);
    const [b1, b2, bs] = outcomeSortKey(b.code);
    if (a1 !== b1) return a1 - b1;
    if (a2 !== b2) return a2 - b2;
    return as.localeCompare(bs, 'ru');
  });
}

/**
 * Builds the official ETEC statement subject header without internal [CODE] tags,
 * putting linked Module + sorted RO codes first, followed by the clean subject name:
 * e.g. prefix: "ООМ 2 · РО 2.1, РО 2.2, РО 2.3"
 *      cleanTitle: "Информационно коммуникационные и цифровые технологии"
 *      fullLine: "ООМ 2 · РО 2.1, РО 2.2, РО 2.3 — Информационно коммуникационные и цифровые технологии"
 */
export function buildStatementSubjectHeader(params: {
  subjectName: string;
  module?: { code: string; titleRu?: string } | null;
  activeOutcomes?: Array<{ code: string }>;
}): { prefix: string; cleanTitle: string; fullLine: string } {
  // Remove leading internal code brackets like [INFORM-D203]
  let cleaned = (params.subjectName || '')
    .replace(/^\s*\[[^\]]+\]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const sortedOuts = sortOutcomesNaturally(params.activeOutcomes || []);
  const modCode = params.module?.code?.trim() || '';
  const roCodes = sortedOuts.map((o) => o.code.trim()).filter(Boolean);

  const prefixParts: string[] = [];
  if (modCode) prefixParts.push(modCode);
  if (roCodes.length > 0) prefixParts.push(roCodes.join(', '));
  const prefix = prefixParts.join(' · ');

  // Avoid duplicating leading module/RO codes already embedded in subjectName when prefix is shown
  if (prefix) {
    cleaned = cleaned
      .replace(/^(?:(?:ЖММ|ООМ|БМ|КМ|ПМ)\s*0?\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
      .replace(/^(?:(?:О\.?\s*Н\.?|Р\.?\s*О\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
      .replace(/^[\s.,;:\-–·/]+/, '')
      .trim();
  }

  const cleanTitle = cleaned || params.module?.titleRu || params.subjectName || '';
  const fullLine = prefix
    ? cleanTitle
      ? `${prefix} — ${cleanTitle}`
      : prefix
    : cleanTitle;

  return { prefix, cleanTitle, fullLine };
}

/**
 * Resolves the RUP plan, module (БМ/ООМ/КМ), and linked outcomes (РО/ОН) for a statement/stream.
 */
export function resolveOutcomesForStatement(params: {
  catalog: RupOutcomesCatalog | null;
  groupName: string;
  specialtyCode?: string | null;
  admissionYear?: number | null;
  subjectName: string;
  manualBinding?: StreamRoBinding | null;
}): ResolvedStatementOutcomes {
  const { catalog, groupName, specialtyCode, admissionYear, subjectName, manualBinding } =
    params;

  if (!catalog || catalog.plans.length === 0) {
    return {
      plan: null,
      module: null,
      activeOutcomes: [],
      allModuleOutcomes: [],
      availableModules: [],
      availablePlans: [],
      matchSource: 'NONE',
      isManualBinding: false,
    };
  }

  const availablePlans = summarizePlans(catalog.plans);

  // 0. Manual binding takes highest precedence
  if (manualBinding) {
    const manualPlan = catalog.plans.find((p) => p.id === manualBinding.planId);
    const manualMod = manualPlan?.modules.find((m) => m.id === manualBinding.moduleId);
    if (manualPlan && manualMod) {
      const cleanMod = sanitizeModule(manualMod);
      let activeOutcomes = cleanMod.outcomes.slice(0, 5);
      if (manualBinding.selectedOutcomeCodes && manualBinding.selectedOutcomeCodes.length > 0) {
        const selected = manualBinding.selectedOutcomeCodes
          .map((code) => cleanMod.outcomes.find((o) => o.code === code || o.codeKk === code))
          .filter((o): o is RupOutcome => Boolean(o));
        if (selected.length > 0) {
          activeOutcomes = sortOutcomesNaturally(selected.slice(0, 5));
        }
      }
      return {
        plan: {
          id: manualPlan.id,
          cohort: manualPlan.cohort,
          isDual: manualPlan.isDual,
          label: manualPlan.label,
          specialtyCode: manualPlan.specialtyCode,
          baseGrade: manualPlan.baseGrade,
        },
        module: cleanMod,
        activeOutcomes: sortOutcomesNaturally(activeOutcomes),
        allModuleOutcomes: cleanMod.outcomes,
        availableModules: summarizeModules(manualPlan),
        availablePlans,
        matchSource: 'MANUAL',
        isManualBinding: true,
      };
    }
  }

  // 1. Auto-select best matching RUP plan for this group
  const meta = parseGroupMeta(groupName, admissionYear);
  let bestPlan: RupPlan | null = null;
  let bestPlanScore = -999;

  for (const plan of catalog.plans) {
    const sc = scorePlanForGroup(plan, meta, specialtyCode);
    if (sc > bestPlanScore) {
      bestPlanScore = sc;
      bestPlan = plan;
    }
  }

  if (!bestPlan || bestPlanScore < 30) {
    return {
      plan: null,
      module: null,
      activeOutcomes: [],
      allModuleOutcomes: [],
      availableModules: [],
      availablePlans,
      matchSource: 'NONE',
      isManualBinding: false,
    };
  }

  const planSummary = {
    id: bestPlan.id,
    cohort: bestPlan.cohort,
    isDual: bestPlan.isDual,
    label: bestPlan.label,
    specialtyCode: bestPlan.specialtyCode,
    baseGrade: bestPlan.baseGrade,
  };
  const availableModules = summarizeModules(bestPlan);

  // 2. Match explicit outcome codes together with module kind (ООМ/БМ vs ПМ/КМ), module number, AND subject keywords!
  const explicitMod = extractExplicitModuleRef(subjectName);
  const explicitOutcomeNums = extractExplicitOutcomeNums(subjectName);
  const subjTokensAll = normalizeSearchTokens(subjectName);

  if (explicitOutcomeNums.length > 0) {
    type Candidate = { mod: RupModule; outcomes: RupOutcome[]; score: number };
    const candidates: Candidate[] = [];

    for (const rawMod of bestPlan.modules) {
      // If subject explicitly states module kind & number (e.g. "ПМ 2, РО 2.1"), never mix ООМ 2 with ПМ 2!
      if (explicitMod && (rawMod.kind !== explicitMod.kind || rawMod.num !== explicitMod.num)) {
        continue;
      }
      const mod = sanitizeModule(rawMod);
      const matchedOuts = mod.outcomes.filter((out) => {
        const outNum = out.code.replace(/^(?:РО|ОН)\s*/i, '');
        return explicitOutcomeNums.includes(outNum);
      });
      if (matchedOuts.length === 0) continue;

      // Score subject-keyword fit against matched outcomes' disciplines, outcome titles, and module title
      let score = 0;
      if (explicitMod && mod.kind === explicitMod.kind && mod.num === explicitMod.num) {
        score += 100;
      }
      for (const out of matchedOuts) {
        for (const d of out.disciplines) {
          const dTokens = normalizeSearchTokens(d);
          const ov = countFuzzyOverlap(subjTokensAll, dTokens);
          if (ov > 0) score += ov * 20;
        }
        const outTokens = normalizeSearchTokens(`${out.titleRu} ${out.titleKk}`);
        score += countFuzzyOverlap(subjTokensAll, outTokens) * 10;
      }
      const modTokens = normalizeSearchTokens(`${mod.titleRu} ${mod.titleKk}`);
      score += countFuzzyOverlap(subjTokensAll, modTokens) * 8;

      candidates.push({ mod, outcomes: matchedOuts, score });
    }

    if (candidates.length === 1) {
      const winner = candidates[0];
      return {
        plan: planSummary,
        module: winner.mod,
        activeOutcomes: sortOutcomesNaturally(winner.outcomes.slice(0, 5)),
        allModuleOutcomes: winner.mod.outcomes,
        availableModules,
        availablePlans,
        matchSource: 'AUTO_OUTCOME',
        isManualBinding: false,
      };
    }

    if (candidates.length > 1) {
      candidates.sort((a, b) => b.score - a.score);
      const top = candidates[0];
      const runnerUp = candidates[1];
      if (top.score > runnerUp.score && top.score >= 8) {
        return {
          plan: planSummary,
          module: top.mod,
          activeOutcomes: sortOutcomesNaturally(top.outcomes.slice(0, 5)),
          allModuleOutcomes: top.mod.outcomes,
          availableModules,
          availablePlans,
          matchSource: 'AUTO_OUTCOME',
          isManualBinding: false,
        };
      }
      // Ambiguous: multiple modules share this РО X.Y and neither matches subject keywords clearly -> ask teacher!
      return {
        plan: planSummary,
        module: null,
        activeOutcomes: [],
        allModuleOutcomes: [],
        availableModules,
        availablePlans,
        matchSource: 'AMBIGUOUS',
        isManualBinding: false,
        ambiguousModules: candidates.map((c) => ({
          id: c.mod.id,
          code: c.mod.code,
          titleRu: c.mod.titleRu,
        })),
      };
    }
  }

  // 3. Match explicit module code (e.g. "КМ 7 Алгоритмизация и программирование", "БМ 2", "ПМ 4")
  if (explicitMod) {
    const rawFoundMod = bestPlan.modules.find(
      (m) => m.kind === explicitMod.kind && m.num === explicitMod.num
    );
    if (rawFoundMod) {
      const foundMod = sanitizeModule(rawFoundMod);
      // If module has > 5 outcomes and subject mentions a specific discipline, prioritize matching outcomes
      let activeOutcomes = foundMod.outcomes.slice(0, 5);
      if (foundMod.outcomes.length > 5) {
        const subjTokens = normalizeSearchTokens(subjectName);
        const matchingSub = foundMod.outcomes.filter((o) =>
          o.disciplines.some((d) => {
            const dTokens = normalizeSearchTokens(d);
            const overlap = dTokens.filter((t) => subjTokens.includes(t)).length;
            return overlap >= Math.min(2, dTokens.length) && overlap > 0;
          })
        );
        if (matchingSub.length > 0 && matchingSub.length <= 5) {
          // Put matching outcomes first, then fill up to 5 with remaining module outcomes
          const rest = foundMod.outcomes.filter(
            (o) => !matchingSub.some((m) => m.code === o.code)
          );
          activeOutcomes = [...matchingSub, ...rest].slice(0, 5);
        }
      }
      return {
        plan: planSummary,
        module: foundMod,
        activeOutcomes: sortOutcomesNaturally(activeOutcomes),
        allModuleOutcomes: foundMod.outcomes,
        availableModules,
        availablePlans,
        matchSource: 'AUTO_MODULE_CODE',
        isManualBinding: false,
      };
    }
  }

  // 4. Match by child discipline name inside RUP modules
  const subjTokens = normalizeSearchTokens(subjectName);
  if (subjTokens.length > 0) {
    let bestDiscMod: RupModule | null = null;
    let bestDiscScore = 0;
    let bestDiscOutcomes: RupOutcome[] = [];

    for (const mod of bestPlan.modules) {
      const matchedOuts: RupOutcome[] = [];
      let modScore = 0;

      for (const out of mod.outcomes) {
        for (const d of out.disciplines) {
          const dTokens = normalizeSearchTokens(d);
          if (dTokens.length === 0) continue;
          const overlap = countFuzzyOverlap(subjTokens, dTokens);
          const ratio = overlap / Math.max(dTokens.length, 1);
          if (overlap >= 1 && (ratio >= 0.6 || overlap >= 2)) {
            modScore = Math.max(modScore, overlap * 10 + Math.round(ratio * 10));
            if (!matchedOuts.some((x) => x.code === out.code)) {
              matchedOuts.push(out);
            }
          }
        }
      }

      if (modScore > bestDiscScore) {
        bestDiscScore = modScore;
        bestDiscMod = mod;
        bestDiscOutcomes = matchedOuts;
      }
    }

    if (bestDiscMod && bestDiscScore >= 16) {
      const cleanMod = sanitizeModule(bestDiscMod);
      const cleanOuts = bestDiscOutcomes.map(sanitizeOutcome);
      return {
        plan: planSummary,
        module: cleanMod,
        activeOutcomes: sortOutcomesNaturally(
          cleanOuts.length > 0
            ? cleanOuts.slice(0, 5)
            : cleanMod.outcomes.slice(0, 5)
        ),
        allModuleOutcomes: cleanMod.outcomes,
        availableModules,
        availablePlans,
        matchSource: 'AUTO_DISCIPLINE',
        isManualBinding: false,
      };
    }

    // 5. Fallback: match by module title tokens
    let bestTitleMod: RupModule | null = null;
    let bestTitleScore = 0;
    for (const mod of bestPlan.modules) {
      const mTokens = normalizeSearchTokens(`${mod.titleRu} ${mod.titleKk}`);
      const overlap = countFuzzyOverlap(subjTokens, mTokens);
      if (overlap > bestTitleScore) {
        bestTitleScore = overlap;
        bestTitleMod = mod;
      }
    }
    if (bestTitleMod && bestTitleScore >= 2) {
      const cleanMod = sanitizeModule(bestTitleMod);
      return {
        plan: planSummary,
        module: cleanMod,
        activeOutcomes: sortOutcomesNaturally(cleanMod.outcomes.slice(0, 5)),
        allModuleOutcomes: cleanMod.outcomes,
        availableModules,
        availablePlans,
        matchSource: 'AUTO_TITLE',
        isManualBinding: false,
      };
    }
  }

  return {
    plan: planSummary,
    module: null,
    activeOutcomes: [],
    allModuleOutcomes: [],
    availableModules,
    availablePlans,
    matchSource: 'PLAN_ONLY',
    isManualBinding: false,
  };
}
