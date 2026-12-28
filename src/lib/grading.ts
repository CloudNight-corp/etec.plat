export { scoreToGrade5, calculateExamFinal6040, buildScoreBreakdown } from './grade-scale';

export type GradeAttendance = 'PRESENT' | 'NU' | 'NP';
export type GradeKind = 'CURRENT' | 'PK1' | 'PK2' | 'EXAM';
export type SubjectControlForm = 'EXAM' | 'DIFF_CREDIT' | 'PRACTICE';

export interface GradeConversionResult {
  letter: string;
  gpa: number;
  traditionalRu: string;
  traditionalKk: string;
  traditionalEn: string;
  passed: boolean;
}

interface ScaleRow {
  min: number;
  max: number;
  letter: string;
  gpa: number;
  ru: string;
  kk: string;
  en: string;
  passed: boolean;
}

const TIPO_RK_SCALE: ScaleRow[] = [
  { min: 95, max: 100, letter: 'A', gpa: 4.0, ru: 'Отлично', kk: 'Өте жақсы', en: 'Excellent', passed: true },
  { min: 90, max: 94, letter: 'A-', gpa: 3.67, ru: 'Отлично', kk: 'Өте жақсы', en: 'Excellent', passed: true },
  { min: 85, max: 89, letter: 'B+', gpa: 3.33, ru: 'Хорошо', kk: 'Жақсы', en: 'Good', passed: true },
  { min: 80, max: 84, letter: 'B', gpa: 3.0, ru: 'Хорошо', kk: 'Жақсы', en: 'Good', passed: true },
  { min: 75, max: 79, letter: 'B-', gpa: 2.67, ru: 'Хорошо', kk: 'Жақсы', en: 'Good', passed: true },
  { min: 70, max: 74, letter: 'C+', gpa: 2.33, ru: 'Хорошо', kk: 'Жақсы', en: 'Good', passed: true },
  { min: 65, max: 69, letter: 'C', gpa: 2.0, ru: 'Удовлетворительно', kk: 'Қанағаттанарлық', en: 'Satisfactory', passed: true },
  { min: 60, max: 64, letter: 'C-', gpa: 1.67, ru: 'Удовлетворительно', kk: 'Қанағаттанарлық', en: 'Satisfactory', passed: true },
  { min: 55, max: 59, letter: 'D+', gpa: 1.33, ru: 'Удовлетворительно', kk: 'Қанағаттанарлық', en: 'Satisfactory', passed: true },
  { min: 50, max: 54, letter: 'D', gpa: 1.0, ru: 'Удовлетворительно', kk: 'Қанағаттанарлық', en: 'Satisfactory', passed: true },
  { min: 25, max: 49, letter: 'FX', gpa: 0.5, ru: 'Неудовлетворительно (пересдача)', kk: 'Қанағаттанарлықсыз (қайта тапсыру)', en: 'Unsatisfactory (retake)', passed: false },
  { min: 0, max: 24, letter: 'F', gpa: 0.0, ru: 'Неудовлетворительно (повтор)', kk: 'Қанағаттанарлықсыз (қайта оқу)', en: 'Unsatisfactory (repeat)', passed: false },
];

export function clampScore(score: number): number {
  if (Number.isNaN(score)) return 0;
  return Math.max(0, Math.min(100, score));
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Converts a 0–100 score to TiPO RK letter, 4.0 GPA equivalent, and traditional grade.
 */
export function scoreToGradeMeta(rawScore: number): GradeConversionResult {
  const rounded = Math.round(clampScore(rawScore));
  const row =
    TIPO_RK_SCALE.find((item) => rounded >= item.min && rounded <= item.max) ??
    TIPO_RK_SCALE[TIPO_RK_SCALE.length - 1];

  return {
    letter: row.letter,
    gpa: row.gpa,
    traditionalRu: row.ru,
    traditionalKk: row.kk,
    traditionalEn: row.en,
    passed: row.passed,
  };
}

export interface GradeEntryLike {
  weekNumber: number;
  gradeType: GradeKind;
  score: number | null;
  attendance: GradeAttendance;
  date?: Date | string;
  isLocked?: boolean;
}

/**
 * Calculates weekly average for a slice of CURRENT grades.
 * - NP (н.п. excused absence) is excluded so it never lowers the average.
 * - NU (н.у. unexcused absence) counts as 0 if no numeric score is provided.
 */
export function calculateCurrentAverage(
  entries: GradeEntryLike[],
  fromWeek: number,
  toWeek: number
): number | null {
  const relevant = entries.filter(
    (g) =>
      g.gradeType === 'CURRENT' &&
      g.weekNumber >= fromWeek &&
      g.weekNumber <= toWeek &&
      g.attendance !== 'NP'
  );

  const values: number[] = [];
  for (const g of relevant) {
    if (g.attendance === 'NU') {
      values.push(g.score ?? 0);
    } else if (g.score !== null && g.score !== undefined) {
      values.push(clampScore(g.score));
    }
  }

  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return round2(sum / values.length);
}

/**
 * Computes PK1, PK2, RD (Admission Rating), Exam admissibility, Final Grade, Letter & GPA.
 */
export interface StreamGradeSummary {
  pk1: number | null;
  pk2: number | null;
  rd: number | null;
  admittedToExam: boolean;
  exam: number | null;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
  traditionalRu: string | null;
  traditionalKk: string | null;
  traditionalEn: string | null;
}

export function calculateStreamSummary(
  entries: GradeEntryLike[],
  controlForm: SubjectControlForm = 'EXAM'
): StreamGradeSummary {
  const explicitPk1 = entries.find((g) => g.gradeType === 'PK1')?.score ?? null;
  const explicitPk2 = entries.find((g) => g.gradeType === 'PK2')?.score ?? null;
  const explicitExam = entries.find((g) => g.gradeType === 'EXAM')?.score ?? null;

  const pk1 =
    explicitPk1 !== null
      ? round2(clampScore(explicitPk1))
      : calculateCurrentAverage(entries, 1, 7);

  const pk2 =
    explicitPk2 !== null
      ? round2(clampScore(explicitPk2))
      : calculateCurrentAverage(entries, 8, 15);

  const rd =
    pk1 !== null && pk2 !== null ? round2((pk1 + pk2) / 2) : null;

  // TiPO RK rule: if RD < 50, student is automatically not admitted to exam
  const isFullFinalMode =
    controlForm === 'DIFF_CREDIT' || controlForm === 'PRACTICE';
  const admittedToExam = isFullFinalMode
    ? rd === null || rd >= 50
    : rd !== null && rd >= 50;

  let finalScore: number | null = null;
  if (isFullFinalMode && explicitExam !== null) {
    finalScore = round2(clampScore(explicitExam));
  } else if (rd !== null) {
    if (!admittedToExam) {
      // Not admitted -> cannot pass; record RD * 0.6 or 0-49 scale (blocked from exam)
      finalScore = round2(rd * 0.6);
    } else if (explicitExam !== null) {
      finalScore = round2(rd * 0.6 + clampScore(explicitExam) * 0.4);
    }
  }

  if (finalScore === null) {
    return {
      pk1,
      pk2,
      rd,
      admittedToExam,
      exam: explicitExam !== null ? round2(clampScore(explicitExam)) : null,
      finalScore: null,
      letter: null,
      gpa: null,
      traditionalRu: null,
      traditionalKk: null,
      traditionalEn: null,
    };
  }

  const meta = scoreToGradeMeta(finalScore);
  return {
    pk1,
    pk2,
    rd,
    admittedToExam,
    exam: explicitExam !== null ? round2(clampScore(explicitExam)) : null,
    finalScore,
    letter: meta.letter,
    gpa: meta.gpa,
    traditionalRu: meta.traditionalRu,
    traditionalKk: meta.traditionalKk,
    traditionalEn: meta.traditionalEn,
  };
}

export interface GpaCourseItem {
  gpa: number | null;
  credits: number;
}

/**
 * GPA = ∑(DigitalEquivalent_i * Credits_i) / ∑Credits_i
 */
export function calculateCumulativeGpa(courses: GpaCourseItem[]): number {
  let weightedSum = 0;
  let totalCredits = 0;

  for (const c of courses) {
    if (c.gpa !== null && c.credits > 0) {
      weightedSum += c.gpa * c.credits;
      totalCredits += c.credits;
    }
  }

  if (totalCredits === 0) return 0;
  return round2(weightedSum / totalCredits);
}

export interface StreamLockState {
  pk1Closed: boolean;
  pk2Closed: boolean;
  examClosed: boolean;
}

export type GradeLockReason = 'EXPLICIT_LOCK' | 'PERIOD_CLOSED' | 'TIME_EXPIRED' | null;

export function getGradeLockStatus(
  grade: {
    date: Date | string;
    weekNumber: number;
    gradeType: GradeKind;
    isLocked: boolean;
  },
  stream: StreamLockState,
  lockHours = 48,
  now: Date = new Date()
): { locked: boolean; reason: GradeLockReason } {
  if (grade.isLocked) {
    return { locked: true, reason: 'EXPLICIT_LOCK' };
  }

  if (
    (grade.gradeType === 'PK1' && stream.pk1Closed) ||
    (grade.gradeType === 'PK2' && stream.pk2Closed) ||
    (grade.gradeType === 'EXAM' && stream.examClosed) ||
    (grade.gradeType === 'CURRENT' &&
      ((grade.weekNumber <= 7 && stream.pk1Closed) ||
        (grade.weekNumber >= 8 && stream.pk2Closed)))
  ) {
    return { locked: true, reason: 'PERIOD_CLOSED' };
  }

  const gradeDate =
    typeof grade.date === 'string' ? new Date(grade.date) : grade.date;
  const elapsedMs = now.getTime() - gradeDate.getTime();
  if (elapsedMs > lockHours * 60 * 60 * 1000) {
    return { locked: true, reason: 'TIME_EXPIRED' };
  }

  return { locked: false, reason: null };
}

export interface StatementRowCalcInput {
  statementType: 'CREDIT' | 'EXAM';
  roScores: Array<number | null | undefined>;
  /** Whether an extra assessment column (e.g. Coursework / Курсовая работа) applies to THIS statement. */
  extraAssessmentEnabled?: boolean;
  /** Score for the extra assessment column (0–100). `0` is a real score; `null`/`undefined` means missing. */
  extraAssessmentScore?: number | null;
  /** Explicit manual creditScore (Зачёт). If provided, auto-fill does not overwrite it. */
  creditScore?: number | null;
  /** Explicit admissionRating (РД) for EXAM statement. */
  admissionRating?: number | null;
  writtenScore?: number | null;
  oralScore?: number | null;
  examTotalScore?: number | null;
  /** When an already-SUBMITTED/APPROVED statement has coursework newly added, keep existing finalScore until coursework is graded. */
  preserveExistingWhenMissingExtra?: {
    roAvg: number | null;
    creditScore: number | null;
    finalScore: number | null;
    letter: string | null;
    gpa: number | null;
    traditional: string | null;
  } | null;
}

export interface StatementRowCalcOutput {
  roAvg: number | null;
  creditScore: number | null;
  examTotalScore: number | null;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
  traditional: string | null;
  missingExtraAssessment: boolean;
}

/**
 * Single canonical server-side calculation for Credit & Exam statement rows (Б-32).
 * - Without extra assessment (coursework): 100% identical to existing TiPO RK formula.
 * - With extra assessment (coursework):
 *   - No percentages, no double averaging!
 *   - `Сред. = (sum(RO) + courseworkScore) / (count(RO) + 1)`
 *   - `0` counts as `0` (NOT empty).
 *   - Empty (`null`/`undefined`) coursework -> `roAvg`, `finalScore`, `letter` are `null`
 *     (unless `preserveExistingWhenMissingExtra` is supplied for locked SUBMITTED/APPROVED statements).
 *   - If teacher entered manual `creditScore`, it is preserved (not auto-replaced).
 *   - For EXAM-only statements with extra assessment: `Сред.` feeds `effectiveRd` when no separate Credit statement exists,
 *     and exam total (`written`/`oral`) is still weighted `RD * 0.6 + exam * 0.4`.
 */
export function calculateStatementRowScores(
  input: StatementRowCalcInput
): StatementRowCalcOutput {
  const validRos = input.roScores
    .filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v))
    .map((v) => clampScore(v));

  const extraEnabled = Boolean(input.extraAssessmentEnabled);
  const hasExtraScore =
    input.extraAssessmentScore !== null &&
    input.extraAssessmentScore !== undefined &&
    !Number.isNaN(input.extraAssessmentScore);
  const extraVal = hasExtraScore ? clampScore(input.extraAssessmentScore as number) : null;
  const missingExtraAssessment = extraEnabled && !hasExtraScore;

  // Preserve old approved/submitted result until teacher enters coursework score
  if (missingExtraAssessment && input.preserveExistingWhenMissingExtra) {
    const p = input.preserveExistingWhenMissingExtra;
    return {
      roAvg: p.roAvg,
      creditScore: p.creditScore,
      examTotalScore: input.examTotalScore ?? null,
      finalScore: p.finalScore,
      letter: p.letter,
      gpa: p.gpa,
      traditional: p.traditional,
      missingExtraAssessment: true,
    };
  }

  let roAvg: number | null = null;
  let effectiveCreditScore: number | null =
    input.creditScore !== null && input.creditScore !== undefined && !Number.isNaN(input.creditScore)
      ? clampScore(input.creditScore)
      : null;
  let examTotal: number | null =
    input.examTotalScore !== null && input.examTotalScore !== undefined && !Number.isNaN(input.examTotalScore)
      ? clampScore(input.examTotalScore)
      : null;
  let finalScore: number | null = null;

  if (input.statementType === 'EXAM') {
    if (
      input.writtenScore !== null &&
      input.writtenScore !== undefined &&
      input.oralScore !== null &&
      input.oralScore !== undefined
    ) {
      examTotal = round2((clampScore(input.writtenScore) + clampScore(input.oralScore)) / 2);
    } else if (input.writtenScore !== null && input.writtenScore !== undefined) {
      examTotal = round2(clampScore(input.writtenScore));
    } else if (input.oralScore !== null && input.oralScore !== undefined) {
      examTotal = round2(clampScore(input.oralScore));
    } else if (input.writtenScore === null && input.oralScore === null) {
      examTotal = null;
    }

    if (extraEnabled) {
      if (missingExtraAssessment) {
        // Empty coursework -> do not show final score
        return {
          roAvg: null,
          creditScore: effectiveCreditScore,
          examTotalScore: examTotal,
          finalScore: null,
          letter: null,
          gpa: null,
          traditional: null,
          missingExtraAssessment: true,
        };
      }
      // Compute combined admission average from ROs + coursework (or RD + coursework if no ROs)
      if (validRos.length > 0 && extraVal !== null) {
        roAvg = round2((validRos.reduce((a, b) => a + b, 0) + extraVal) / (validRos.length + 1));
      } else if (extraVal !== null) {
        roAvg = round2(extraVal);
      }
    }

    const effectiveRd =
      input.admissionRating !== null && input.admissionRating !== undefined
        ? clampScore(input.admissionRating)
        : roAvg;

    if (effectiveRd !== null && examTotal !== null) {
      finalScore =
        effectiveRd < 50
          ? round2(effectiveRd * 0.6)
          : round2(effectiveRd * 0.6 + examTotal * 0.4);
    } else if (examTotal !== null) {
      finalScore = round2(examTotal);
    } else if (effectiveRd !== null) {
      finalScore = round2(effectiveRd);
    }
  } else {
    // CREDIT statement
    if (extraEnabled) {
      if (missingExtraAssessment) {
        // Empty coursework -> roAvg and finalScore must be empty (null)
        return {
          roAvg: null,
          creditScore: effectiveCreditScore,
          examTotalScore: null,
          finalScore: null,
          letter: null,
          gpa: null,
          traditional: null,
          missingExtraAssessment: true,
        };
      }
      if (extraVal !== null) {
        const allScores = [...validRos, extraVal];
        roAvg = round2(allScores.reduce((a, b) => a + b, 0) / allScores.length);
      }
    } else if (validRos.length > 0) {
      roAvg = round2(validRos.reduce((a, b) => a + b, 0) / validRos.length);
    }

    // Auto-fill creditScore ONLY when teacher did not enter it manually
    if (effectiveCreditScore === null && roAvg !== null) {
      effectiveCreditScore = roAvg;
    }

    if (effectiveCreditScore !== null && roAvg !== null) {
      finalScore = round2(roAvg * 0.6 + effectiveCreditScore * 0.4);
    } else if (effectiveCreditScore !== null) {
      finalScore = round2(effectiveCreditScore);
    } else if (roAvg !== null) {
      finalScore = roAvg;
    }
  }

  const meta = finalScore !== null ? scoreToGradeMeta(finalScore) : null;
  return {
    roAvg,
    creditScore: effectiveCreditScore,
    examTotalScore: examTotal,
    finalScore,
    letter: meta?.letter ?? null,
    gpa: meta?.gpa ?? null,
    traditional: meta?.traditionalRu ?? null,
    missingExtraAssessment,
  };
}
