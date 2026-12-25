import { compareKzRu } from './kz-sort';

export type SubgroupSubjectMatcher =
  | { kind: 'PE_PRESET' }
  | { kind: 'SUBJECT_IDS'; subjectIds: string[] }
  | { kind: 'NAME_PATTERNS'; patterns: string[]; excludePatterns?: string[] };

export interface SubgroupRuleConfig {
  code: string;
  name: string;
  subjectMatcher: SubgroupSubjectMatcher;
  /** Group name first-letter prefix required to split (e.g. 'М'). Empty string = any non-excluded group. */
  groupPrefix: string;
  /** Prefixes that are explicitly never split (e.g. ['К']). */
  excludePrefixes: string[];
  /** Split only when active student count is STRICTLY GREATER than this number (20 -> splits at 21+). */
  minStudentsExclusive: number;
  /** Number of subgroups (default 2). */
  partsCount: number;
  /** Sorting order before splitting (default 'KZ_RU_ALPHA' matching Electronic Journal). */
  sortOrder: 'KZ_RU_ALPHA';
}

export const DEFAULT_PE_RULE_CONFIG: SubgroupRuleConfig = {
  code: 'pe-default',
  name: 'Физическая культура (бюджетные группы «М» > 20)',
  subjectMatcher: { kind: 'PE_PRESET' },
  groupPrefix: 'М',
  excludePrefixes: ['К'],
  minStudentsExclusive: 20,
  partsCount: 2,
  sortOrder: 'KZ_RU_ALPHA',
};

const PE_SUBJECT_PATTERNS: RegExp[] = [
  /физическ[а-яё]*\s+культур/i,
  /физ\.?\s*культур/i,
  /дене\s+шынықтыру/i,
  /дене\s+қасиеттерін\s+дамыту/i,
  /развитие\s+и\s+совершенствование\s+физических\s+качеств/i,
];

/**
 * Matches ONLY Physical Education subjects (never matches "Физика").
 */
export function isPeSubjectName(nameRu: string, nameKk?: string | null): boolean {
  const combined = `${nameRu || ''} ${nameKk || ''}`.trim();
  if (!combined) return false;
  return PE_SUBJECT_PATTERNS.some((re) => re.test(combined));
}

export function matchesSubgroupSubject(
  matcher: SubgroupSubjectMatcher,
  subject: { id?: string; nameRu: string; nameKk?: string | null }
): boolean {
  if (matcher.kind === 'PE_PRESET') {
    return isPeSubjectName(subject.nameRu, subject.nameKk);
  }
  if (matcher.kind === 'SUBJECT_IDS') {
    return Boolean(subject.id && matcher.subjectIds.includes(subject.id));
  }
  const combined = `${subject.nameRu || ''} ${subject.nameKk || ''}`.toLowerCase();
  if (matcher.excludePatterns?.length) {
    for (const pat of matcher.excludePatterns) {
      if (pat && new RegExp(pat, 'i').test(combined)) return false;
    }
  }
  return matcher.patterns.some((pat) => pat && new RegExp(pat, 'i').test(combined));
}

export function normalizeCyrillicPrefix(groupName: string): string {
  const ch = String(groupName || '').trim().charAt(0).toUpperCase();
  if (ch === 'M') return 'М';
  if (ch === 'K') return 'К';
  return ch;
}

export type GroupEligibilityStatus =
  | 'SPLIT'
  | 'BELOW_THRESHOLD'
  | 'EXCLUDED_PREFIX'
  | 'UNKNOWN_PREFIX';

export function evaluateGroupEligibility(params: {
  groupName: string;
  activeStudentCount: number;
  rule: Pick<SubgroupRuleConfig, 'groupPrefix' | 'excludePrefixes' | 'minStudentsExclusive'>;
}): {
  status: GroupEligibilityStatus;
  shouldSplit: boolean;
  firstLetter: string;
} {
  const firstLetter = normalizeCyrillicPrefix(params.groupName);
  const reqPrefix = normalizeCyrillicPrefix(params.rule.groupPrefix);
  const excluded = (params.rule.excludePrefixes || []).map(normalizeCyrillicPrefix);

  if (excluded.includes(firstLetter)) {
    return { status: 'EXCLUDED_PREFIX', shouldSplit: false, firstLetter };
  }
  if (reqPrefix && firstLetter !== reqPrefix) {
    return { status: 'UNKNOWN_PREFIX', shouldSplit: false, firstLetter };
  }
  if (params.activeStudentCount > params.rule.minStudentsExclusive) {
    return { status: 'SPLIT', shouldSplit: true, firstLetter };
  }
  return { status: 'BELOW_THRESHOLD', shouldSplit: false, firstLetter };
}

export interface SubgroupStudentInput {
  id: string;
  fullName: string;
  status: string;
  currentSubgroup: number;
  isManual?: boolean;
  hasGradesOrStatements?: boolean;
}

export interface SubgroupSplitResultItem {
  studentId: string;
  fullName: string;
  previousSubgroup: number;
  nextSubgroup: number;
  changed: boolean;
  isManual: boolean;
  hasGradesOrStatements: boolean;
}

/**
 * Splits active students of a group into `partsCount` balanced subgroups in exact Kazakh-Russian
 * alphabetical order (matching Electronic Journal).
 * - Non-active students (EXPELLED, ACADEMIC_LEAVE, GRADUATED) are excluded from counting & splitting.
 * - For odd counts, subgroup 1 gets +1 student (e.g. 25 -> 13 + 12, 21 -> 11 + 10).
 * - Manually pinned students (`isManual: true`) keep their assigned subgroup unless `ignoreManual=true`.
 */
export function computeGroupSubgroupSplit(params: {
  students: SubgroupStudentInput[];
  partsCount?: number;
  ignoreManual?: boolean;
}): {
  activeCount: number;
  parts: number[];
  items: SubgroupSplitResultItem[];
} {
  const partsCount = Math.max(2, Math.min(4, params.partsCount ?? 2));
  const active = [...params.students]
    .filter((s) => s.status === 'ACTIVE')
    .sort((a, b) => compareKzRu(a.fullName, b.fullName));

  const n = active.length;
  const baseSize = Math.floor(n / partsCount);
  const remainder = n % partsCount;

  // Target sizes per part: first `remainder` parts get +1 (so 25/2 => [13, 12], 21/2 => [11, 10])
  const targetSizes: number[] = [];
  for (let p = 0; p < partsCount; p++) {
    targetSizes.push(baseSize + (p < remainder ? 1 : 0));
  }

  // Assign sequentially by alphabetical index; preserve manual pins when ignoreManual is false
  const items: SubgroupSplitResultItem[] = [];
  let cursor = 0;
  let partIdx = 0;
  let countInPart = 0;

  for (const st of active) {
    while (partIdx < partsCount - 1 && countInPart >= targetSizes[partIdx]) {
      partIdx++;
      countInPart = 0;
    }
    const autoSub = partIdx + 1;
    countInPart++;
    cursor++;

    const keepManual = Boolean(st.isManual && !params.ignoreManual && st.currentSubgroup >= 1 && st.currentSubgroup <= partsCount);
    const nextSub = keepManual ? st.currentSubgroup : autoSub;

    items.push({
      studentId: st.id,
      fullName: st.fullName,
      previousSubgroup: st.currentSubgroup,
      nextSubgroup: nextSub,
      changed: st.currentSubgroup !== nextSub,
      isManual: keepManual,
      hasGradesOrStatements: Boolean(st.hasGradesOrStatements),
    });
  }

  // Suppress unused variable lint
  void cursor;

  const actualParts = Array.from({ length: partsCount }, (_, idx) =>
    items.filter((i) => i.nextSubgroup === idx + 1).length
  );

  return {
    activeCount: n,
    parts: actualParts,
    items,
  };
}

/**
 * Picks the subgroup with the fewest active students when adding a NEW student to an already split group,
 * without reshuffling any existing students. On a tie, picks the lower subgroup number (1 before 2).
 */
export function pickSmallestSubgroup(
  existingActiveSubgroups: number[],
  partsCount = 2
): number {
  const counts = Array.from({ length: Math.max(2, partsCount) }, () => 0);
  for (const sub of existingActiveSubgroups) {
    if (sub >= 1 && sub <= counts.length) {
      counts[sub - 1]++;
    }
  }
  let bestIdx = 0;
  for (let i = 1; i < counts.length; i++) {
    if (counts[i] < counts[bestIdx]) {
      bestIdx = i;
    }
  }
  return bestIdx + 1;
}
