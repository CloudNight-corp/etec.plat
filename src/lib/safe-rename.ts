/**
 * Block Б-36 «Безопасное переименование»
 * Reusable helpers for safe renaming of entities (subjects/streams, and later groups/practices/rooms):
 * - Sanitizes names (trims edges, collapses double spaces, rejects empty)
 * - Detects and safely strips leading module/RO prefixes (КМ/ПМ/ООМ/ЖММ/БМ/РО/ОН)
 *   while extracting the module/RO metadata so nothing is ever lost
 * - Normalizes historical alias keys so repeated tarification/schedule imports match
 *   the renamed entity without duplicating or reverting its name
 */

export const SAFE_RENAME_ALIASES_KEY = 'subject_rename_aliases_json';
export const SAFE_RENAME_HISTORY_KEY = 'safe_rename_history_json';

export interface SafeRenameAliasRecord {
  oldName: string;
  normalizedKey: string;
  subjectId: string;
  streamIds: string[];
  renamedAt: string;
}

export interface SafeRenameHistoryEntry {
  id: string;
  entityType: 'SUBJECT_STREAM';
  createdAt: string;
  actorId: string;
  actorName: string;
  scope: 'GROUP_ONLY' | 'ALL_GROUPS' | 'BULK_CLEAN_PREFIX';
  beforeRu: string;
  beforeKk: string;
  afterRu: string;
  afterKk: string;
  affectedGroupNames: string[];
  affectedStatementNumbers: string[];
  approvedStatementsCount: number;
  previousSnapshots: Array<{
    streamId: string;
    subjectId: string;
    prevCustomTitleRu: string | null;
    prevCustomTitleKk: string | null;
    prevSubjectNameRu?: string;
    prevSubjectNameKk?: string;
  }>;
  revertedAt?: string | null;
  revertedByName?: string | null;
}

export function sanitizeEntityName(raw: string): string {
  return (raw || '').replace(/\s+/g, ' ').trim();
}

export function normalizeAliasKey(text: string): string {
  return (text || '')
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
    .replace(/[.,;:()'"«»\-–—/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ExtractedPrefixInfo {
  hasPrefix: boolean;
  cleanTitle: string;
  moduleKind: 'BASIC' | 'PRO' | null;
  moduleNum: number | null;
  roCodes: string[];
}

const LEADING_PREFIX_RE =
  /^(?:(?:(?:оом|жмм|бм|км|пм)\s*0?\d+\.?\s*[,;:\-–·]*\s*)|(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*))+/i;

/**
 * Extracts leading module/RO prefixes from a subject name (e.g. "КМ 7 Алгоритмизация и программирование",
 * "РО 7.2, РО 7.3. Алгоритмизация и программирование", "ПМ 2, РО 2.1. Операционные системы")
 * and returns the clean discipline title alongside detected module & RO numbers.
 */
export function extractModuleAndCleanTitle(raw: string): ExtractedPrefixInfo {
  const sanitized = sanitizeEntityName(raw);
  const match = sanitized.match(LEADING_PREFIX_RE);
  if (!match) {
    return {
      hasPrefix: false,
      cleanTitle: sanitized,
      moduleKind: null,
      moduleNum: null,
      roCodes: [],
    };
  }

  const prefixPart = match[0];
  let rest = sanitized.slice(prefixPart.length).replace(/^[\s.,;:\-–·/]+/, '').trim();
  // Capitalize first letter if stripping left a lowercase start
  if (rest.length > 0 && /^[а-яёәіңғүұқөһa-z]/.test(rest)) {
    rest = rest[0].toUpperCase() + rest.slice(1);
  }

  let moduleKind: 'BASIC' | 'PRO' | null = null;
  let moduleNum: number | null = null;
  const modMatch = prefixPart.match(/(оом|жмм|бм|км|пм)\s*0?(\d+)/i);
  if (modMatch) {
    const tag = modMatch[1].toLowerCase();
    moduleKind = tag === 'оом' || tag === 'жмм' || tag === 'бм' ? 'BASIC' : 'PRO';
    moduleNum = Number(modMatch[2]);
  }

  const roCodes: string[] = [];
  const roRegex = /(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*(\d+(?:\.\d+)?)/gi;
  let roMatch: RegExpExecArray | null;
  while ((roMatch = roRegex.exec(prefixPart)) !== null) {
    if (roMatch[1]) {
      roCodes.push(roMatch[1]);
      if (moduleNum === null && roMatch[1].includes('.')) {
        const leadingNum = Number(roMatch[1].split('.')[0]);
        if (Number.isFinite(leadingNum) && leadingNum > 0) {
          moduleNum = leadingNum;
        }
      }
    }
  }

  return {
    hasPrefix: true,
    cleanTitle: rest || sanitized,
    moduleKind,
    moduleNum,
    roCodes: Array.from(new Set(roCodes)),
  };
}

/**
 * Checks whether two subjects in the same group & semester would collide by normalized name
 * (two PE subgroups are explicitly excluded as non-duplicates per college rules).
 */
export function isDuplicateSubjectNameInGroup(params: {
  candidateName: string;
  candidateIsPe: boolean;
  peers: Array<{ streamId: string; name: string; isPe: boolean }>;
  excludeStreamId?: string;
}): { isDuplicate: boolean; matchingStreamIds: string[] } {
  if (params.candidateIsPe) {
    return { isDuplicate: false, matchingStreamIds: [] };
  }
  const targetKey = normalizeAliasKey(params.candidateName);
  if (!targetKey) return { isDuplicate: false, matchingStreamIds: [] };

  const matchingStreamIds: string[] = [];
  for (const p of params.peers) {
    if (p.streamId === params.excludeStreamId) continue;
    if (p.isPe) continue;
    if (normalizeAliasKey(p.name) === targetKey) {
      matchingStreamIds.push(p.streamId);
    }
  }
  return {
    isDuplicate: matchingStreamIds.length > 0,
    matchingStreamIds,
  };
}
