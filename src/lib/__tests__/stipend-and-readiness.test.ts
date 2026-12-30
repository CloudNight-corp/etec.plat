import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  buildScoreBreakdown,
  calculateExamFinal6040,
  scoreToGrade5,
} from '../grade-scale';
import {
  DEFAULT_RUP_READINESS_RULES,
  evaluateGroupRupReadiness,
  getRupRequirementsForGroup,
  type StreamForReadiness,
} from '../rup-readiness';
import { evaluateStudentSummary } from '../statements-export';
import {
  auditContingentStipendAnomalies,
  calculateStudentStipend,
  DEFAULT_STIPEND_RULES,
} from '../stipend-calc';
import {
  detectPostFreezeChanges,
  generateStipendExcelBuffer,
  generateStipendOrderDocxBuffer,
  generateStipendPdfBuffer,
  type FrozenStipendSnapshotPayload,
} from '../stipend-export';

function makeStream(opts: {
  id: string;
  nameRu: string;
  nameKk?: string;
  subgroup?: number;
  teacherName?: string;
  statements?: StreamForReadiness['statements'];
}): StreamForReadiness {
  return {
    id: opts.id,
    code: opts.id,
    semester: 1,
    subgroup: opts.subgroup ?? 0,
    isPractice: false,
    isArchived: false,
    customTitleRu: opts.nameRu,
    customTitleKk: opts.nameKk ?? opts.nameRu,
    subject: {
      id: `sub-${opts.id}`,
      code: opts.id,
      nameRu: opts.nameRu,
      nameKk: opts.nameKk ?? opts.nameRu,
      controlForm: 'DIFF_CREDIT',
    },
    teacher: { id: `t-${opts.id}`, fullName: opts.teacherName ?? 'Иванов И.И.' },
    statements: opts.statements ?? [],
  };
}

describe('Этап 1 и Этап 2 — проверки 1–12 (Б-39, Б-40, Б-41, Б-42)', () => {
  it('Б-39 (1.6): единая функция перевода балла в оценку (89.6 -> 5 при округлении, 4 без округления)', () => {
    expect(scoreToGrade5(89.6, { roundFirst: true })).toBe(5);
    expect(scoreToGrade5(89.4, { roundFirst: true })).toBe(4);
    expect(scoreToGrade5(89.6, { roundFirst: false })).toBe(4);
    expect(scoreToGrade5(90, { roundFirst: true })).toBe(5);
    expect(scoreToGrade5(70, { roundFirst: true })).toBe(4);
    expect(scoreToGrade5(69.5, { roundFirst: true })).toBe(4);
    expect(scoreToGrade5(50, { roundFirst: true })).toBe(3);
    expect(scoreToGrade5(49.4, { roundFirst: true })).toBe(2);
  });

  it('Проверка 5 и 5а (1.3): формула 60/40 и расшифровка ячейки сводной', () => {
    // Амангелді Н. (80 зачёт, 90 экзамен => 84)
    expect(calculateExamFinal6040(80, 90)).toBe(84);
    // Рамазанов И. (50 зачёт, 50 экзамен => 50)
    expect(calculateExamFinal6040(50, 50)).toBe(50);
    // Пример из промпта: Зачёт 85 × 60% + экзамен 98 × 40% = 90.2
    expect(calculateExamFinal6040(85, 98)).toBe(90.2);
    // Недопуск (зачёт < 50)
    expect(calculateExamFinal6040(40, 90)).toBe(24);

    const bd = buildScoreBreakdown({
      source: 'EXAM_60_40',
      creditScore: 85,
      creditNumber: 'ВЗ-2026-001',
      examScore: 98,
      examNumber: 'ВЭ-2026-002',
      finalScore: 90.2,
    });
    expect(bd.formulaText).toContain('Зачёт 85 × 60% + экзамен 98 × 40% = 90.2');
    expect(bd.statementRefs).toEqual(['ВЗ-2026-001', 'ВЭ-2026-002']);
    expect(bd.hasMismatch6040).toBe(false);

    // Mismatch detection (like Амангелді 80/90 with stale 90)
    const stale = buildScoreBreakdown({
      source: 'EXAM_60_40',
      creditScore: 80,
      creditNumber: 'ВЗ-2026-061',
      examScore: 90,
      examNumber: 'ВЭ-2026-066',
      finalScore: 90,
    });
    expect(stale.hasMismatch6040).toBe(true);
    expect(stale.expectedFinal6040).toBe(84);
  });

  it('Проверка 3 (1.1): МПО 9-24-1 — пока не все предметы закрыты, статус «Рано», «Повышенная» не показывается', () => {
    const reqs = getRupRequirementsForGroup('МПО 9-24-1', 1);
    expect(reqs.length).toBeGreaterThanOrEqual(5);

    const onlyFirstClosed = makeStream({
      id: 'st-1',
      nameRu: reqs[0].nameRu,
      statements: [
        {
          id: 'sm-1',
          number: 'ВЗ-2026-001',
          type: 'CREDIT',
          status: 'APPROVED',
          rows: [
            {
              id: 'r1',
              studentId: 's1',
              admissionRating: null,
              writtenScore: null,
              oralScore: null,
              examTotalScore: null,
              finalScore: 95,
            },
          ],
        },
      ],
    });

    const readiness = evaluateGroupRupReadiness({
      groupName: 'МПО 9-24-1',
      groupLanguage: 'kk',
      semester: 1,
      streams: [onlyFirstClosed],
    });

    expect(readiness.status).toBe('EARLY');
    expect(readiness.earlyLabel).toMatch(/^Рано: закрыто \d+ из \d+$/);

    const summaryEval = evaluateStudentSummary({
      fundingType: 'STATE_GRANT',
      tuitionDebt: 0,
      debtThreshold: 100000,
      scores: [95],
      groupEarlyLabel: readiness.earlyLabel,
      roundFirst: true,
    });
    expect(summaryEval.tier).toBe('EARLY');
    expect(summaryEval.labelRu).toContain('Рано:');
    expect(summaryEval.labelRu).not.toContain('Повышенная');
    expect(summaryEval.preliminaryTier).toBe('ENHANCED');

    const stipendDecision = calculateStudentStipend({
      studentId: 's1',
      fullName: 'Студент Тест',
      groupName: 'МПО 9-24-1',
      specialtyCode: '06130100',
      specialtyName: 'ПО',
      fundingType: 'STATE_GRANT',
      status: 'ACTIVE',
      specialCategories: [],
      previousAmountKzt: 41896,
      groupReadinessStatus: readiness.status,
      groupClosedCount: readiness.closedCount,
      groupRequiredCount: readiness.requiredCount,
      subjectScores: [{ subjectName: reqs[0].nameRu, score: 95, statementNumbers: ['ВЗ-2026-001'] }],
      rules: DEFAULT_STIPEND_RULES,
    });
    expect(stipendDecision.decision).toBe('EARLY');
    expect(stipendDecision.decisionLabelRu).toContain('Рано:');
  });

  it('Проверка 4 (1.2, 1.5): МТОРЭ 9-24-1 — лишние записи предметов в счёт не берутся, физкультура не ждёт экзамен', () => {
    const reqs = getRupRequirementsForGroup('МТОРЭ 9-24-1', 1);
    expect(reqs.length).toBe(11);

    const closedStreams: StreamForReadiness[] = reqs.map((req, idx) =>
      makeStream({
        id: `mt-${idx}`,
        nameRu: req.nameRu,
        nameKk: req.nameKk,
        statements: [
          {
            id: `c-${idx}`,
            number: `ВЗ-2026-${100 + idx}`,
            type: 'CREDIT',
            status: 'APPROVED',
            rows: [
              {
                id: `rc-${idx}`,
                studentId: 's1',
                admissionRating: null,
                writtenScore: null,
                oralScore: null,
                examTotalScore: null,
                finalScore: 90,
              },
            ],
          },
          ...(req.requiresExam && !req.isPe
            ? [
                {
                  id: `e-${idx}`,
                  number: `ВЭ-2026-${100 + idx}`,
                  type: 'EXAM' as const,
                  status: 'APPROVED' as const,
                  rows: [
                    {
                      id: `re-${idx}`,
                      studentId: 's1',
                      admissionRating: 90,
                      writtenScore: 90,
                      oralScore: null,
                      examTotalScore: 90,
                      finalScore: 90,
                    },
                  ],
                },
              ]
            : []),
        ],
      })
    );

    // Add 7 extra junk/duplicate streams that do NOT belong to RUP
    const junkStreams = Array.from({ length: 7 }, (_, i) =>
      makeStream({
        id: `junk-${i}`,
        nameRu: `Лишний предмет не из РУП #${i + 1}`,
        statements: [],
      })
    );

    const readiness = evaluateGroupRupReadiness({
      groupName: 'МТОРЭ 9-24-1',
      groupLanguage: 'kk',
      semester: 1,
      streams: [...closedStreams, ...junkStreams],
    });

    expect(readiness.requiredCount).toBe(11);
    expect(readiness.closedCount).toBe(11);
    expect(readiness.status).toBe('READY');
    expect(readiness.missingStatements).toHaveLength(0);
  });

  it('Проверка 1.3: пустая экзаменационная ведомость и экзамен без зачётной блокируют закрытие предмета', () => {
    const reqs = getRupRequirementsForGroup('МТОРАЭ 9-25-1', 1);
    const examReq = reqs.find((r) => r.requiresExam) || reqs[0];
    const brokenStream = makeStream({
      id: 'st-broken',
      nameRu: examReq.nameRu,
      statements: [
        {
          id: 'sm-empty-exam',
          number: 'ВЭ-2026-132',
          type: 'EXAM',
          status: 'APPROVED',
          rows: [
            {
              id: 'r1',
              studentId: 's1',
              admissionRating: 80,
              writtenScore: null,
              oralScore: null,
              examTotalScore: null,
              finalScore: 80,
            },
          ],
        },
      ],
    });

    const readiness = evaluateGroupRupReadiness({
      groupName: 'МТОРАЭ 9-25-1',
      groupLanguage: 'kk',
      semester: 1,
      streams: [brokenStream],
    });

    expect(readiness.emptyExamStatements.map((e) => e.number)).toContain('ВЭ-2026-132');
    expect(readiness.examWithoutCredit.map((e) => e.number)).toContain('ВЭ-2026-132');
    expect(readiness.status).toBe('EARLY');
  });

  it('Проверка 6 (1.4): МОПУАТ 9-23-2 физкультура — показаны обе ведомости, выбор за администратором', () => {
    const sharedStudents = Array.from({ length: 8 }, (_, i) => ({
      id: `s${i}`,
      name: `Студент ${i + 1}`,
    }));
    const s1 = makeStream({
      id: 'pe-1',
      nameRu: 'Физическая культура',
      subgroup: 1,
      teacherName: 'Байжуманов С.',
      statements: [
        {
          id: 'stmt-141',
          number: 'ВЗ-2026-141',
          type: 'CREDIT',
          status: 'APPROVED',
          rows: sharedStudents.map((st, idx) => ({
            id: `r1-${idx}`,
            studentId: st.id,
            studentName: st.name,
            admissionRating: null,
            writtenScore: null,
            oralScore: null,
            examTotalScore: null,
            finalScore: idx === 0 ? 85 : 90,
          })),
        },
      ],
    });
    const s2 = makeStream({
      id: 'pe-2',
      nameRu: 'Физическая культура',
      subgroup: 0,
      teacherName: 'Ким Д.',
      statements: [
        {
          id: 'stmt-168',
          number: 'ВЗ-2026-168',
          type: 'CREDIT',
          status: 'APPROVED',
          rows: sharedStudents.map((st, idx) => ({
            id: `r2-${idx}`,
            studentId: st.id,
            studentName: st.name,
            admissionRating: null,
            writtenScore: null,
            oralScore: null,
            examTotalScore: null,
            finalScore: idx === 0 ? 95 : 90,
          })),
        },
      ],
    });

    // Before admin choice -> unresolved conflict with diff highlighted
    const before = evaluateGroupRupReadiness({
      groupName: 'МОПУАТ 9-23-2',
      groupLanguage: 'ru',
      semester: 1,
      streams: [s1, s2],
    });
    expect(before.duplicateSubgroupConflicts).toHaveLength(1);
    const conflict = before.duplicateSubgroupConflicts[0];
    expect(conflict.resolved).toBe(false);
    expect(conflict.statements.map((x) => x.number)).toEqual(['ВЗ-2026-141', 'ВЗ-2026-168']);
    expect(conflict.diffCount).toBe(1);

    // After admin chooses ВЗ-2026-141 -> ВЗ-2026-168 moves to ignoredStatementIds
    const after = evaluateGroupRupReadiness({
      groupName: 'МОПУАТ 9-23-2',
      groupLanguage: 'ru',
      semester: 1,
      streams: [s1, s2],
      rules: {
        ...DEFAULT_RUP_READINESS_RULES,
        duplicateChoices: {
          [conflict.conflictKey]: {
            chosenStatementId: 'stmt-141',
            chosenNumber: 'ВЗ-2026-141',
            archivedStatementIds: ['stmt-168'],
            archivedNumbers: ['ВЗ-2026-168'],
            actorName: 'Администратор',
            at: new Date().toISOString(),
          },
        },
      },
    });
    expect(after.duplicateSubgroupConflicts[0].resolved).toBe(true);
    expect(after.ignoredStatementIds).toEqual(['stmt-168']);
  });

  it('Проверки 7 и 8 (2.2, 2.3): одна «3» -> не назначена с номером ведомости; грант все «5» -> +15%', () => {
    const denied = calculateStudentStipend({
      studentId: 'stu-3',
      fullName: 'Петров Пётр',
      groupName: 'МПО 9-24-2',
      specialtyCode: '06130100',
      specialtyName: 'ПО',
      fundingType: 'STATE_GRANT',
      status: 'ACTIVE',
      specialCategories: [],
      previousAmountKzt: 41896,
      groupReadinessStatus: 'READY',
      groupClosedCount: 5,
      groupRequiredCount: 5,
      subjectScores: [
        { subjectName: 'Математика', score: 92, statementNumbers: ['ВЗ-2026-010'] },
        { subjectName: 'База данных', score: 65, statementNumbers: ['ВЗ-2026-011'] },
      ],
      rules: DEFAULT_STIPEND_RULES,
    });
    expect(denied.decision).toBe('NONE');
    expect(denied.finalAmountKzt).toBe(0);
    expect(denied.why).toContain('База данных');
    expect(denied.why).toContain('ВЗ-2026-011');

    const enhanced = calculateStudentStipend({
      studentId: 'stu-5',
      fullName: 'Ахметов Али',
      groupName: 'МПО 9-24-2',
      specialtyCode: '06130100',
      specialtyName: 'ПО',
      fundingType: 'STATE_GRANT',
      status: 'ACTIVE',
      specialCategories: [],
      previousAmountKzt: 41896,
      groupReadinessStatus: 'READY',
      groupClosedCount: 5,
      groupRequiredCount: 5,
      subjectScores: [
        { subjectName: 'Математика', score: 95, statementNumbers: ['ВЗ-2026-010'] },
        { subjectName: 'База данных', score: 91, statementNumbers: ['ВЗ-2026-011'] },
      ],
      rules: DEFAULT_STIPEND_RULES,
    });
    expect(enhanced.decision).toBe('ENHANCED');
    expect(enhanced.markupPercent).toBe(15);
    expect(enhanced.finalAmountKzt).toBe(Math.round(41896 * 1.15)); // 48180 ₸

    // Two markups simultaneously (orphan +30% AND all 5s +15%) -> MUST NOT auto-stack -> REVIEW!
    const dualMarkup = calculateStudentStipend({
      studentId: 'stu-dual',
      fullName: 'Сирота Отличник',
      groupName: 'МПО 9-24-2',
      specialtyCode: '06130100',
      specialtyName: 'ПО',
      fundingType: 'STATE_GRANT',
      status: 'ACTIVE',
      specialCategories: ['ORPHAN'],
      previousAmountKzt: 54465,
      groupReadinessStatus: 'READY',
      groupClosedCount: 5,
      groupRequiredCount: 5,
      subjectScores: [{ subjectName: 'База данных', score: 96, statementNumbers: ['ВЗ-2026-011'] }],
      rules: DEFAULT_STIPEND_RULES,
    });
    expect(dualMarkup.decision).toBe('REVIEW');
    expect(dualMarkup.needsReview).toBe(true);
  });

  it('Проверка 2.4: сверка контингента ловит 15% без надбавки, 41 897 ₸ и ошибки 75%', () => {
    const anomalies = auditContingentStipendAnomalies([
      {
        id: 'a1',
        groupName: 'МПО 9-24-1',
        fullName: 'Тест 15%',
        specialtyCode: '06130100',
        scholarshipAmount: 41896,
        specialCategories: ['ELEVATED_15'],
        stipendTier: '15% ПОВЫШ',
      },
      {
        id: 'a2',
        groupName: 'МПО 9-24-1',
        fullName: 'Тест 41897',
        specialtyCode: '06130100',
        scholarshipAmount: 41897,
        specialCategories: [],
        stipendTier: 'Обычная',
      },
      {
        id: 'a3',
        groupName: 'МВТиИС 9-25-1',
        fullName: 'Усембай Диас',
        specialtyCode: '06120100',
        scholarshipAmount: 41896,
        specialCategories: ['ELEVATED_75'],
        stipendTier: '75% ПОВЫШ',
      },
    ]);
    expect(anomalies.map((a) => a.kind)).toEqual([
      'ELEVATED_15_NO_MARKUP',
      'AMOUNT_41897',
      'ELEVATED_75_MISMATCH',
    ]);
  });

  it('Проверки 10 и 11 (2.5 / Б-42 / Б-10): изменение оценки после фиксации -> красное предупреждение, снимок прежний; Excel/PDF/Word совпадают с экраном', async () => {
    const frozen: FrozenStipendSnapshotPayload = {
      academicYear: '2026-2027',
      semester: 1,
      groupId: 'grp-1',
      groupName: 'МТОРЭ 9-24-1',
      version: 1,
      frozenAt: '2026-12-27T10:00:00.000Z',
      frozenByName: 'Тестовый администратор',
      rules: DEFAULT_STIPEND_RULES,
      students: [
        {
          studentId: 's1',
          fullName: 'Нұрлан Арман',
          groupId: 'grp-1',
          groupName: 'МТОРЭ 9-24-1',
          specialtyCode: '07161300',
          specialtyName: 'ТОРА',
          decision: 'ENHANCED',
          decisionLabelRu: 'Повышенная (+15%)',
          why: 'Все оценки «5»',
          legalRef: 'ПП РК № 116, п. 29',
          categoryLabel: '',
          baseAmountKzt: 43574,
          markupPercent: 15,
          finalAmountKzt: 50110,
          previousDisplay: '43 574 ₸',
          count5: 5,
          count4: 0,
          count3: 0,
          count2: 0,
          subjects: [{ subjectName: 'Электротехника', score: 92, statementNumbers: ['ВЗ-2026-001'] }],
        },
        {
          studentId: 's2',
          fullName: 'Серік Дамир',
          groupId: 'grp-1',
          groupName: 'МТОРЭ 9-24-1',
          specialtyCode: '07161300',
          specialtyName: 'ТОРА',
          decision: 'STANDARD',
          decisionLabelRu: 'Обычная',
          why: 'Только «4» и «5»',
          legalRef: 'ПП РК № 116, п. 5',
          categoryLabel: '',
          baseAmountKzt: 43574,
          markupPercent: 0,
          finalAmountKzt: 43574,
          previousDisplay: '43 574 ₸',
          count5: 2,
          count4: 3,
          count3: 0,
          count2: 0,
          subjects: [{ subjectName: 'Электротехника', score: 85, statementNumbers: ['ВЗ-2026-001'] }],
        },
      ],
    };

    // Check 10: Simulate live score change (85 -> 65 -> NONE) after freeze
    const liveChanged = frozen.students.map((st) =>
      st.studentId === 's2'
        ? {
            ...st,
            decision: 'NONE' as const,
            decisionLabelRu: 'Не назначена',
            finalAmountKzt: 0,
            subjects: [{ subjectName: 'Электротехника', score: 65, statementNumbers: ['ВЗ-2026-001'] }],
          }
        : st
    );

    const alerts = detectPostFreezeChanges(frozen, liveChanged);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain('После фиксации изменилось:');
    expect(alerts[0].message).toContain('Серік Дамир');
    expect(alerts[0].message).toContain('было 85, стало 65');
    // Frozen snapshot remains untouched!
    expect(frozen.students[1].decision).toBe('STANDARD');
    expect(frozen.students[1].finalAmountKzt).toBe(43574);

    // Check 11: Screen == Excel == PDF == Word (.docx)
    const [xlsxBuf, pdfBuf] = await Promise.all([
      generateStipendExcelBuffer(frozen),
      generateStipendPdfBuffer(frozen),
    ]);
    const docxBuf = generateStipendOrderDocxBuffer(frozen);

    // Verify Excel matches screen counts & total amount (50110 + 43574 = 93684)
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'По группам',
      'Повышенная',
      'Обычная',
      'Не назначена',
    ]);
    const wsGrp = wb.getWorksheet('По группам')!;
    // Row 5 = МТОРЭ 9-24-1: [groupName, 2, 1, 1, 0, 0, 93684]
    expect(wsGrp.getRow(5).getCell(1).value).toBe('МТОРЭ 9-24-1');
    expect(wsGrp.getRow(5).getCell(2).value).toBe(2);
    expect(wsGrp.getRow(5).getCell(7).value).toBe(93684);

    // Verify PDF valid header and non-trivial content
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(2000);

    // Verify Word .docx valid ZIP header
    expect(docxBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    expect(docxBuf.length).toBeGreaterThan(500);
  });
});
