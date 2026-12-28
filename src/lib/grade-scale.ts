/**
 * Block Б-39: «Перевод балла в оценку»
 * Single canonical score-to-grade & 60/40 final score calculation used across
 * Journal, Statements, Group Summary, Stipend, Transcript, and GPA.
 */

export interface Grade5Options {
  /**
   * When true (target unified rule, section 1.6): round score to nearest integer first,
   * then 90–100 = 5, 70–89 = 4, 50–69 = 3, < 50 = 2.
   * When false (legacy pre-approval behavior): compare raw score without rounding first.
   */
  roundFirst?: boolean;
}

export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

/**
 * Single canonical 0–100 -> 5-point grade conversion (Б-39).
 */
export function scoreToGrade5(
  score: number | null | undefined,
  options: Grade5Options = { roundFirst: true }
): 5 | 4 | 3 | 2 | null {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  const clamped = Math.max(0, Math.min(100, score));
  const value = options.roundFirst !== false ? Math.round(clamped) : clamped;
  if (value >= 90) return 5;
  if (value >= 70) return 4;
  if (value >= 50) return 3;
  return 2;
}

/**
 * Official college rule (1.3):
 * - No exam -> take credit score.
 * - Exam exists -> 60% credit + 40% exam (rounded to 1 decimal).
 *   If credit < 50 (not admitted), final = credit * 0.6.
 */
export function calculateExamFinal6040(
  creditScore: number | null | undefined,
  examScore: number | null | undefined
): number | null {
  if (creditScore === null || creditScore === undefined || Number.isNaN(creditScore)) {
    return null;
  }
  const c = Math.max(0, Math.min(100, creditScore));
  if (examScore === null || examScore === undefined || Number.isNaN(examScore)) {
    return null;
  }
  const e = Math.max(0, Math.min(100, examScore));
  if (c < 50) {
    return round1(c * 0.6);
  }
  return round1(c * 0.6 + e * 0.4);
}

export interface ScoreBreakdown {
  source: 'EXAM_60_40' | 'CREDIT_ONLY' | 'EXAM_EMPTY' | 'EXAM_NO_CREDIT' | 'JOURNAL';
  creditScore: number | null;
  creditNumber: string | null;
  examScore: number | null;
  examNumber: string | null;
  finalScore: number | null;
  formulaText: string;
  statementRefs: string[];
  hasMismatch6040?: boolean;
  expectedFinal6040?: number | null;
}

export function buildScoreBreakdown(params: {
  source: ScoreBreakdown['source'];
  creditScore?: number | null;
  creditNumber?: string | null;
  examScore?: number | null;
  examNumber?: string | null;
  finalScore?: number | null;
}): ScoreBreakdown {
  const c = params.creditScore ?? null;
  const e = params.examScore ?? null;
  const f = params.finalScore ?? null;
  const refs = [params.creditNumber, params.examNumber].filter((x): x is string => Boolean(x));

  if (params.source === 'EXAM_60_40' && c !== null && e !== null) {
    const expected = calculateExamFinal6040(c, e);
    const hasMismatch = f !== null && expected !== null && Math.abs(f - expected) > 0.05;
    const shown = f ?? expected;
    const formula =
      c < 50
        ? `Недопуск: Зачёт ${c} × 60% = ${shown}`
        : `Зачёт ${c} × 60% + экзамен ${e} × 40% = ${shown}`;
    return {
      source: 'EXAM_60_40',
      creditScore: c,
      creditNumber: params.creditNumber ?? null,
      examScore: e,
      examNumber: params.examNumber ?? null,
      finalScore: shown,
      formulaText: refs.length > 0 ? `${formula} (${refs.join(', ')})` : formula,
      statementRefs: refs,
      hasMismatch6040: hasMismatch,
      expectedFinal6040: expected,
    };
  }

  if (params.source === 'EXAM_EMPTY') {
    return {
      source: 'EXAM_EMPTY',
      creditScore: c,
      creditNumber: params.creditNumber ?? null,
      examScore: null,
      examNumber: params.examNumber ?? null,
      finalScore: null,
      formulaText: `Баллы экзамена пустые (${params.examNumber || 'ВЭ'}) — предмет не закрыт`,
      statementRefs: refs,
    };
  }

  if (params.source === 'EXAM_NO_CREDIT') {
    return {
      source: 'EXAM_NO_CREDIT',
      creditScore: null,
      creditNumber: null,
      examScore: e,
      examNumber: params.examNumber ?? null,
      finalScore: null,
      formulaText: `Нет зачётной ведомости — итог 60/40 нельзя рассчитать (${params.examNumber || 'ВЭ'})`,
      statementRefs: refs,
    };
  }

  if (params.source === 'CREDIT_ONLY') {
    const val = f ?? c;
    return {
      source: 'CREDIT_ONLY',
      creditScore: c,
      creditNumber: params.creditNumber ?? null,
      examScore: null,
      examNumber: null,
      finalScore: val,
      formulaText:
        val !== null
          ? `Зачёт ${val}${params.creditNumber ? ` (${params.creditNumber})` : ''}`
          : 'Нет оценки',
      statementRefs: refs,
    };
  }

  return {
    source: 'JOURNAL',
    creditScore: null,
    creditNumber: null,
    examScore: null,
    examNumber: null,
    finalScore: f,
    formulaText: f !== null ? `По журналу: ${f}` : 'Нет оценки',
    statementRefs: refs,
  };
}
