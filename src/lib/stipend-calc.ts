import type { SpecialCategoryCode } from './contingent-meta';
import { scoreToGrade5 } from './grade-scale';

/**
 * Block Б-41: «Расчёт стипендии»
 * Settings-driven scholarship calculation per Resolution of the Government of RK
 * dated 07.02.2008 № 116 (current edition). All base amounts and markup percentages
 * live in SystemSetting (`stipend_rules_json`) so accounting can confirm/update them without code changes.
 */

export const STIPEND_RULES_SETTING_KEY = 'stipend_rules_json';

export type DisabilityKind = 'UNSPECIFIED' | 'VISION_HEARING' | 'OTHER';

export interface StudentStipendOverride {
  disabilityKind?: DisabilityKind;
  socialDocConfirmed?: boolean;
  excusedRetakeDeadline?: string | null;
  excusedRetakeReason?: string | null;
  manualMarkupDecision?: 'USE_HIGHEST' | 'USE_SOCIAL_ONLY' | 'USE_ACADEMIC_ONLY' | null;
  manualNote?: string | null;
}

export interface StipendRulesConfig {
  /** Whether college accounting has reviewed & confirmed the current rates/rules. */
  confirmedByAccounting: boolean;
  confirmedAt?: string | null;
  confirmedByName?: string | null;
  /** ПП РК № 116 Приложение 1: рабочие квалификации (₸) */
  baseWorkerKzt: number;
  /** ПП РК № 116 Приложение 1: специалисты среднего звена (₸) */
  baseSpecialistKzt: number;
  /** ПП РК № 116 п. 29, Приложение 2: только «5» (+15%) */
  enhancedPercent: number;
  /** ПП РК № 116 п. 15, Приложение 2: сироты и дети без попечения (+30%) */
  orphanPercent: number;
  /** ПП РК № 116 п. 15, Приложение 2: инвалидность по зрению или слуху (+75%) */
  disabilityVisionHearingPercent: number;
  /** Specialty codes classified as working qualifications (43 574 ₸) */
  workerSpecialtyCodes: string[];
  /** Per-student accounting/registrar clarifications (disability kind, excused retake, etc.) */
  studentOverrides: Record<string, StudentStipendOverride>;
}

export const DEFAULT_STIPEND_RULES: StipendRulesConfig = {
  confirmedByAccounting: false,
  confirmedAt: null,
  confirmedByName: null,
  baseWorkerKzt: 43574,
  baseSpecialistKzt: 41896,
  enhancedPercent: 15,
  orphanPercent: 30,
  disabilityVisionHearingPercent: 75,
  workerSpecialtyCodes: ['07161300', '07130700'],
  studentOverrides: {},
};

export function parseStipendRules(raw: string | null | undefined): StipendRulesConfig {
  if (!raw) return { ...DEFAULT_STIPEND_RULES, studentOverrides: {} };
  try {
    const p = JSON.parse(raw) as Partial<StipendRulesConfig>;
    return {
      confirmedByAccounting: Boolean(p.confirmedByAccounting),
      confirmedAt: p.confirmedAt ?? null,
      confirmedByName: p.confirmedByName ?? null,
      baseWorkerKzt: Number(p.baseWorkerKzt) > 0 ? Math.round(Number(p.baseWorkerKzt)) : 43574,
      baseSpecialistKzt: Number(p.baseSpecialistKzt) > 0 ? Math.round(Number(p.baseSpecialistKzt)) : 41896,
      enhancedPercent: Number(p.enhancedPercent) >= 0 ? Number(p.enhancedPercent) : 15,
      orphanPercent: Number(p.orphanPercent) >= 0 ? Number(p.orphanPercent) : 30,
      disabilityVisionHearingPercent:
        Number(p.disabilityVisionHearingPercent) >= 0 ? Number(p.disabilityVisionHearingPercent) : 75,
      workerSpecialtyCodes:
        Array.isArray(p.workerSpecialtyCodes) && p.workerSpecialtyCodes.length > 0
          ? p.workerSpecialtyCodes
          : DEFAULT_STIPEND_RULES.workerSpecialtyCodes,
      studentOverrides: p.studentOverrides || {},
    };
  } catch {
    return { ...DEFAULT_STIPEND_RULES, studentOverrides: {} };
  }
}

export type StipendDecisionCode =
  | 'ENHANCED'
  | 'STANDARD'
  | 'NONE'
  | 'EARLY'
  | 'REVIEW'
  | 'AWAITING_RETAKE';

export interface StudentSubjectScoreInput {
  subjectName: string;
  score: number | null;
  statementNumbers: string[];
}

export interface StudentStipendInput {
  studentId: string;
  fullName: string;
  groupName: string;
  specialtyCode: string;
  specialtyName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  status: 'ACTIVE' | 'ACADEMIC_LEAVE' | 'EXPELLED' | 'GRADUATED';
  academicLeaveReason?: string | null;
  specialCategories: SpecialCategoryCode[];
  previousAmountKzt: number;
  previousTierLabel?: string | null;
  groupReadinessStatus: 'READY' | 'NEEDS_REVIEW' | 'EARLY';
  groupClosedCount: number;
  groupRequiredCount: number;
  subjectScores: StudentSubjectScoreInput[];
  roundFirst?: boolean;
  rules: StipendRulesConfig;
}

export interface StudentStipendDecision {
  studentId: string;
  decision: StipendDecisionCode;
  decisionLabelRu: string;
  preliminaryDecision: 'ENHANCED' | 'STANDARD' | 'NONE' | 'REVIEW' | 'AWAITING_RETAKE';
  preliminaryLabelRu: string;
  why: string;
  legalRef: string;
  baseAmountKzt: number;
  markupPercent: number;
  markupLabel: string | null;
  finalAmountKzt: number;
  count5: number;
  count4: number;
  count3: number;
  count2: number;
  debtsCount: number;
  needsReview: boolean;
  reviewReasons: string[];
  categoryLabel: string;
  previousDisplay: string;
}

export function getBaseStipendForSpecialty(
  specialtyCode: string,
  rules: StipendRulesConfig
): { baseAmountKzt: number; qualificationType: 'WORKER' | 'SPECIALIST' } {
  const clean = (specialtyCode || '').trim();
  const isWorker = rules.workerSpecialtyCodes.some((c) => clean.startsWith(c));
  return isWorker
    ? { baseAmountKzt: rules.baseWorkerKzt, qualificationType: 'WORKER' }
    : { baseAmountKzt: rules.baseSpecialistKzt, qualificationType: 'SPECIALIST' };
}

/**
 * Calculates scholarship eligibility, amount, exact reason ("Почему"), and review flags
 * for a single STATE_GRANT student according to ПП РК № 116.
 */
export function calculateStudentStipend(input: StudentStipendInput): StudentStipendDecision {
  const { rules } = input;
  const override = rules.studentOverrides[input.studentId] || {};
  const { baseAmountKzt } = getBaseStipendForSpecialty(input.specialtyCode, rules);

  const previousDisplay =
    input.previousAmountKzt > 0
      ? `${input.previousAmountKzt.toLocaleString('ru-RU')} ₸${input.previousTierLabel ? ` (${input.previousTierLabel})` : ''}`
      : 'Без стипендии';

  // Build grade counts and exact failure references for "Почему"
  let count5 = 0;
  let count4 = 0;
  let count3 = 0;
  let count2 = 0;
  const lowReasons: string[] = [];

  for (const subj of input.subjectScores) {
    if (subj.score === null || subj.score === undefined) continue;
    const g5 = scoreToGrade5(subj.score, { roundFirst: input.roundFirst !== false });
    if (g5 === 5) count5++;
    else if (g5 === 4) count4++;
    else if (g5 === 3) {
      count3++;
      const ref = subj.statementNumbers.length > 0 ? `, ${subj.statementNumbers.join('/')}` : '';
      lowReasons.push(`«3» по предмету ${subj.subjectName}${ref}`);
    } else if (g5 === 2) {
      count2++;
      const ref = subj.statementNumbers.length > 0 ? `, ${subj.statementNumbers.join('/')}` : '';
      lowReasons.push(`«2» (долг) по предмету ${subj.subjectName}${ref}`);
    }
  }

  const gradedTotal = count5 + count4 + count3 + count2;
  const hasAcademicDebt = count2 > 0;
  const isOrphan =
    input.specialCategories.includes('ORPHAN') || input.specialCategories.includes('ELEVATED_30');
  const isDisability =
    input.specialCategories.includes('DISABILITY') || input.specialCategories.includes('ELEVATED_75');

  const catLabels: string[] = [];
  if (isOrphan) catLabels.push('Сирота / ОБПР (+30%)');
  if (isDisability) {
    const dk = override.disabilityKind || 'UNSPECIFIED';
    catLabels.push(
      dk === 'VISION_HEARING'
        ? 'Инвалидность по зрению/слуху (+75%)'
        : dk === 'OTHER'
        ? 'Инвалидность (иная, без +75%)'
        : 'Инвалидность (уточнить вид!)'
    );
  }
  const categoryLabel = catLabels.join(', ');

  // 1. Academic leave -> REVIEW (п. 24, 32)
  if (input.status === 'ACADEMIC_LEAVE') {
    return {
      studentId: input.studentId,
      decision: 'REVIEW',
      decisionLabelRu: 'Проверить (академ. отпуск)',
      preliminaryDecision: 'REVIEW',
      preliminaryLabelRu: 'Проверить (академ. отпуск)',
      why: `Академический отпуск${input.academicLeaveReason ? `: ${input.academicLeaveReason}` : ''} — требуется проверка права на выплату`,
      legalRef: 'ПП РК № 116, п. 24, 32',
      baseAmountKzt,
      markupPercent: 0,
      markupLabel: null,
      finalAmountKzt: 0,
      count5,
      count4,
      count3,
      count2,
      debtsCount: count2,
      needsReview: true,
      reviewReasons: ['Академический отпуск (п. 24, 32 ПП РК № 116)'],
      categoryLabel,
      previousDisplay,
    };
  }

  // 2. Excused retake individual deadline -> AWAITING_RETAKE (п. 8)
  if (override.excusedRetakeDeadline) {
    return {
      studentId: input.studentId,
      decision: 'AWAITING_RETAKE',
      decisionLabelRu: 'Ждёт пересдачи',
      preliminaryDecision: 'AWAITING_RETAKE',
      preliminaryLabelRu: 'Ждёт пересдачи',
      why: `Индивидуальный срок сдачи до ${override.excusedRetakeDeadline}${override.excusedRetakeReason ? ` (${override.excusedRetakeReason})` : ''}`,
      legalRef: 'ПП РК № 116, п. 8',
      baseAmountKzt,
      markupPercent: 0,
      markupLabel: null,
      finalAmountKzt: 0,
      count5,
      count4,
      count3,
      count2,
      debtsCount: count2,
      needsReview: false,
      reviewReasons: [],
      categoryLabel,
      previousDisplay,
    };
  }

  // Evaluate academic result (used as final when READY, or as preliminary when EARLY)
  const reviewReasons: string[] = [];
  let prelimDecision: StudentStipendDecision['preliminaryDecision'] = 'STANDARD';
  let prelimLabel = 'Обычная';
  let why = 'Все оценки «4» и «5»';
  let legalRef = 'ПП РК № 116, п. 5';
  let markupPercent = 0;
  let markupLabel: string | null = null;
  let finalAmountKzt = baseAmountKzt;

  if (count3 > 0 || count2 > 0) {
    prelimDecision = 'NONE';
    prelimLabel = 'Не назначена';
    why = lowReasons.slice(0, 3).join('; ') + (lowReasons.length > 3 ? ` и ещё ${lowReasons.length - 3}` : '');
    legalRef = 'ПП РК № 116, п. 5';
    finalAmountKzt = 0;
  } else if (gradedTotal === 0) {
    prelimDecision = 'REVIEW';
    prelimLabel = 'Нет оценок';
    why = 'У студента нет утверждённых оценок за семестр';
    legalRef = 'ПП РК № 116, п. 5';
    finalAmountKzt = 0;
    reviewReasons.push('Нет утверждённых оценок за семестр');
  } else {
    const allFive = count5 === gradedTotal && count5 > 0;
    const activeMarkups: Array<{ kind: 'ACADEMIC_15' | 'ORPHAN_30' | 'DISABILITY_75'; pct: number; label: string; ref: string }> = [];

    if (allFive) {
      activeMarkups.push({
        kind: 'ACADEMIC_15',
        pct: rules.enhancedPercent,
        label: `+${rules.enhancedPercent}% (все «5»)`,
        ref: 'п. 29, прил. 2',
      });
    }

    if (isOrphan && !hasAcademicDebt) {
      activeMarkups.push({
        kind: 'ORPHAN_30',
        pct: rules.orphanPercent,
        label: `+${rules.orphanPercent}% (сирота / ОБПР)`,
        ref: 'п. 15, прил. 2',
      });
    }

    if (isDisability && !hasAcademicDebt) {
      const dk = override.disabilityKind || 'UNSPECIFIED';
      if (dk === 'VISION_HEARING') {
        activeMarkups.push({
          kind: 'DISABILITY_75',
          pct: rules.disabilityVisionHearingPercent,
          label: `+${rules.disabilityVisionHearingPercent}% (инвалидность по зрению/слуху)`,
          ref: 'п. 15, прил. 2',
        });
      } else if (dk === 'UNSPECIFIED') {
        reviewReasons.push(
          'Не указан вид инвалидности: надбавка +75% полагается только при инвалидности по зрению или слуху (п. 15 ПП РК № 116)'
        );
      }
    }

    // Rule 2.3: NEVER auto-stack two markups — flag REVIEW unless accounting explicitly chose a rule!
    if (activeMarkups.length >= 2 && !override.manualMarkupDecision) {
      reviewReasons.push(
        `Две надбавки одновременно (${activeMarkups.map((m) => m.label).join(' и ')}) — не складываются автоматически, требуется решение бухгалтерии`
      );
      prelimDecision = 'REVIEW';
      prelimLabel = 'Проверить (2 надбавки)';
      why = reviewReasons.join('; ');
      legalRef = 'ПП РК № 116, п. 15, 29';
      markupPercent = Math.max(...activeMarkups.map((m) => m.pct));
      markupLabel = activeMarkups.map((m) => m.label).join(' / ');
      finalAmountKzt = Math.round(baseAmountKzt * (1 + markupPercent / 100));
    } else if (reviewReasons.length > 0) {
      prelimDecision = 'REVIEW';
      prelimLabel = 'Проверить';
      why = reviewReasons.join('; ');
      legalRef = 'ПП РК № 116, п. 15';
      markupPercent = activeMarkups[0]?.pct || 0;
      markupLabel = activeMarkups[0]?.label || null;
      finalAmountKzt = Math.round(baseAmountKzt * (1 + markupPercent / 100));
    } else if (activeMarkups.length >= 1) {
      const chosen =
        override.manualMarkupDecision === 'USE_ACADEMIC_ONLY'
          ? activeMarkups.find((m) => m.kind === 'ACADEMIC_15') || activeMarkups[0]
          : override.manualMarkupDecision === 'USE_SOCIAL_ONLY'
          ? activeMarkups.find((m) => m.kind !== 'ACADEMIC_15') || activeMarkups[0]
          : activeMarkups.reduce((best, cur) => (cur.pct > best.pct ? cur : best), activeMarkups[0]);

      prelimDecision = chosen.kind === 'ACADEMIC_15' || chosen.pct > 0 ? 'ENHANCED' : 'STANDARD';
      prelimLabel =
        chosen.kind === 'ACADEMIC_15'
          ? 'Повышенная (+15%)'
          : `Соц. надбавка (+${chosen.pct}%)`;
      why =
        chosen.kind === 'ACADEMIC_15'
          ? `Все оценки «5» (${count5} из ${gradedTotal}), надбавка +${chosen.pct}%`
          : `Оценки «4» и «5» (${count5} пят., ${count4} четв.), ${chosen.label}`;
      legalRef = `ПП РК № 116, ${chosen.ref}`;
      markupPercent = chosen.pct;
      markupLabel = chosen.label;
      finalAmountKzt = Math.round(baseAmountKzt * (1 + chosen.pct / 100));
    } else {
      prelimDecision = 'STANDARD';
      prelimLabel = 'Обычная';
      why = `Только «4» и «5» (${count5} пят., ${count4} четв.)`;
      legalRef = 'ПП РК № 116, п. 5';
      finalAmountKzt = baseAmountKzt;
    }
  }

  // Rule 1.1: If group is EARLY, NEVER show final stipend decision as authoritative!
  if (input.groupReadinessStatus === 'EARLY') {
    return {
      studentId: input.studentId,
      decision: 'EARLY',
      decisionLabelRu: `Рано: закрыто ${input.groupClosedCount} из ${input.groupRequiredCount}`,
      preliminaryDecision: prelimDecision,
      preliminaryLabelRu: prelimLabel,
      why,
      legalRef,
      baseAmountKzt,
      markupPercent,
      markupLabel,
      finalAmountKzt,
      count5,
      count4,
      count3,
      count2,
      debtsCount: count2,
      needsReview: reviewReasons.length > 0,
      reviewReasons,
      categoryLabel,
      previousDisplay,
    };
  }

  return {
    studentId: input.studentId,
    decision: prelimDecision,
    decisionLabelRu: prelimLabel,
    preliminaryDecision: prelimDecision,
    preliminaryLabelRu: prelimLabel,
    why,
    legalRef,
    baseAmountKzt,
    markupPercent,
    markupLabel,
    finalAmountKzt,
    count5,
    count4,
    count3,
    count2,
    debtsCount: count2,
    needsReview: prelimDecision === 'REVIEW' || reviewReasons.length > 0,
    reviewReasons,
    categoryLabel,
    previousDisplay,
  };
}

export interface ContingentStipendAnomaly {
  kind: 'ELEVATED_15_NO_MARKUP' | 'AMOUNT_41897' | 'ELEVATED_75_MISMATCH';
  studentId: string;
  groupName: string;
  fullName: string;
  currentAmountKzt: number;
  expectedBaseKzt: number;
  expectedAmountKzt: number;
  tierLabel: string;
  explanation: string;
}

/**
 * Section 2.4 read-only audit of stipend amounts currently stored in student contingent.
 * Never modifies records automatically; surfaces exact calculation for college approval.
 */
export function auditContingentStipendAnomalies(
  students: Array<{
    id: string;
    groupName: string;
    fullName: string;
    specialtyCode: string;
    scholarshipAmount: number;
    specialCategories: SpecialCategoryCode[];
    stipendTier?: string;
  }>,
  rules: StipendRulesConfig = DEFAULT_STIPEND_RULES
): ContingentStipendAnomaly[] {
  const anomalies: ContingentStipendAnomaly[] = [];
  for (const st of students) {
    const amt = st.scholarshipAmount || 0;
    const tier = st.stipendTier || '';
    const { baseAmountKzt } = getBaseStipendForSpecialty(st.specialtyCode, rules);

    if (st.specialCategories.includes('ELEVATED_15') || /15%\s*ПОВЫШ/i.test(tier)) {
      const expected = Math.round(baseAmountKzt * (1 + rules.enhancedPercent / 100));
      if (amt === rules.baseSpecialistKzt || amt === 41897 || amt === rules.baseWorkerKzt || amt < expected - 100) {
        anomalies.push({
          kind: 'ELEVATED_15_NO_MARKUP',
          studentId: st.id,
          groupName: st.groupName,
          fullName: st.fullName,
          currentAmountKzt: amt,
          expectedBaseKzt: baseAmountKzt,
          expectedAmountKzt: expected,
          tierLabel: tier || '15% ПОВЫШ',
          explanation: `Стоит «15% ПОВЫШ», но сумма ${amt.toLocaleString('ru-RU')} ₸ без надбавки (должно быть ${expected.toLocaleString('ru-RU')} ₸)`,
        });
      }
    }

    if (amt === 41897) {
      anomalies.push({
        kind: 'AMOUNT_41897',
        studentId: st.id,
        groupName: st.groupName,
        fullName: st.fullName,
        currentAmountKzt: amt,
        expectedBaseKzt: rules.baseSpecialistKzt,
        expectedAmountKzt: rules.baseSpecialistKzt,
        tierLabel: tier || 'Обычная',
        explanation: `Записано 41 897 ₸ вместо официальной базы ${rules.baseSpecialistKzt.toLocaleString('ru-RU')} ₸ (+1 ₸ ошибка округления)`,
      });
    }

    if (st.specialCategories.includes('ELEVATED_75') || /75%/i.test(tier)) {
      const expected = Math.round(baseAmountKzt * (1 + rules.disabilityVisionHearingPercent / 100));
      if (Math.abs(amt - expected) > 50) {
        anomalies.push({
          kind: 'ELEVATED_75_MISMATCH',
          studentId: st.id,
          groupName: st.groupName,
          fullName: st.fullName,
          currentAmountKzt: amt,
          expectedBaseKzt: baseAmountKzt,
          expectedAmountKzt: expected,
          tierLabel: tier || '75% ПОВЫШ',
          explanation: `Стоит 75%, сумма ${amt.toLocaleString('ru-RU')} ₸ не сходится с расчётом ${baseAmountKzt.toLocaleString('ru-RU')} × 1.75 = ${expected.toLocaleString('ru-RU')} ₸`,
        });
      }
    }
  }
  return anomalies;
}
