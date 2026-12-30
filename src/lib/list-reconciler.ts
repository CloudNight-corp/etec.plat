/**
 * Б-62 «Не вошли в список» и Б-63 «Сверка двух списков».
 *
 * - Б-62: Универсальная структура для показа, какие ведомости не вошли в сводную
 *   (номер, предмет, преподаватель, причина) и какие грантники не вошли в список стипендии
 *   (ФИО, группа, причина: академический отпуск, нет баллов экзамена, низкий балл и т.п.).
 * - Б-63: Сверка списка на стипендию со сводной ведомостью строго по studentId или ИИН
 *   (никогда не по ФИО!). Пока есть расхождения, утверждение списка по сводной блокируется.
 * - Безопасность: гарантирует, что в поле studentId никогда не отдаётся ИИН.
 */

import crypto from 'node:crypto';

export interface ExcludedStatementItem {
  statementId: string;
  number: string;
  type: 'CREDIT' | 'EXAM';
  subjectName: string;
  teacherName: string;
  groupName: string;
  streamSemester: number;
  status: string;
  scoredRows: number;
  reason: 'черновик' | 'не сдана' | 'другое полугодие';
}

export interface ExcludedStipendStudentItem {
  studentId: string;
  fullName: string;
  groupName: string;
  status: string;
  summaryKind: string;
  reason: string;
}

export interface StipendCompareEntry {
  studentId?: string | null;
  iin?: string | null;
  fullName: string;
  groupName: string;
  /** 'ENHANCED' | 'STANDARD' | 'ORPHAN' | 'DISABLED' | 'NONE' | 'EARLY' | 'ACADEMIC_LEAVE' */
  stipendKind: string;
  stipendLabel: string;
}

export interface StipendDiscrepancyItem {
  matchKey: string;
  studentId: string;
  fullName: string;
  groupName: string;
  summaryKind: string;
  summaryLabel: string;
  stipendKind: string;
  stipendLabel: string;
  reason: string;
}

export interface StipendReconciliationResult {
  totalInSummary: number;
  totalInStipend: number;
  matchedCount: number;
  discrepancyCount: number;
  canApprove: boolean;
  discrepancies: StipendDiscrepancyItem[];
}

function normalizeMatchKey(entry: { studentId?: string | null; iin?: string | null }): string {
  const sid = String(entry.studentId || '').trim();
  const iin = String(entry.iin || '').replace(/\D/g, '');
  // Prefer internal studentId when it's not an IIN, otherwise match by 12-digit IIN
  if (iin.length === 12) return `iin:${iin}`;
  if (sid && !/^\d{12}$/.test(sid)) return `id:${sid}`;
  return sid ? `raw:${sid}` : '';
}

function normalizeKindForCompare(kind: string): string {
  const k = String(kind || '').toUpperCase().trim();
  if (k === 'ORPHAN' || k === 'DISABLED' || k === 'SOCIAL') return 'SOCIAL';
  if (k === 'ENHANCED' || k === 'ПОВЫШЕННАЯ') return 'ENHANCED';
  if (k === 'STANDARD' || k === 'ОБЫЧНАЯ') return 'STANDARD';
  if (k === 'EARLY' || k === 'РАНО') return 'EARLY';
  return 'NONE';
}

/**
 * Б-63: Сверяет список на стипендию со сводной строго по studentId / ИИН (никогда не по ФИО).
 * Социальные категории (сирота / инвалид) считаются допустимым отличием надбавки.
 */
export function reconcileStipendWithSummary(
  summaryEntries: StipendCompareEntry[],
  stipendEntries: StipendCompareEntry[]
): StipendReconciliationResult {
  const stipendByKey = new Map<string, StipendCompareEntry>();
  const stipendById = new Map<string, StipendCompareEntry>();

  for (const st of stipendEntries) {
    const key = normalizeMatchKey(st);
    if (key) stipendByKey.set(key, st);
    if (st.studentId && !/^\d{12}$/.test(st.studentId)) {
      stipendById.set(st.studentId, st);
    }
  }

  const discrepancies: StipendDiscrepancyItem[] = [];
  const seenKeys = new Set<string>();
  let matchedCount = 0;

  for (const sum of summaryEntries) {
    const key = normalizeMatchKey(sum);
    if (key) seenKeys.add(key);
    const match =
      (sum.studentId ? stipendById.get(sum.studentId) : undefined) ||
      (key ? stipendByKey.get(key) : undefined);

    const sumKind = normalizeKindForCompare(sum.stipendKind);
    const stKind = match ? normalizeKindForCompare(match.stipendKind) : 'NONE';

    if (!match) {
      if (sumKind === 'NONE' || sumKind === 'EARLY') {
        matchedCount++;
      } else {
        discrepancies.push({
          matchKey: key || sum.studentId || sum.fullName,
          studentId: sum.studentId || '',
          fullName: sum.fullName,
          groupName: sum.groupName,
          summaryKind: sumKind,
          summaryLabel: sum.stipendLabel,
          stipendKind: 'MISSING',
          stipendLabel: 'Нет в списке',
          reason: 'Есть в сводной, но отсутствует в списке на стипендию',
        });
      }
      continue;
    }

    // Social markup (orphan / disabled) is allowed over base summary kind
    if (sumKind === stKind || (stKind === 'SOCIAL' && (sumKind === 'STANDARD' || sumKind === 'ENHANCED'))) {
      matchedCount++;
    } else {
      discrepancies.push({
        matchKey: key || sum.studentId || sum.fullName,
        studentId: sum.studentId || match.studentId || '',
        fullName: sum.fullName,
        groupName: sum.groupName,
        summaryKind: sumKind,
        summaryLabel: sum.stipendLabel,
        stipendKind: stKind,
        stipendLabel: match.stipendLabel,
        reason: `Разный вид стипендии: в сводной «${sum.stipendLabel}», в списке «${match.stipendLabel}»`,
      });
    }
  }

  // Check students present in stipend list who are NOT in summary (e.g., academic leave or expelled)
  for (const st of stipendEntries) {
    const key = normalizeMatchKey(st);
    if (key && seenKeys.has(key)) continue;
    const stKind = normalizeKindForCompare(st.stipendKind);
    if (stKind === 'NONE') continue;
    discrepancies.push({
      matchKey: key || st.studentId || st.fullName,
      studentId: st.studentId || '',
      fullName: st.fullName,
      groupName: st.groupName,
      summaryKind: 'NONE',
      summaryLabel: 'Нет в сводной',
      stipendKind: stKind,
      stipendLabel: st.stipendLabel,
      reason: 'Присутствует в списке стипендии, но отсутствует в сводной активных грантников',
    });
  }

  return {
    totalInSummary: summaryEntries.length,
    totalInStipend: stipendEntries.length,
    matchedCount,
    discrepancyCount: discrepancies.length,
    canApprove: discrepancies.length === 0,
    discrepancies,
  };
}

/**
 * Безопасность: заменяет ИИН в поле studentId на внутренний идентификатор студента (или непрозрачный хеш).
 */
export function sanitizeMonthlyStudentId(
  rawStudentId: string | null | undefined,
  iin: string | null | undefined,
  dbStudentIdByIin: Map<string, string>
): string {
  const cleanIin = String(iin || '').replace(/\D/g, '');
  if (cleanIin.length === 12) {
    const mapped = dbStudentIdByIin.get(cleanIin);
    if (mapped) return mapped;
  }
  const raw = String(rawStudentId || '').trim();
  if (raw && !/^\d{12}$/.test(raw)) {
    return raw;
  }
  // Never leak 12-digit IIN as studentId
  const seed = cleanIin || raw || 'unknown';
  const hash = crypto.createHash('sha256').update(`etec-stu:${seed}`).digest('hex').slice(0, 12);
  return `stu_${hash}`;
}
