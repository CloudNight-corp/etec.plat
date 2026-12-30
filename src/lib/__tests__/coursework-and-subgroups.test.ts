import { describe, expect, it } from 'vitest';
import { calculateStatementRowScores } from '../grading';
import {
  computeGroupSubgroupSplit,
  DEFAULT_PE_RULE_CONFIG,
  evaluateGroupEligibility,
  isPeSubjectName,
  matchesSubgroupSubject,
  pickSmallestSubgroup,
} from '../subgroups';
import { generateOrder130CreditXlsx } from '../statements-export';
import ExcelJS from 'exceljs';

describe('Б-32: Coursework / Extra Assessment inside existing subject', () => {
  it('Test #6: РО 80, курсовая 70 -> Сред. 75', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80],
      extraAssessmentEnabled: true,
      extraAssessmentScore: 70,
    });
    expect(res.roAvg).toBe(75);
    expect(res.creditScore).toBe(75);
    expect(res.finalScore).toBe(75);
    expect(res.letter).toBe('B-');
  });

  it('Test #7: РО 80 и 90, курсовая 70 -> Сред. 80 (single flat average, NOT double average)', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80, 90],
      extraAssessmentEnabled: true,
      extraAssessmentScore: 70,
    });
    // (80 + 90 + 70) / 3 = 80 (double average would be (85 + 70) / 2 = 77.5!)
    expect(res.roAvg).toBe(80);
    expect(res.finalScore).toBe(80);
    expect(res.letter).toBe('B');
  });

  it('Test #8: РО 80, курсовая 80 -> Сред. 80', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80],
      extraAssessmentEnabled: true,
      extraAssessmentScore: 80,
    });
    expect(res.roAvg).toBe(80);
    expect(res.finalScore).toBe(80);
  });

  it('Test #9: Курсовая пустая -> итога нет (null), missingExtraAssessment = true', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80, 90],
      extraAssessmentEnabled: true,
      extraAssessmentScore: null,
    });
    expect(res.roAvg).toBeNull();
    expect(res.finalScore).toBeNull();
    expect(res.letter).toBeNull();
    expect(res.missingExtraAssessment).toBe(true);
  });

  it('Test #10: Курсовая 0 -> считается как 0, а не как пусто', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80],
      extraAssessmentEnabled: true,
      extraAssessmentScore: 0,
    });
    expect(res.missingExtraAssessment).toBe(false);
    expect(res.roAvg).toBe(40);
    expect(res.finalScore).toBe(40);
    expect(res.letter).toBe('FX');
  });

  it('Test #11: Предмет без курсовой -> итог прежний (80)', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80],
      extraAssessmentEnabled: false,
      extraAssessmentScore: null,
    });
    expect(res.roAvg).toBe(80);
    expect(res.finalScore).toBe(80);
  });

  it('Preserves manual creditScore (Зачёт) without overwriting', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80, 90],
      extraAssessmentEnabled: true,
      extraAssessmentScore: 70,
      creditScore: 95,
    });
    expect(res.roAvg).toBe(80);
    expect(res.creditScore).toBe(95);
    expect(res.finalScore).toBe(86); // 80*0.6 + 95*0.4 = 48 + 38 = 86
  });

  it('Test #12: Экзаменационная ведомость с курсовой -> экзамен считается как раньше', () => {
    const res = calculateStatementRowScores({
      statementType: 'EXAM',
      roScores: [80],
      extraAssessmentEnabled: true,
      extraAssessmentScore: 70,
      writtenScore: 90,
      oralScore: 90,
    });
    expect(res.roAvg).toBe(75);
    expect(res.examTotalScore).toBe(90);
    expect(res.finalScore).toBe(81); // 75*0.6 + 90*0.4 = 45 + 36 = 81
  });

  it('Test #13: Утверждённая ведомость сохраняет старый итог пока курсовая не выставлена', () => {
    const res = calculateStatementRowScores({
      statementType: 'CREDIT',
      roScores: [80],
      extraAssessmentEnabled: true,
      extraAssessmentScore: null,
      preserveExistingWhenMissingExtra: {
        roAvg: 80,
        creditScore: 80,
        finalScore: 80,
        letter: 'B',
        gpa: 3.0,
        traditional: 'Хорошо',
      },
    });
    expect(res.finalScore).toBe(80);
    expect(res.letter).toBe('B');
    expect(res.missingExtraAssessment).toBe(true);
  });

  it('Test #15: Form 130 Excel adds Курсовая column ONLY when courseworkEnabled=true', async () => {
    const baseInput = {
      number: 'ВЗ-2026-999',
      academicYear: '2026-2027',
      subjectCode: 'TEST-1',
      subjectName: 'Уголовно-процессуальное право РК',
      course: 3,
      semester: 1,
      groupName: 'КЮР 9-24-2',
      specialtyText: '04210100 Правоведение',
      teacherName: 'Иванов И. И.',
      examDate: new Date('2026-12-25'),
      hoursTotal: 24,
      rows: [
        {
          index: 1,
          fullName: 'Абдрахманов А.',
          ro1: 80,
          ro2: null,
          ro3: null,
          ro4: null,
          ro5: null,
          courseworkScore: 70,
          roAvg: 75,
          creditScore: 75,
          finalScore: 75,
          letter: 'B-',
          gpa: 2.67,
          traditional: 'Хорошо',
        },
      ],
    };

    const bufNoCw = await generateOrder130CreditXlsx({ ...baseInput, courseworkEnabled: false });
    const wbNoCw = new ExcelJS.Workbook();
    await wbNoCw.xlsx.load(bufNoCw as unknown as Parameters<typeof wbNoCw.xlsx.load>[0]);
    const wsNoCw = wbNoCw.getWorksheet('Зачётная ведомость')!;
    expect(String(wsNoCw.getCell('I15').value)).toContain('Средний балл');

    const bufCw = await generateOrder130CreditXlsx({
      ...baseInput,
      courseworkEnabled: true,
      courseworkHours: 16,
    });
    const wbCw = new ExcelJS.Workbook();
    await wbCw.xlsx.load(bufCw as unknown as Parameters<typeof wbCw.xlsx.load>[0]);
    const wsCw = wbCw.getWorksheet('Зачётная ведомость')!;
    expect(String(wsCw.getCell('I15').value)).toContain('Курсовая');
    expect(String(wsCw.getCell('J15').value)).toContain('Средний балл');
    expect(wsCw.getCell('I17').value).toBe(70);
    expect(wsCw.getCell('J17').value).toBe('75.0');
  });
});

describe('Б-28: Subgroup Splitting Rules (PE & Universal)', () => {
  it('Tests #1-#4: К 29 not split; М 20 not split; М 21 -> 11+10; М 32 -> 16+16; УиА -> UNKNOWN_PREFIX', () => {
    expect(
      evaluateGroupEligibility({ groupName: 'КПО 9-23-2', activeStudentCount: 29, rule: DEFAULT_PE_RULE_CONFIG }).shouldSplit
    ).toBe(false);
    expect(
      evaluateGroupEligibility({ groupName: 'МПО 11-24-1', activeStudentCount: 20, rule: DEFAULT_PE_RULE_CONFIG }).shouldSplit
    ).toBe(false);
    expect(
      evaluateGroupEligibility({ groupName: 'МПО 9-23-3', activeStudentCount: 21, rule: DEFAULT_PE_RULE_CONFIG }).shouldSplit
    ).toBe(true);
    expect(
      evaluateGroupEligibility({ groupName: 'УиА 9-24-2', activeStudentCount: 25, rule: DEFAULT_PE_RULE_CONFIG }).status
    ).toBe('UNKNOWN_PREFIX');

    const s21 = computeGroupSubgroupSplit({
      students: Array.from({ length: 21 }, (_, i) => ({
        id: `s${i}`,
        fullName: `Студент ${String(i + 1).padStart(2, '0')}`,
        status: 'ACTIVE',
        currentSubgroup: 1,
      })),
    });
    expect(s21.parts).toEqual([11, 10]);

    const s32 = computeGroupSubgroupSplit({
      students: Array.from({ length: 32 }, (_, i) => ({
        id: `s${i}`,
        fullName: `Студент ${String(i + 1).padStart(2, '0')}`,
        status: 'ACTIVE',
        currentSubgroup: 1,
      })),
    });
    expect(s32.parts).toEqual([16, 16]);
  });

  it('Tests #5, #6, #11: Exact Kazakh-Russian order, excludes EXPELLED/ACADEMIC_LEAVE, never matches Физика', () => {
    expect(isPeSubjectName('Физическая культура')).toBe(true);
    expect(isPeSubjectName('Дене шынықтыру')).toBe(true);
    expect(isPeSubjectName('Физ. культура')).toBe(true);
    expect(isPeSubjectName('Дене қасиеттерін дамыту және жетілдіру')).toBe(true);
    expect(isPeSubjectName('Развитие и совершенствование физических качеств')).toBe(true);
    expect(isPeSubjectName('Физика')).toBe(false);
    expect(isPeSubjectName('Техническая физика')).toBe(false);

    const res = computeGroupSubgroupSplit({
      students: [
        { id: '1', fullName: 'Бекзат', status: 'ACTIVE', currentSubgroup: 1 },
        { id: '2', fullName: 'Әбді', status: 'ACTIVE', currentSubgroup: 2 },
        { id: '3', fullName: 'Абай', status: 'ACTIVE', currentSubgroup: 2 },
        { id: '4', fullName: 'Қайрат', status: 'ACTIVE', currentSubgroup: 1 },
        { id: '5', fullName: 'Отчисленный', status: 'EXPELLED', currentSubgroup: 1 },
        { id: '6', fullName: 'Академ', status: 'ACADEMIC_LEAVE', currentSubgroup: 2 },
      ],
    });
    expect(res.activeCount).toBe(4);
    expect(res.items.map((x) => x.fullName)).toEqual(['Абай', 'Әбді', 'Бекзат', 'Қайрат']);
    expect(res.items.map((x) => x.nextSubgroup)).toEqual([1, 1, 2, 2]);
  });

  it('Test #8 & #14: New student goes to smaller subgroup; works for English > 24 without copying code', () => {
    // 13 in sub1, 12 in sub2 -> new student goes to 2
    expect(pickSmallestSubgroup([...Array(13).fill(1), ...Array(12).fill(2)], 2)).toBe(2);
    // 12 in sub1, 13 in sub2 -> new student goes to 1
    expect(pickSmallestSubgroup([...Array(12).fill(1), ...Array(13).fill(2)], 2)).toBe(1);

    const engRule = {
      code: 'english-24',
      name: 'Английский язык > 24',
      subjectMatcher: { kind: 'NAME_PATTERNS' as const, patterns: ['английск', 'ағылшын'] },
      groupPrefix: '',
      excludePrefixes: [],
      minStudentsExclusive: 24,
      partsCount: 2,
      sortOrder: 'KZ_RU_ALPHA' as const,
    };
    expect(matchesSubgroupSubject(engRule.subjectMatcher, { nameRu: 'Английский язык' })).toBe(true);
    expect(matchesSubgroupSubject(engRule.subjectMatcher, { nameRu: 'Физическая культура' })).toBe(false);
    expect(evaluateGroupEligibility({ groupName: 'КПО 9-23-2', activeStudentCount: 29, rule: engRule }).shouldSplit).toBe(true);
    expect(evaluateGroupEligibility({ groupName: 'КПО 9-23-1', activeStudentCount: 24, rule: engRule }).shouldSplit).toBe(false);
  });
});
