import ExcelJS from 'exceljs';
import { cleanSubjectDisplayName } from '@/lib/labels';
import type { TeacherTarificationMeta } from '@/lib/tarification-meta';

export interface WorkloadRegisterScheduleRow {
  dayOfWeek: number; // 1=Mon..6=Sat
  groupName: string;
  subjectName: string;
  classType: string;
  hours: number; // 2 academic hours per pair
}

export interface WorkloadRegisterInput {
  teacherFullName: string;
  academicYear?: string; // e.g. '2026-2027'
  tarificationMeta?: TeacherTarificationMeta | null;
  schedules: WorkloadRegisterScheduleRow[];
}

interface UnifiedRow {
  moduleIndex: string;
  subjectName: string;
  groupName: string;
  sem1Plan: number;
  sem2Plan: number;
  totalPlan: number;
  theoryRatio: number;
  practiceRatio: number;
  srspRatio: number;
  hoursByDow: Record<number, number>; // 1..6
}

interface MonthDef {
  key: string;
  year: number;
  monthIndex: number; // 0-based (8=Sep .. 5=Jun)
  daysInMonth: number;
  titleUpper: string; // "ЗА СЕНТЯБРЬ"
  shortLower: string; // "сентябрь"
  semester: 1 | 2;
}

const MONTHS_SEM1: MonthDef[] = [
  { key: 'sep', year: 2026, monthIndex: 8, daysInMonth: 30, titleUpper: 'ЗА СЕНТЯБРЬ', shortLower: 'сентябрь', semester: 1 },
  { key: 'oct', year: 2026, monthIndex: 9, daysInMonth: 31, titleUpper: 'ЗА ОКТЯБРЬ', shortLower: 'октябрь', semester: 1 },
  { key: 'nov', year: 2026, monthIndex: 10, daysInMonth: 30, titleUpper: 'ЗА НОЯБРЬ', shortLower: 'ноябрь', semester: 1 },
  { key: 'dec', year: 2026, monthIndex: 11, daysInMonth: 31, titleUpper: 'ЗА ДЕКАБРЬ', shortLower: 'декабрь', semester: 1 },
];

const MONTHS_SEM2: MonthDef[] = [
  { key: 'jan', year: 2027, monthIndex: 0, daysInMonth: 31, titleUpper: 'ЗА ЯНВАРЬ', shortLower: 'январь', semester: 2 },
  { key: 'feb', year: 2027, monthIndex: 1, daysInMonth: 28, titleUpper: 'ЗА ФЕВРАЛЬ', shortLower: 'февраль', semester: 2 },
  { key: 'mar', year: 2027, monthIndex: 2, daysInMonth: 31, titleUpper: 'ЗА МАРТ', shortLower: 'март', semester: 2 },
  { key: 'apr', year: 2027, monthIndex: 3, daysInMonth: 30, titleUpper: 'ЗА АПРЕЛЬ', shortLower: 'апрель', semester: 2 },
  { key: 'may', year: 2027, monthIndex: 4, daysInMonth: 31, titleUpper: 'ЗА МАЙ', shortLower: 'май', semester: 2 },
  { key: 'jun', year: 2027, monthIndex: 5, daysInMonth: 30, titleUpper: 'ЗА ИЮНЬ', shortLower: 'июнь', semester: 2 },
];

const KZ_HOLIDAYS = new Set([
  '2026-10-25', // Republic Day
  '2026-10-26', // Observed Republic Day
  '2026-12-16', // Independence Day
  '2027-01-01',
  '2027-01-02',
  '2027-03-08', // Women's Day
  '2027-03-21', // Nauryz
  '2027-03-22',
  '2027-03-23',
  '2027-05-01', // Unity Day
  '2027-05-07', // Defender's Day
  '2027-05-09', // Victory Day
  '2027-05-10', // Observed Victory Day
]);

function normKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/қ/g, 'к')
    .replace(/ғ/g, 'г')
    .replace(/ұ/g, 'у')
    .replace(/ү/g, 'у')
    .replace(/ө/g, 'о')
    .replace(/ә/g, 'а')
    .replace(/і/g, 'и')
    .replace(/һ/g, 'х')
    .replace(/ң/g, 'н')
    .replace(/[^a-zа-я0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normGroup(g: string): string {
  return normKey(g).replace(/\s+/g, '');
}

function extractModuleAndCleanSubject(raw: string): { moduleIndex: string; subject: string } {
  const cleaned = cleanSubjectDisplayName(raw);
  const m = cleaned.match(/^((?:КМ|ПМ|БМ|ЖММ|ООМ|БММ|ОМ)\s*\d+[а-яА-Яa-zA-Z0-9.-]*)\s*[.,:;–-]?\s*(.*)$/iu);
  if (m) {
    const rest = m[2].replace(/^(?:(?:ОН|РО)\s*\d+(?:\.\d+)?[.,\s]*)+/iu, '').trim();
    return {
      moduleIndex: m[1].replace(/\s+/g, ' ').trim().toUpperCase(),
      subject: rest || cleaned,
    };
  }
  const noLo = cleaned.replace(/^(?:(?:ОН|РО)\s*\d+(?:\.\d+)?[.,\s]*)+/iu, '').trim();
  return { moduleIndex: '', subject: noLo || cleaned };
}

function buildUnifiedRows(input: WorkloadRegisterInput): UnifiedRow[] {
  const rows: UnifiedRow[] = [];

  // 1. Seed rows from tarificationMeta (preserves official planned hours & module codes)
  const metaItems = input.tarificationMeta?.items || [];
  for (const item of metaItems) {
    if (!item.subjectName.trim() || !item.groupName.trim()) continue;
    const { moduleIndex, subject } = extractModuleAndCleanSubject(item.subjectName);
    const total = item.totalHours || item.sem1Total + item.sem2Total;
    const sem1 = item.sem1Total;
    const sem2 = item.sem2Total;
    const theory = item.sem1Theory + item.sem2Theory;
    const practice = item.sem1Practice + item.sem2Practice;
    const srsp = item.sem1Srsp + item.sem2Srsp;
    const denom = theory + practice + srsp || 1;

    // Merge if same (group, subject) already exists in tarification
    const gKey = normGroup(item.groupName);
    const sKey = normKey(subject);
    const existing = rows.find(
      (r) => normGroup(r.groupName) === gKey && normKey(r.subjectName) === sKey
    );
    if (existing) {
      existing.sem1Plan += sem1;
      existing.sem2Plan += sem2;
      existing.totalPlan += total;
      if (!existing.moduleIndex && moduleIndex) existing.moduleIndex = moduleIndex;
      continue;
    }

    rows.push({
      moduleIndex,
      subjectName: subject,
      groupName: item.groupName.trim(),
      sem1Plan: sem1,
      sem2Plan: sem2,
      totalPlan: total,
      theoryRatio: theory / denom,
      practiceRatio: practice / denom,
      srspRatio: srsp / denom,
      hoursByDow: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
    });
  }

  // 2. Attach real weekly schedule hours to matching rows (or add new row if scheduled outside tarification)
  for (const sc of input.schedules) {
    const { moduleIndex, subject } = extractModuleAndCleanSubject(sc.subjectName);
    const gKey = normGroup(sc.groupName);
    const sKey = normKey(subject);
    const words = sKey.split(' ').filter((w) => w.length >= 4);

    let match = rows.find((r) => {
      if (normGroup(r.groupName) !== gKey) return false;
      const rk = normKey(r.subjectName);
      if (rk === sKey || rk.includes(sKey) || sKey.includes(rk)) return true;
      if (words.length > 0) {
        const hits = words.filter((w) => rk.includes(w)).length;
        return hits >= Math.min(2, words.length);
      }
      return false;
    });

    if (!match) {
      const isLabOrPractice = sc.classType === 'LAB' || sc.classType === 'PRACTICE';
      match = {
        moduleIndex,
        subjectName: subject,
        groupName: sc.groupName.trim(),
        sem1Plan: 0,
        sem2Plan: 0,
        totalPlan: 0,
        theoryRatio: isLabOrPractice ? 0.2 : 0.6,
        practiceRatio: isLabOrPractice ? 0.65 : 0.25,
        srspRatio: 0.15,
        hoursByDow: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
      };
      rows.push(match);
    }

    if (!match.moduleIndex && moduleIndex) match.moduleIndex = moduleIndex;
    match.hoursByDow[sc.dayOfWeek] = (match.hoursByDow[sc.dayOfWeek] || 0) + (sc.hours || 2);
  }

  // Fill sensible default plan for scheduled-only rows (weeklyHours * 13 weeks)
  for (const r of rows) {
    const weekly = Object.values(r.hoursByDow).reduce((a, b) => a + b, 0);
    if (r.totalPlan === 0 && weekly > 0) {
      r.sem1Plan = weekly * 13;
      r.totalPlan = r.sem1Plan;
    }
  }

  return rows;
}

function fmtIso(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isWinterVacation(year: number, monthIndex: number, day: number): boolean {
  // Dec 29-30 and Jan 1-17 (official 2026-2027 ETEC calendar + template marking)
  if (year === 2026 && monthIndex === 11 && (day === 29 || day === 30)) return true;
  if (year === 2027 && monthIndex === 0 && day >= 1 && day <= 17) return true;
  return false;
}

function colLetter(colNum: number): string {
  let n = colNum;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF475569' } },
  left: { style: 'thin', color: { argb: 'FF475569' } },
  bottom: { style: 'thin', color: { argb: 'FF475569' } },
  right: { style: 'thin', color: { argb: 'FF475569' } },
};

const WEEKEND_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFF99FF' },
};

const VACATION_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFF0000' },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};

/**
 * Generates official Kazakhstan Order №130 Appendix 7 workbook
 * ("Ведомость учета учебного времени работы педагога за каждый месяц за 2026-2027 учебный год").
 */
export async function buildWorkloadRegisterWorkbook(
  input: WorkloadRegisterInput
): Promise<Buffer> {
  const academicYear = input.academicYear || '2026-2027';
  const rows = buildUnifiedRows(input);
  // Keep at least 12 table lines for crisp official blank lines (or exact count + 2 buffer lines)
  const tableLineCount = Math.max(12, rows.length + 2);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  wb.created = new Date();

  const ws = wb.addWorksheet('Вычитка 2026-2027', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0.15, footer: 0.15 },
    },
    views: [{ showGridLines: true }],
  });

  // Column widths matching official 42-column Appendix 7 layout (A..AP)
  const widths: number[] = [
    4.5, // A: № р/с
    9, // B: Модуль индексі
    34, // C: Пән / модуль атауы
    15, // D: Оқу тобы
    ...Array(31).fill(3.3), // E..AI: Days 1..31
    8.5, // AJ: Итого часов
    14, // AK: № учебной группы (продолжение)
    30, // AL: Наименование дисциплины (продолжение)
    11, // AM: Запланировано часов
    10.5, // AN: Итого за месяц
    11.5, // AO: С начала учебного года
    10.5, // AP: Остаток часов
  ];
  ws.columns = widths.map((w) => ({ width: w }));

  // Pre-compute daily hours per (monthKey, rowIndex, day) respecting semester caps
  const remainingSem1 = rows.map((r) => (r.sem1Plan > 0 ? r.sem1Plan : r.totalPlan));
  const remainingSem2 = rows.map((r) =>
    r.sem2Plan > 0 ? r.sem2Plan : Math.max(0, r.totalPlan - r.sem1Plan)
  );

  // Track daily hours & breakdown per month
  const dailyData: Record<string, Array<Record<number, number>>> = {};
  const monthBreakdown: Record<string, { lek: number; prakt: number; srsp: number; total: number }> = {};

  function computeMonthGrid(month: MonthDef) {
    const gridForMonth: Array<Record<number, number>> = rows.map(() => ({}));
    let monthTotal = 0;
    let lek = 0;
    let prakt = 0;
    let srsp = 0;

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const remPool = month.semester === 1 ? remainingSem1 : remainingSem2;
      const weeklyTotal = Object.values(row.hoursByDow).reduce((a, b) => a + b, 0);

      // For Sem 2 rows that have sem2Plan > 0 but no Sem 1 weekly slots, synthesize 2h Mon/Wed
      const effectiveDow: Record<number, number> =
        weeklyTotal > 0
          ? row.hoursByDow
          : month.semester === 2 && remPool[rIdx] > 0
          ? { 1: 2, 2: 0, 3: 2, 4: 0, 5: 0, 6: 0 }
          : { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };

      let rowMonthSum = 0;
      for (let d = 1; d <= month.daysInMonth; d++) {
        if (remPool[rIdx] <= 0) break;
        if (isWinterVacation(month.year, month.monthIndex, d)) continue;
        // Dec 28..31 is winter session/break
        if (month.year === 2026 && month.monthIndex === 11 && d >= 28) continue;
        // Jun 15..30 is summer session/attestation
        if (month.year === 2027 && month.monthIndex === 5 && d >= 15) continue;

        const iso = fmtIso(month.year, month.monthIndex, d);
        if (KZ_HOLIDAYS.has(iso)) continue;

        const jsDow = new Date(month.year, month.monthIndex, d).getDay(); // 0=Sun..6=Sat
        if (jsDow === 0 || jsDow === 6) continue;
        const hrs = effectiveDow[jsDow] || 0;
        if (hrs <= 0) continue;

        const alloc = Math.min(hrs, remPool[rIdx]);
        if (alloc > 0) {
          gridForMonth[rIdx][d] = alloc;
          remPool[rIdx] -= alloc;
          rowMonthSum += alloc;
        }
      }

      monthTotal += rowMonthSum;
      lek += Math.round(rowMonthSum * row.theoryRatio);
      srsp += Math.round(rowMonthSum * row.srspRatio);
      prakt += Math.max(0, rowMonthSum - Math.round(rowMonthSum * row.theoryRatio) - Math.round(rowMonthSum * row.srspRatio));
    }

    dailyData[month.key] = gridForMonth;
    monthBreakdown[month.key] = { lek, prakt, srsp, total: monthTotal };
  }

  for (const m of [...MONTHS_SEM1, ...MONTHS_SEM2]) {
    computeMonthGrid(m);
  }

  // Track exact row start index of each month's data rows so cumulative formulas link cleanly
  const monthDataStartRow: Record<string, number> = {};
  let curRow = 1;

  const specialtyLine =
    input.tarificationMeta?.subjectProfile ||
    input.tarificationMeta?.diplomaSpecialty ||
    'Преподаватель';

  function writeMonthBlock(month: MonthDef, prevMonthKey: string | null) {
    // Rows +0..+7: Bilingual Official Order №130 Appendix 7 Header
    const headerLines = [
      'Қазақстан Республикасының Оқу-ағарту министрлігі',
      'Учреждение «Евразийский технико-экономический колледж»',
      'Нысан · Қазақстан Республикасы Білім және ғылым министрінің 2020 жылғы 6 сәуірдегі №130 бұйрығына 7-қосымша (№ 472 бұйрығына 16.09.2021 ж. енгізіледі)',
      `Педагог жұмысының әрбір айға арналған уақытын есепке алу ведомосі (сағатпен және/немесе кредитпен) ${academicYear} оқу жылы`,
      `Ведомость учета учебного времени работы педагога за каждый месяц за ${academicYear} учебный год (в часах и (или) кредитах)`,
    ];

    for (let i = 0; i < headerLines.length; i++) {
      ws.mergeCells(curRow, 1, curRow, 36);
      const cell = ws.getCell(curRow, 1);
      cell.value = headerLines[i];
      cell.font = {
        name: 'Calibri',
        size: i >= 3 ? 11 : i === 2 ? 8.5 : 10,
        bold: i !== 2,
        italic: i === 2,
        color: { argb: 'FF0F172A' },
      };
      cell.alignment = { horizontal: i === 2 ? 'right' : 'center', vertical: 'middle' };
      ws.getRow(curRow).height = i >= 3 ? 18 : 15;
      curRow++;
    }

    // Teacher banner row + right side "кестенің жалғасы/ продолжение таблицы"
    const bannerRow = curRow;
    ws.mergeCells(bannerRow, 1, bannerRow + 1, 36);
    const bannerCell = ws.getCell(bannerRow, 1);
    bannerCell.value = `Педагогтің тегі, аты, әкесінің аты (толық) / ФИО педагога: ${input.teacherFullName}\nМамандығы (Біліктілігі) / Специальность: ${specialtyLine}          ${month.titleUpper} (${month.year} г.)`;
    bannerCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    bannerCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    ws.getRow(bannerRow).height = 17;
    ws.getRow(bannerRow + 1).height = 17;

    ws.mergeCells(bannerRow, 37, bannerRow + 1, 42);
    const contCell = ws.getCell(bannerRow, 37);
    contCell.value = 'кестенің жалғасы / продолжение таблицы';
    contCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF334155' } };
    contCell.alignment = { horizontal: 'center', vertical: 'middle' };
    curRow += 2;

    // Table column headers (2 rows tall)
    const hTop = curRow;
    const hBot = curRow + 1;
    ws.getRow(hTop).height = 24;
    ws.getRow(hBot).height = 22;

    const leftHeaders: Array<[number, string]> = [
      [1, '№ р/с'],
      [2, 'Модуль индексі\nИндекс модуля'],
      [3, 'Пән және (немесе) модуль атауы\nНаименование дисциплины и (или) модуля'],
      [4, 'Оқу тобының №\n№ учебной группы'],
    ];
    for (const [c, txt] of leftHeaders) {
      ws.mergeCells(hTop, c, hBot, c);
      const cell = ws.getCell(hTop, c);
      cell.value = txt;
      cell.font = { name: 'Calibri', size: 8.5, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = HEADER_FILL;
      cell.border = THIN_BORDER;
      ws.getCell(hBot, c).border = THIN_BORDER;
    }

    // Days 1..31 (cols 5..35)
    for (let d = 1; d <= 31; d++) {
      const c = 4 + d;
      ws.mergeCells(hTop, c, hBot, c);
      const cell = ws.getCell(hTop, c);
      cell.value = d <= month.daysInMonth ? d : '';
      cell.font = { name: 'Calibri', size: 8.5, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (d <= month.daysInMonth) {
        const isVac = isWinterVacation(month.year, month.monthIndex, d);
        const jsDow = new Date(month.year, month.monthIndex, d).getDay();
        const isWknd = jsDow === 0 || jsDow === 6;
        if (isVac) {
          cell.fill = VACATION_FILL;
          cell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFFFF' } };
        } else if (isWknd) {
          cell.fill = WEEKEND_FILL;
        } else {
          cell.fill = HEADER_FILL;
        }
      } else {
        cell.fill = HEADER_FILL;
      }
      cell.border = THIN_BORDER;
      ws.getCell(hBot, c).border = THIN_BORDER;
    }

    // Col 36 (AJ): Итого часов
    ws.mergeCells(hTop, 36, hBot, 36);
    const ajHdr = ws.getCell(hTop, 36);
    ajHdr.value = 'Итого часов';
    ajHdr.font = { name: 'Calibri', size: 8.5, bold: true };
    ajHdr.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    ajHdr.fill = HEADER_FILL;
    ajHdr.border = THIN_BORDER;
    ws.getCell(hBot, 36).border = THIN_BORDER;

    // Right continuation headers (AK..AP = cols 37..42)
    const rightSingleHeaders: Array<[number, string]> = [
      [37, 'Оқу тобының №\n№ учебной группы'],
      [38, 'Пән және (немесе) модуль атауы\nНаименование дисциплины'],
      [39, 'Жоспарланған сағат саны\nЗапланировано часов'],
      [42, 'Қалған сағат саны\nОстаток часов'],
    ];
    for (const [c, txt] of rightSingleHeaders) {
      ws.mergeCells(hTop, c, hBot, c);
      const cell = ws.getCell(hTop, c);
      cell.value = txt;
      cell.font = { name: 'Calibri', size: 8.5, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = HEADER_FILL;
      cell.border = THIN_BORDER;
      ws.getCell(hBot, c).border = THIN_BORDER;
    }

    // AN..AO merged top header: "Іс жүзінде орындалды / Фактически выполнено"
    ws.mergeCells(hTop, 40, hTop, 41);
    const factHdr = ws.getCell(hTop, 40);
    factHdr.value = 'Іс жүзінде орындалды / Фактически выполнено';
    factHdr.font = { name: 'Calibri', size: 8, bold: true };
    factHdr.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    factHdr.fill = HEADER_FILL;
    factHdr.border = THIN_BORDER;
    ws.getCell(hTop, 41).border = THIN_BORDER;

    const anBot = ws.getCell(hBot, 40);
    anBot.value = 'Бір айда\nЗа месяц';
    anBot.font = { name: 'Calibri', size: 8, bold: true };
    anBot.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    anBot.fill = HEADER_FILL;
    anBot.border = THIN_BORDER;

    const aoBot = ws.getCell(hBot, 41);
    aoBot.value = 'Оқу жылының басынан\nС начала года';
    aoBot.font = { name: 'Calibri', size: 8, bold: true };
    aoBot.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    aoBot.fill = HEADER_FILL;
    aoBot.border = THIN_BORDER;

    curRow += 2;
    const dataStart = curRow;
    monthDataStartRow[month.key] = dataStart;

    const monthGrid = dailyData[month.key] || [];
    const vacWord = 'КАНИКУЛЫ'.split('');

    for (let idx = 0; idx < tableLineCount; idx++) {
      const r = dataStart + idx;
      const item = rows[idx];
      ws.getRow(r).height = 17;

      const cNum = ws.getCell(r, 1);
      cNum.value = idx + 1;
      cNum.font = { name: 'Calibri', size: 9 };
      cNum.alignment = { horizontal: 'center', vertical: 'middle' };
      cNum.border = THIN_BORDER;

      const cMod = ws.getCell(r, 2);
      cMod.value = item ? item.moduleIndex : '';
      cMod.font = { name: 'Calibri', size: 9 };
      cMod.alignment = { horizontal: 'center', vertical: 'middle' };
      cMod.border = THIN_BORDER;

      const cSubj = ws.getCell(r, 3);
      cSubj.value = item ? item.subjectName : '';
      cSubj.font = { name: 'Calibri', size: 9 };
      cSubj.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      cSubj.border = THIN_BORDER;

      const cGrp = ws.getCell(r, 4);
      cGrp.value = item ? item.groupName : '';
      cGrp.font = { name: 'Calibri', size: 9, bold: Boolean(item) };
      cGrp.alignment = { horizontal: 'center', vertical: 'middle' };
      cGrp.border = THIN_BORDER;

      const rowDays = item ? monthGrid[idx] || {} : {};
      let rowMonthTotal = 0;

      for (let d = 1; d <= 31; d++) {
        const c = 4 + d;
        const cell = ws.getCell(r, c);
        cell.font = { name: 'Calibri', size: 9 };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = THIN_BORDER;

        if (d <= month.daysInMonth) {
          const isVac = isWinterVacation(month.year, month.monthIndex, d);
          const jsDow = new Date(month.year, month.monthIndex, d).getDay();
          const isWknd = jsDow === 0 || jsDow === 6;

          if (isVac) {
            cell.fill = VACATION_FILL;
            cell.font = { name: 'Calibri', size: 8, bold: true, color: { argb: 'FFFFFFFF' } };
            if (month.monthIndex === 0 && d <= vacWord.length) {
              cell.value = vacWord[d - 1];
            } else if (month.monthIndex === 11 && d === 29) {
              cell.value = 'К';
            } else if (month.monthIndex === 11 && d === 30) {
              cell.value = 'А';
            }
          } else {
            if (isWknd) cell.fill = WEEKEND_FILL;
            if (rowDays[d]) {
              cell.value = rowDays[d];
              rowMonthTotal += rowDays[d];
            }
          }
        }
      }

      // Col 36 (AJ): =SUM(E{r}:AI{r})
      const cAj = ws.getCell(r, 36);
      cAj.value = { formula: `SUM(E${r}:AI${r})`, result: rowMonthTotal };
      cAj.font = { name: 'Calibri', size: 9, bold: true };
      cAj.alignment = { horizontal: 'center', vertical: 'middle' };
      cAj.border = THIN_BORDER;

      // Col 37 (AK): =D{r}
      const cAk = ws.getCell(r, 37);
      cAk.value = item ? { formula: `D${r}`, result: item.groupName } : '';
      cAk.font = { name: 'Calibri', size: 9 };
      cAk.alignment = { horizontal: 'center', vertical: 'middle' };
      cAk.border = THIN_BORDER;

      // Col 38 (AL): =C{r}
      const cAl = ws.getCell(r, 38);
      cAl.value = item ? { formula: `C${r}`, result: item.subjectName } : '';
      cAl.font = { name: 'Calibri', size: 9 };
      cAl.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      cAl.border = THIN_BORDER;

      // Col 39 (AM): Planned hours for the semester/year
      const planHours = item
        ? month.semester === 1
          ? item.sem1Plan > 0
            ? item.sem1Plan
            : item.totalPlan
          : item.totalPlan
        : 0;
      const cAm = ws.getCell(r, 39);
      cAm.value = item ? planHours : 0;
      cAm.font = { name: 'Calibri', size: 9 };
      cAm.alignment = { horizontal: 'center', vertical: 'middle' };
      cAm.border = THIN_BORDER;

      // Col 40 (AN): =AJ{r}
      const cAn = ws.getCell(r, 40);
      cAn.value = { formula: `AJ${r}`, result: rowMonthTotal };
      cAn.font = { name: 'Calibri', size: 9, bold: true };
      cAn.alignment = { horizontal: 'center', vertical: 'middle' };
      cAn.border = THIN_BORDER;

      // Col 41 (AO): Cumulative from start of academic year (or semester)
      const cAo = ws.getCell(r, 41);
      if (prevMonthKey && monthDataStartRow[prevMonthKey]) {
        const prevRow = monthDataStartRow[prevMonthKey] + idx;
        cAo.value = { formula: `AN${r}+AO${prevRow}` };
      } else {
        cAo.value = { formula: `AN${r}`, result: rowMonthTotal };
      }
      cAo.font = { name: 'Calibri', size: 9 };
      cAo.alignment = { horizontal: 'center', vertical: 'middle' };
      cAo.border = THIN_BORDER;

      // Col 42 (AP): Remaining hours =AM{r}-AO{r}
      const cAp = ws.getCell(r, 42);
      cAp.value = { formula: `AM${r}-AO${r}` };
      cAp.font = { name: 'Calibri', size: 9, bold: true };
      cAp.alignment = { horizontal: 'center', vertical: 'middle' };
      cAp.border = THIN_BORDER;
    }

    const dataEnd = dataStart + tableLineCount - 1;
    const totalRow = dataEnd + 1;
    ws.getRow(totalRow).height = 19;

    for (let c = 1; c <= 42; c++) {
      const cell = ws.getCell(totalRow, c);
      cell.fill = TOTAL_FILL;
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 9, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    ws.getCell(totalRow, 3).value = 'ВСЕГО';
    ws.getCell(totalRow, 36).value = { formula: `SUM(AJ${dataStart}:AJ${dataEnd})` };
    ws.getCell(totalRow, 37).value = 'ВСЕГО';
    ws.getCell(totalRow, 39).value = { formula: `SUM(AM${dataStart}:AM${dataEnd})` };
    ws.getCell(totalRow, 40).value = { formula: `SUM(AN${dataStart}:AN${dataEnd})` };
    ws.getCell(totalRow, 41).value = { formula: `SUM(AO${dataStart}:AO${dataEnd})` };
    ws.getCell(totalRow, 42).value = { formula: `SUM(AP${dataStart}:AP${dataEnd})` };

    // Official footer lines (exact bilingual Order №130 Appendix 7 signatures & note)
    const bd = monthBreakdown[month.key] || { lek: 0, prakt: 0, srsp: 0, total: 0 };
    const footerLines = [
      `Бір айда іс жүзінде орындалған барлық сағат саны / Всего фактически выполнено за месяц часов: ${bd.total} (лек — ${bd.lek}; практ — ${bd.prakt}; СРСП — ${bd.srsp})`,
      'Оқытушы / Педагог _______________________     Тіркеуші офис / Офис-регистратор _______________________',
      'Басшының оқу ісі жөніндегі орынбасары / Заместитель руководителя по учебной работе _______________________',
      'Ескерту: Оқытушылардың оқу уақытын есепке алу ведомосын оқу бөлімі ай сайын журналдағы сағат түрінде берілген жазбалар негізінде жүргізеді.',
      'Примечание: Ведомость учета учебной работы преподавателей за каждый месяц ведет учебная часть на основании записей в журнале в часах.',
    ];

    curRow = totalRow + 1;
    for (let i = 0; i < footerLines.length; i++) {
      ws.mergeCells(curRow, 1, curRow, 42);
      const cell = ws.getCell(curRow, 1);
      cell.value = footerLines[i];
      cell.font = {
        name: 'Calibri',
        size: i >= 3 ? 8 : 9,
        bold: i === 0,
        italic: i >= 3,
        color: { argb: 'FF1E293B' },
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
      ws.getRow(curRow).height = i >= 3 ? 13 : 16;
      curRow++;
    }

    // Blank spacer row between months
    curRow += 1;
  }

  function writeHalfYearSummary(titleLabel: string, months: MonthDef[]) {
    ws.mergeCells(curRow, 1, curRow, 16);
    const titleCell = ws.getCell(curRow, 1);
    titleCell.value = `Сводная ведомость учета учебного времени работы педагога ${titleLabel} (${academicYear} уч. год) — ${input.teacherFullName}`;
    titleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
    ws.getRow(curRow).height = 22;
    curRow++;

    const hdrRow = curRow;
    ws.getRow(hdrRow).height = 24;
    const cols = [
      '№ р/с',
      'Индекс модуля',
      'Наименование дисциплины и (или) модуля',
      '№ учебной группы',
      ...months.map((m) => m.shortLower),
      `Итого часов (${titleLabel.toLowerCase()})`,
    ];
    for (let c = 1; c <= cols.length; c++) {
      const cell = ws.getCell(hdrRow, c);
      cell.value = cols[c - 1];
      cell.font = { name: 'Calibri', size: 9, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = HEADER_FILL;
      cell.border = THIN_BORDER;
    }

    curRow++;
    const sumStart = curRow;
    const totalCol = 4 + months.length + 1;
    const lastMonthColLetter = colLetter(4 + months.length);

    for (let idx = 0; idx < tableLineCount; idx++) {
      const r = sumStart + idx;
      const item = rows[idx];
      ws.getRow(r).height = 17;

      const c1 = ws.getCell(r, 1);
      c1.value = idx + 1;
      c1.alignment = { horizontal: 'center', vertical: 'middle' };
      c1.font = { name: 'Calibri', size: 9 };
      c1.border = THIN_BORDER;

      const c2 = ws.getCell(r, 2);
      c2.value = item ? item.moduleIndex : '';
      c2.alignment = { horizontal: 'center', vertical: 'middle' };
      c2.font = { name: 'Calibri', size: 9 };
      c2.border = THIN_BORDER;

      const c3 = ws.getCell(r, 3);
      c3.value = item ? item.subjectName : '';
      c3.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      c3.font = { name: 'Calibri', size: 9 };
      c3.border = THIN_BORDER;

      const c4 = ws.getCell(r, 4);
      c4.value = item ? item.groupName : '';
      c4.alignment = { horizontal: 'center', vertical: 'middle' };
      c4.font = { name: 'Calibri', size: 9, bold: Boolean(item) };
      c4.border = THIN_BORDER;

      for (let mIdx = 0; mIdx < months.length; mIdx++) {
        const m = months[mIdx];
        const mRow = monthDataStartRow[m.key] + idx;
        const cell = ws.getCell(r, 5 + mIdx);
        cell.value = { formula: `AJ${mRow}` };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = { name: 'Calibri', size: 9 };
        cell.border = THIN_BORDER;
      }

      const cTot = ws.getCell(r, totalCol);
      cTot.value = { formula: `SUM(E${r}:${lastMonthColLetter}${r})` };
      cTot.alignment = { horizontal: 'center', vertical: 'middle' };
      cTot.font = { name: 'Calibri', size: 9, bold: true };
      cTot.border = THIN_BORDER;
    }

    const sumEnd = sumStart + tableLineCount - 1;
    const totRow = sumEnd + 1;
    ws.getRow(totRow).height = 19;
    for (let c = 1; c <= totalCol; c++) {
      const cell = ws.getCell(totRow, c);
      cell.fill = TOTAL_FILL;
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 9, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    ws.getCell(totRow, 3).value = `ВСЕГО ${titleLabel}`;
    for (let mIdx = 0; mIdx < months.length; mIdx++) {
      const colL = colLetter(5 + mIdx);
      ws.getCell(totRow, 5 + mIdx).value = { formula: `SUM(${colL}${sumStart}:${colL}${sumEnd})` };
    }
    const totColL = colLetter(totalCol);
    ws.getCell(totRow, totalCol).value = { formula: `SUM(${totColL}${sumStart}:${totColL}${sumEnd})` };

    curRow = totRow + 2;
  }

  // Build Semester 1 (Sep-Dec + Half-year 1 summary)
  let prevKey: string | null = null;
  for (const m of MONTHS_SEM1) {
    writeMonthBlock(m, prevKey);
    prevKey = m.key;
  }
  writeHalfYearSummary('ЗА 1 ПОЛУГОДИЕ', MONTHS_SEM1);

  // Build Semester 2 (Jan-Jun + Half-year 2 summary)
  for (const m of MONTHS_SEM2) {
    writeMonthBlock(m, prevKey);
    prevKey = m.key;
  }
  writeHalfYearSummary('ЗА 2 ПОЛУГОДИЕ', MONTHS_SEM2);

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
