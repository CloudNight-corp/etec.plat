/**
 * Block Б-51: «Проверка ИИН»
 * Reusable Kazakhstan IIN validator (12 digits, leading zero preserved as text,
 * official checksum weights 1..11 & 3..11,1,2, and duplicate detection within a list/group).
 */

export interface IinValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export interface IinBatchIssue {
  studentId?: string;
  fullName: string;
  groupName?: string;
  iin: string;
  kind: 'FORMAT' | 'CHECKSUM' | 'DUPLICATE';
  message: string;
}

export interface IinBatchReport {
  ok: boolean;
  checkedCount: number;
  issues: IinBatchIssue[];
}

/**
 * Normalizes IIN as text without losing leading zeros.
 */
export function normalizeIinText(raw: string | number | null | undefined): string {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  return s;
}

/**
 * Validates a single Kazakhstan IIN:
 * 1. Exactly 12 digits (leading zeros kept as string).
 * 2. Official checksum (12th digit) using weights [1..11], fallback [3..11, 1, 2].
 */
export function validateKazakhstanIin(raw: string | number | null | undefined): IinValidationResult {
  const normalized = normalizeIinText(raw);
  if (!/^\d{12}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: normalized.length === 0
        ? 'ИИН не заполнен'
        : `ИИН должен содержать ровно 12 цифр (сейчас: ${normalized.length})`,
    };
  }

  const digits = normalized.split('').map((ch) => Number(ch));
  const w1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let control = digits.slice(0, 11).reduce((sum, d, idx) => sum + d * w1[idx], 0) % 11;
  if (control === 10) {
    const w2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2];
    control = digits.slice(0, 11).reduce((sum, d, idx) => sum + d * w2[idx], 0) % 11;
  }

  if (control === 10 || control !== digits[11]) {
    return {
      valid: false,
      normalized,
      error: `Неверная контрольная цифра ИИН (ожидалось ${control}, указано ${digits[11]})`,
    };
  }

  return { valid: true, normalized };
}

/**
 * Validates a list of students (group or whole month) for IIN format, checksum, and duplicates.
 * If `ok === false`, approval must be blocked and student names shown.
 */
export function validateStudentIinBatch(
  students: Array<{
    studentId?: string;
    fullName: string;
    groupName?: string;
    iin: string | null | undefined;
  }>
): IinBatchReport {
  const issues: IinBatchIssue[] = [];
  const seenByIin = new Map<string, { fullName: string; groupName?: string }>();

  for (const st of students) {
    const res = validateKazakhstanIin(st.iin);
    if (!res.valid) {
      issues.push({
        studentId: st.studentId,
        fullName: st.fullName,
        groupName: st.groupName,
        iin: res.normalized,
        kind: /^\d{12}$/.test(res.normalized) ? 'CHECKSUM' : 'FORMAT',
        message: `${st.fullName}${st.groupName ? ` (${st.groupName})` : ''}: ${res.error}`,
      });
      continue;
    }

    const prev = seenByIin.get(res.normalized);
    if (prev) {
      issues.push({
        studentId: st.studentId,
        fullName: st.fullName,
        groupName: st.groupName,
        iin: res.normalized,
        kind: 'DUPLICATE',
        message: `Дубликат ИИН ${res.normalized}: ${st.fullName}${st.groupName ? ` (${st.groupName})` : ''} и ${prev.fullName}${prev.groupName ? ` (${prev.groupName})` : ''}`,
      });
    } else {
      seenByIin.set(res.normalized, { fullName: st.fullName, groupName: st.groupName });
    }
  }

  return {
    ok: issues.length === 0,
    checkedCount: students.length,
    issues,
  };
}
