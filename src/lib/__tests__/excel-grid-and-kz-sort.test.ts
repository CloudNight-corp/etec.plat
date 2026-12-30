import { describe, expect, it } from 'vitest';
import {
  computeDoubleClickFillEndRow,
  computeFillHandleChanges,
  computePastePlan,
  findNextEditableCell,
  parseClipboardTsv,
  parseExcelCellInput,
  serializeRangeToTsv,
} from '../excel-grid-utils';
import { compareKzRu, sortByNameKzRu } from '../kz-sort';
import {
  cleanRupDisplayText,
  resolveOutcomesForStatement,
  type RupOutcomesCatalog,
} from '../rup-outcomes';

describe('Kazakh-Russian unified alphabetical sorting (compareKzRu)', () => {
  it('places Kazakh letters in their exact alphabetical positions alongside Russian Cyrillic', () => {
    const unsorted = [
      'Яковлев А.',
      'Қасымов Б.',
      'Ілиясов Д.',
      'Әбдірахманов Е.',
      'Өтегенов Ж.',
      'Абдуллин И.',
      'Каримов К.',
      'Омаров Н.',
      'Ғалиев С.',
      'Галимов Т.',
      'Ыбраев У.',
    ];
    const sorted = sortByNameKzRu(unsorted, (x) => x);
    expect(sorted).toEqual([
      'Абдуллин И.',
      'Әбдірахманов Е.',
      'Галимов Т.',
      'Ғалиев С.',
      'Каримов К.',
      'Қасымов Б.',
      'Омаров Н.',
      'Өтегенов Ж.',
      'Ыбраев У.',
      'Ілиясов Д.',
      'Яковлев А.',
    ]);
  });

  it('sorts Қ immediately after К and never after Я', () => {
    expect(compareKzRu('Каримов', 'Қасымов')).toBeLessThan(0);
    expect(compareKzRu('Қасымов', 'Латыпов')).toBeLessThan(0);
    expect(compareKzRu('Қасымов', 'Яковлев')).toBeLessThan(0);
  });
});

describe('Excel Grid engine (Stage 1 & Stage 2)', () => {
  it('validates 0..100 without silent clamping, accepts comma as dot, and supports attendance marks', () => {
    expect(parseExcelCellInput('72', { min: 0, max: 100, allowDecimal: false })).toEqual({
      ok: true,
      normalized: '72',
      numValue: 72,
    });
    expect(parseExcelCellInput('105', { min: 0, max: 100, allowDecimal: false }).ok).toBe(false);
    expect(parseExcelCellInput('abc', { min: 0, max: 100, allowDecimal: false }).ok).toBe(false);
    expect(parseExcelCellInput('72,5', { min: 0, max: 100, allowDecimal: false }).ok).toBe(false);
    expect(parseExcelCellInput('72,5', { min: 0, max: 100, allowDecimal: true })).toEqual({
      ok: true,
      normalized: '72.5',
      numValue: 72.5,
    });
    expect(
      parseExcelCellInput('н/у', {
        min: 0,
        max: 100,
        allowedTextValues: ['н/у', 'н/п'],
      })
    ).toEqual({ ok: true, normalized: 'н/у', numValue: null });
  });

  it('fills handle downward repeating values WITHOUT incrementing and skips non-editable cells', () => {
    const grid = [
      ['72', ''],
      ['', ''],
      ['', ''],
      ['', ''],
      ['', ''],
      ['', ''],
      ['', ''],
      ['', ''],
    ];
    const { changes, overwrittenCount } = computeFillHandleChanges({
      sourceRange: { r1: 0, c1: 0, r2: 0, c2: 0 },
      targetRange: { r1: 0, c1: 0, r2: 7, c2: 0 },
      getCellValue: (r, c) => grid[r][c],
      isEditable: (_r, c) => c === 0,
    });
    expect(overwrittenCount).toBe(0);
    expect(changes).toHaveLength(7);
    expect(changes.every((ch) => ch.nextValue === '72')).toBe(true);

    // Multi-cell pattern repeats [72, 85] -> 72, 85, 72, 85
    const patternGrid = [['72'], ['85'], [''], [''], [''], ['']];
    const pat = computeFillHandleChanges({
      sourceRange: { r1: 0, c1: 0, r2: 1, c2: 0 },
      targetRange: { r1: 0, c1: 0, r2: 5, c2: 0 },
      getCellValue: (r, c) => patternGrid[r][c],
      isEditable: () => true,
    });
    expect(pat.changes.map((c) => c.nextValue)).toEqual(['72', '85', '72', '85']);
  });

  it('detects overwritten non-empty cells and skips inactive columns (ОН 2)', () => {
    const grid = [
      ['72', ''],
      ['80', ''],
      ['', ''],
    ];
    const { changes, overwrittenCount } = computeFillHandleChanges({
      sourceRange: { r1: 0, c1: 0, r2: 0, c2: 0 },
      targetRange: { r1: 0, c1: 0, r2: 2, c2: 1 },
      getCellValue: (r, c) => grid[r][c],
      isEditable: (_r, c) => c === 0, // col 1 = inactive ОН 2
    });
    expect(overwrittenCount).toBe(1);
    expect(changes.every((ch) => ch.c === 0)).toBe(true);
  });

  it('double-click fill stops right before the first filled cell', () => {
    const colVals = ['72', '', '', '', '90', '', ''];
    const endRow = computeDoubleClickFillEndRow({
      sourceRange: { r1: 0, c1: 0, r2: 0, c2: 0 },
      rowCount: colVals.length,
      getCellValue: (r) => colVals[r],
      isEditable: () => true,
    });
    expect(endRow).toBe(3);
  });

  it('pastes column from Excel, reports invalid values and overflow rows, and copies back as TSV', () => {
    const tsv = '88\n105\nabc\n72,5\n91\n84\n';
    const matrix = parseClipboardTsv(tsv);
    expect(matrix).toHaveLength(6);

    const grid = Array.from({ length: 5 }, () => ['']);
    const plan = computePastePlan({
      selection: { r1: 0, c1: 0, r2: 0, c2: 0 },
      pastedMatrix: matrix,
      rowCount: 5,
      colCount: 1,
      getCellValue: (r, c) => grid[r][c],
      isEditable: () => true,
      validateCell: (_r, _c, raw) =>
        parseExcelCellInput(raw, { min: 0, max: 100, allowDecimal: false }),
    });

    expect(plan.insertedCount).toBe(2); // 88 and 91
    expect(plan.invalidCells).toHaveLength(3); // 105, abc, 72,5
    expect(plan.overflowRows).toBe(1); // 6th row past 5-student list

    const exported = serializeRangeToTsv(
      { r1: 0, c1: 0, r2: 1, c2: 1 },
      (r, c) => (r === 0 ? ['88', '90'][c] : ['72', '75'][c])
    );
    expect(exported).toBe('88\t90\n72\t75');
  });

  it('arrow navigation skips inactive/read-only columns', () => {
    const nextRight = findNextEditableCell({
      from: { r: 0, c: 0 },
      dr: 0,
      dc: 1,
      rowCount: 3,
      colCount: 5,
      isEditable: (_r, c) => c === 0 || c === 4,
    });
    expect(nextRight).toEqual({ r: 0, c: 4 });
  });
});

describe('RUP Outcome Module Disambiguation & Hyphen Cleanup (Stage 4)', () => {
  const mockCatalog: RupOutcomesCatalog = {
    version: 1,
    updatedAt: '2026-12-25T00:00:00Z',
    plans: [
      {
        id: '2025-2026:mpo-9',
        cohort: '2025-2026',
        isDual: false,
        sheetName: 'МПО 9 кл 4 г',
        label: 'МПО 9 кл (4 года)',
        specialtyCode: '06130100',
        specialtyNameRu: 'Программное обеспечение',
        baseGrade: 9,
        durationYears: 4,
        groupPrefixes: ['МПО', 'КПО'],
        modules: [
          {
            id: 'OOM-2',
            code: 'ООМ 2',
            altCode: 'ЖММ 2',
            kind: 'BASIC',
            num: 2,
            titleRu: 'Применять базовые знания в области информационно-коммуникацион-ных технологий',
            titleKk: 'Ақпараттық-коммуникациялық технологиялар',
            disciplines: ['Информационно-коммуникационные технологии'],
            outcomes: [
              {
                code: 'РО 2.1',
                codeKk: 'ОН 2.1',
                titleRu: 'Владеть основами информационно-коммуникацион-ных технологий',
                titleKk: 'АКТ негіздерін меңгеру',
                disciplines: ['Информационно-коммуникационные технологии'],
              },
            ],
          },
          {
            id: 'PM-2',
            code: 'ПМ 2',
            altCode: 'КМ 2',
            kind: 'PRO',
            num: 2,
            titleRu: 'Установка и настройка операционных систем персонального компьютера',
            titleKk: 'Дербес компьютердің операциялық жүйелерін орнату және баптау',
            disciplines: ['Операционные системы'],
            outcomes: [
              {
                code: 'РО 2.1',
                codeKk: 'ОН 2.1',
                titleRu: 'Устанавливать операционные системы на персональных компьютерах и серверах',
                titleKk: 'Операциялық жүйелерді орнату',
                disciplines: ['Операционные системы'],
              },
            ],
          },
        ],
      },
    ],
  };

  it('binds "ПМ 2, РО 2.1. Операционные системы" (КПО 9-25-2) to ПМ 2 instead of ООМ 2', () => {
    const res = resolveOutcomesForStatement({
      catalog: mockCatalog,
      groupName: 'КПО 9-25-2',
      specialtyCode: '06130100',
      subjectName: 'ПМ 2, РО 2.1. Операционные системы',
    });
    expect(res.module?.code).toBe('ПМ 2');
    expect(res.activeOutcomes[0]?.titleRu).toContain('Устанавливать операционные системы');
  });

  it('disambiguates "РО 2.1. Операционные системы" without explicit ПМ prefix via subject keywords', () => {
    const res = resolveOutcomesForStatement({
      catalog: mockCatalog,
      groupName: 'КПО 9-25-2',
      specialtyCode: '06130100',
      subjectName: 'РО 2.1. Операционные системы',
    });
    expect(res.module?.code).toBe('ПМ 2');
  });

  it('returns AMBIGUOUS instead of guessing when РО 2.1 matches ООМ 2 and ПМ 2 without evidence', () => {
    const res = resolveOutcomesForStatement({
      catalog: mockCatalog,
      groupName: 'КПО 9-25-2',
      specialtyCode: '06130100',
      subjectName: 'РО 2.1',
    });
    expect(res.matchSource).toBe('AMBIGUOUS');
    expect(res.module).toBeNull();
    expect(res.ambiguousModules?.map((m) => m.code)).toEqual(['ООМ 2', 'ПМ 2']);
  });

  it('removes broken line-wrap hyphen from "информационно-коммуникацион-ных"', () => {
    expect(cleanRupDisplayText('Владеть основами информационно-коммуникацион-ных технологий')).toBe(
      'Владеть основами информационно-коммуникационных технологий'
    );
  });
});
