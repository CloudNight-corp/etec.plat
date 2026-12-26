import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formatPracticeControlLabel,
  formatPracticeDateRange,
  formatPracticeDisplayTitle,
  isMixedPracticeControl,
  mapPracticeControlToForm,
  normalizeGroupLookupKey,
  parsePracticesWorkbookBuffer,
} from '@/lib/practices';

describe('Б-37 Практика группы (practices.ts)', () => {
  it('strictly distinguishes МОПУАТ vs МОПУАТО and МТОРЭ vs МТОРАЭ while ignoring spaces', () => {
    expect(normalizeGroupLookupKey('МОПУАТО 9-25-1')).toBe(
      normalizeGroupLookupKey('МОПУАТО9-25-1')
    );
    expect(normalizeGroupLookupKey('МОПУАТ 9-24-1')).not.toBe(
      normalizeGroupLookupKey('МОПУАТО 9-24-1')
    );
    expect(normalizeGroupLookupKey('МТОРЭ 9-24-1')).not.toBe(
      normalizeGroupLookupKey('МТОРАЭ 9-24-1')
    );
  });

  it('formats Kazakh vs Russian practice display titles and approximate date ranges', () => {
    const kk = formatPracticeDisplayTitle({
      titleKk: 'КМ 8. Өндірістік тәжірибе',
      titleRu: 'ПМ 8. Производственная практика',
      moduleNum: 8,
      kind: 'PRODUCTION',
      roCodesText: '8.2',
      groupLanguage: 'kk',
    });
    expect(kk.title).toBe('КМ 8. Өндірістік тәжірибе');
    expect(kk.moduleCode).toBe('КМ 8');
    expect(kk.roLabel).toBe('ОН 8.2');

    const ru = formatPracticeDisplayTitle({
      titleKk: 'КМ 8. Өндірістік тәжірибе',
      titleRu: 'ПМ 8. Производственная практика',
      moduleNum: 8,
      kind: 'PRODUCTION',
      roCodesText: '8.2',
      groupLanguage: 'ru',
    });
    expect(ru.title).toBe('ПМ 8. Производственная практика');
    expect(ru.moduleCode).toBe('ПМ 8');
    expect(ru.roLabel).toBe('РО 8.2');

    expect(
      formatPracticeDateRange({
        startDate: '18.01.2027',
        endDate: '14.03.2027',
        dateAccuracy: 'конец рассчитан',
      })
    ).toBe('18.01.2027 – 14.03.2027 (примерно)');
  });

  it('detects mixed-per-RO control and formats unspecified control cleanly', () => {
    expect(isMixedPracticeControl('13.1 экзамен, 13.4 зачёт')).toBe(true);
    expect(isMixedPracticeControl('13.1 зачёт, 13.4 зачёт')).toBe(false);
    expect(isMixedPracticeControl('13.1 экзамен, 13.4 экзамен')).toBe(false);
    expect(isMixedPracticeControl('7.3 экзамен')).toBe(false);
    expect(isMixedPracticeControl('зачёт')).toBe(false);
    expect(mapPracticeControlToForm('13.1 зачёт, 13.4 зачёт')).toEqual({
      controlForm: 'DIFF_CREDIT',
      autoStatementAllowed: true,
    });
    expect(mapPracticeControlToForm('13.1 экзамен, 13.4 зачёт')).toEqual({
      controlForm: 'PRACTICE',
      autoStatementAllowed: false,
    });
    expect(formatPracticeControlLabel('', 'ru')).toBe('Не указан');
    expect(formatPracticeControlLabel(null, 'kk')).toBe('Көрсетілмеген');
  });

  it('parses the official Excel file matching all checklist numbers (177 total, 164 prod = 28992h, 13 edu)', async () => {
    const xlsxPath = 'C:\\Users\\grebe\\Downloads\\Telegram Desktop\\Производственная_практика_по_группам.xlsx';
    if (!fs.existsSync(xlsxPath)) return;
    const buf = fs.readFileSync(xlsxPath);
    const parsed = await parsePracticesWorkbookBuffer(buf);

    expect(parsed.practices.length).toBe(177);
    expect(parsed.productionCount).toBe(164);
    expect(parsed.educationalCount).toBe(13);
    expect(parsed.productionHoursSum).toBe(28992);
    expect(parsed.sem1ProductionCount).toBe(69);
    expect(parsed.sem2ProductionCount).toBe(95);

    // Check #4: МВТиИС 9-25-1, production, sem 2 -> 3 cards: КМ 2 (120h), КМ 3 (228h), КМ 4 (96h)
    const mvtiis = parsed.practices.filter(
      (p) => p.groupName === 'МВТиИС 9-25-1' && p.kind === 'PRODUCTION' && p.semester === 2
    );
    expect(mvtiis.map((p) => [p.moduleNum, p.hoursTotal])).toEqual([
      [2, 120],
      [3, 228],
      [4, 96],
    ]);

    // Check #5: МПО 11-25-1 КМ 4 -> ОН 4.3 & 4.4, total 180h (NOT 360h!)
    const mpoKm4 = parsed.practices.find(
      (p) => p.groupName === 'МПО 11-25-1' && p.moduleNum === 4
    );
    expect(mpoKm4?.hoursTotal).toBe(180);
    expect(mpoKm4?.roCodesText).toBe('4.3, 4.4');
    expect(mpoKm4?.outcomes.map((o) => o.roCode)).toEqual(['4.3', '4.4']);
    expect(mpoKm4?.outcomes.every((o) => o.hours === null)).toBe(true);
  });
});
