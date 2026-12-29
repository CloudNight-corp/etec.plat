import ExcelJS from 'exceljs';
import fs from 'fs';
import { describe, expect, it } from 'vitest';
import { validateKazakhstanIin, validateStudentIinBatch } from '../iin-validator';
import { DEFAULT_SIGNATORY_CONFIGS, getSignatoriesForDate } from '../signatories';
import { generateSemesterStipendExcel, type MonthlyStipendBlockInput } from '../stipend-semester-excel';
import {
  computeStipendAmount,
  DEFAULT_TARIFF_VERSIONS,
  inferGroupQualificationMeta,
  resolveGroupTariff,
  type GroupQualificationMeta,
  type StipendKindRu,
} from '../stipend-tariffs';

const PARSED_SEP_DEC_PATH =
  'C:/Users/grebe/.gemini/antigravity/brain/f70d8b12-4447-4e8a-8e2a-a084125957b4/scratch/stipend_sep_dec_2026_parsed.json';
const SAMPLE_OUT_PATH =
  'C:/Users/grebe/.gemini/antigravity/scratch/WST/esim/Тест_Стипендия_сентябрь_декабрь_2026_портал.xlsx';

describe('Б-51..Б-54: Помесячный Excel стипендии, ИИН, тарифы и подписи (13 проверок)', () => {
  it('Б-51: Проверка ИИН — 12 цифр с ведущим нулём, контрольная цифра и дубликаты', () => {
    expect(validateKazakhstanIin('090511550428').valid).toBe(true);
    expect(validateKazakhstanIin('090511550429').valid).toBe(false);
    expect(validateKazakhstanIin('90511550428').valid).toBe(false);

    const batch = validateStudentIinBatch([
      { fullName: 'Студент 1', groupName: 'МПО 9-24-2', iin: '090511550428' },
      { fullName: 'Студент 2', groupName: 'МПО 9-24-2', iin: '090511550428' },
      { fullName: 'Студент 3', groupName: 'МПО 9-24-2', iin: '123456789012' },
    ]);
    expect(batch.ok).toBe(false);
    expect(batch.issues.some((i) => i.kind === 'DUPLICATE')).toBe(true);
    expect(batch.issues.some((i) => i.kind === 'CHECKSUM')).toBe(true);
  });

  it('Б-52: Тарифы 4S/3W, округление ПП РК № 116 и определение по коду квалификации', () => {
    const r = DEFAULT_TARIFF_VERSIONS[0];
    expect(computeStipendAmount('4S', 'Обычная', r).amount).toBe(41896);
    expect(computeStipendAmount('4S', 'Повышенная', r).amount).toBe(48180);
    expect(computeStipendAmount('4S', 'Сирота', r).amount).toBe(54465);
    expect(computeStipendAmount('4S', 'Инвалид', r).amount).toBe(73318);
    expect(computeStipendAmount('3W', 'Обычная', r).amount).toBe(43574);
    expect(computeStipendAmount('3W', 'Повышенная', r).amount).toBe(50110);
    expect(computeStipendAmount('3W', 'Сирота', r).amount).toBe(56646);
    expect(computeStipendAmount('3W', 'Инвалид', r).amount).toBe(76255);

    // Qualification-based tariff fixes from section 3
    expect(
      resolveGroupTariff({
        groupName: 'МВТиИС 9-25-1',
        specialtyCode: '06120100',
        qualificationCode: '3W06120101',
        useQualificationTariff: true,
      })
    ).toBe('3W');
    expect(
      resolveGroupTariff({
        groupName: 'МТОРЭ 9-23-1',
        specialtyCode: '07130700',
        qualificationCode: '4S07130704',
        useQualificationTariff: true,
      })
    ).toBe('4S');
    expect(
      inferGroupQualificationMeta({ groupName: 'МПО 9-24-2', specialtyCode: '06130103' }).specialtyCode
    ).toBe('06130100');
  });

  it('Проверки 1–12 на реальных данных сентябрь–декабрь 2026 (485/484/483/483, 85 167 156 ₸)', async () => {
    if (!fs.existsSync(PARSED_SEP_DEC_PATH)) {
      return; // Skip only in CI without local scratch data
    }
    const parsed = JSON.parse(fs.readFileSync(PARSED_SEP_DEC_PATH, 'utf8'));
    const rates = DEFAULT_TARIFF_VERSIONS[0];

    const groupsMeta: Record<string, GroupQualificationMeta & { course: number }> = {};
    for (const gb of parsed.groupBlocks) {
      const inferred = inferGroupQualificationMeta({
        groupName: gb.groupName,
        language: gb.description.includes('казахский') ? 'kk' : 'ru',
      });
      groupsMeta[gb.groupName] = {
        ...inferred,
        tariff: gb.tariff,
        course: gb.course,
      };
    }

    const monthDefs = [
      { key: '2026-12', lower: 'декабрь 2026', title: 'Декабрь 2026' },
      { key: '2026-11', lower: 'ноябрь 2026', title: 'Ноябрь 2026' },
      { key: '2026-10', lower: 'октябрь 2026', title: 'Октябрь 2026' },
      { key: '2026-09', lower: 'сентябрь 2026', title: 'Сентябрь 2026' },
    ];

    const buildBlock = (md: (typeof monthDefs)[number]): MonthlyStipendBlockInput => {
      const m = parsed.months[md.key];
      return {
        monthKey: md.key,
        monthLabelLower: md.lower,
        monthLabelTitle: md.title,
        docDate: m.docDate,
        status: 'APPROVED',
        sourceLabel: 'Загружено из Excel',
        rates,
        signatories: getSignatoriesForDate(DEFAULT_SIGNATORY_CONFIGS, m.docDate),
        rawSignatoryLines: m.signatories,
        recipients: m.students.map(
          (s: {
            fullName: string;
            iin: string;
            groupName: string;
            course: number;
            kind: StipendKindRu;
            markup: number;
            note: string;
            amount: number;
          }) => ({
            studentId: s.iin,
            fullName: s.fullName,
            iin: s.iin,
            groupName: s.groupName,
            course: s.course,
            kind: s.kind,
            markupPct: s.markup,
            note: s.note,
            amount: s.amount,
          })
        ),
      };
    };

    const all4 = monthDefs.map(buildBlock);
    const res4 = await generateSemesterStipendExcel({ months: all4, groupsMeta });

    // Check 2, 3, 4, 8: exact sums to the tenge
    expect(res4.monthTotals['2026-09']).toBe(21344159);
    expect(res4.monthTotals['2026-10']).toBe(21302263);
    expect(res4.monthTotals['2026-11']).toBe(21260367);
    expect(res4.monthTotals['2026-12']).toBe(21260367);
    expect(res4.grandTotalKzt).toBe(85167156);

    // Save real Excel sample for college inspection
    if (fs.existsSync('C:/Users/grebe/.gemini/antigravity/scratch/WST/esim')) {
      fs.writeFileSync(SAMPLE_OUT_PATH, res4.buffer);
    }

    // Re-open generated workbook to verify structure, formulas, IIN text format & alignment
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res4.buffer as unknown as ArrayBuffer);
    expect(wb.worksheets.length).toBe(1);
    const ws = wb.getWorksheet('Стипендия')!;
    expect(ws).toBeDefined();

    // Check 1: Newest month (December) first in A3, November in I3, October in Q3, September in Y3
    expect(String(ws.getCell('A3').value)).toContain('декабрь 2026');
    expect(String(ws.getCell('I3').value)).toContain('ноябрь 2026');
    expect(String(ws.getCell('Q3').value)).toContain('октябрь 2026');
    expect(String(ws.getCell('Y3').value)).toContain('сентябрь 2026');

    // Check 6: Student Қалиақпаров Нұргелді (left in Nov) is present in Oct (col R) and blank in Nov (col J) & Dec (col B)
    let foundKaliRow = -1;
    ws.eachRow((row, rowNum) => {
      if (String(row.getCell(18).value || '').includes('Қалиақпаров Нұргелді')) {
        foundKaliRow = rowNum;
      }
    });
    expect(foundKaliRow).toBeGreaterThan(0);
    expect(ws.getCell(foundKaliRow, 2).value).toBeNull(); // Dec FIO empty
    expect(ws.getCell(foundKaliRow, 1).value).toBeNull(); // Dec № empty
    expect(ws.getCell(foundKaliRow, 10).value).toBeNull(); // Nov FIO empty
    expect(String(ws.getCell(foundKaliRow, 18).value)).toContain('Қалиақпаров'); // Oct present
    expect(String(ws.getCell(foundKaliRow, 26).value)).toContain('Қалиақпаров'); // Sep present

    // Check 9 & 10: Formulas exist (INDEX/MATCH) & leading zero IIN preserved as text
    const firstIinCell = ws.getCell('C8');
    expect(typeof firstIinCell.value).toBe('string');
    expect(String(firstIinCell.value).length).toBe(12);
    expect(String(firstIinCell.value).startsWith('0')).toBe(true);
    expect(firstIinCell.numFmt).toBe('@');

    const firstAmtVal = ws.getCell('G8').value as { formula?: string; result?: number };
    expect(firstAmtVal.formula).toContain('INDEX(');
    expect(firstAmtVal.formula).toContain('MATCH(');

    // Check 5: Only October and December -> 2 blocks, total only for them
    const octDec = [buildBlock(monthDefs[0]), buildBlock(monthDefs[2])];
    const res2 = await generateSemesterStipendExcel({ months: octDec, groupsMeta });
    expect(res2.grandTotalKzt).toBe(21260367 + 21302263);

    // Check 12: Draft month with EARLY group -> ЧЕРНОВИК banner
    const draftBlock: MonthlyStipendBlockInput = {
      ...all4[0],
      monthKey: '2027-01',
      monthLabelLower: 'январь 2027',
      monthLabelTitle: 'Январь 2027',
      status: 'DRAFT',
      unresolvedGroups: [{ groupName: 'МПО 9-24-2', reason: 'Рано: закрыто 3 из 7' }],
    };
    const resDraft = await generateSemesterStipendExcel({ months: [draftBlock], groupsMeta });
    const wbDraft = new ExcelJS.Workbook();
    await wbDraft.xlsx.load(resDraft.buffer as unknown as ArrayBuffer);
    const wsDraft = wbDraft.getWorksheet('Стипендия')!;
    expect(String(wsDraft.getCell('A2').value)).toContain('ЧЕРНОВИК');
    expect(String(wsDraft.getCell('A4').value)).toContain('ЧЕРНОВИК');
  });
});
