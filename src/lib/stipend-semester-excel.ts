import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { compareKzRu } from './kz-sort';
import { formatSignatoryRows, type SignatoryPeriodConfig } from './signatories';
import {
  computeStipendAmount,
  formatGroupDescriptionLine,
  type GroupQualificationMeta,
  type StipendKindRu,
  type StipendTariffCode,
  type StipendTariffVersion,
} from './stipend-tariffs';

/**
 * Block Б-54: «Excel по месяцам на одном листе»
 * Generates a single-sheet Excel workbook matching `Шаблон стипендии за семестр.xlsx`:
 * - Selected months side-by-side left-to-right, newest month first (7 cols per month + 1 narrow spacer).
 * - Same student aligned on the exact same row across all selected months (blank row & no № if absent).
 * - Live Excel formulas (INDEX/MATCH, COUNTIF, SUM, SUMIF, ROUND) so changing a group's tariff
 *   from 3W to 4S or changing base rates recalculates every student, group, course, tariff & period total.
 * - IIN formatted strictly as text ('@'), preserving leading zeros (12 digits).
 * - Print setup: A4, each month printed cleanly without splitting groups across pages.
 */

export interface MonthlyStipendRecipient {
  studentId: string;
  fullName: string;
  iin: string; // 12-digit string
  groupName: string;
  course: number;
  kind: StipendKindRu;
  markupPct: number; // 0, 15, 30, 75
  note?: string;
  amount: number;
}

export interface MonthlyStipendBlockInput {
  /** YYYY-MM e.g. "2026-12" */
  monthKey: string;
  /** e.g. "декабрь 2026" */
  monthLabelLower: string;
  /** e.g. "Декабрь 2026" */
  monthLabelTitle: string;
  /** DD.MM.YYYY e.g. "30.12.2026" */
  docDate: string;
  status: 'APPROVED' | 'DRAFT';
  sourceLabel?: string; // e.g. "Загружено из Excel"
  isPreliminary?: boolean;
  /** Groups that are EARLY or NEEDS_REVIEW in a DRAFT month */
  unresolvedGroups?: Array<{ groupName: string; reason: string }>;
  rates: Pick<
    StipendTariffVersion,
    'base4S' | 'base3W' | 'markupStandardPct' | 'markupEnhancedPct' | 'markupOrphanPct' | 'markupDisabilityPct'
  >;
  signatories: SignatoryPeriodConfig;
  /** Optional raw 5-line signature override (for imported historical months) */
  rawSignatoryLines?: string[];
  recipients: MonthlyStipendRecipient[];
}

export interface SemesterExcelExportInput {
  /** Selected months (will be sorted newest-first left-to-right automatically) */
  months: MonthlyStipendBlockInput[];
  /** Group metadata keyed by groupName */
  groupsMeta: Record<string, GroupQualificationMeta & { course: number }>;
  /** Optional filters already applied to recipients, kept for header/metadata */
  showPreliminaryBanner?: boolean;
}

function colLetter(colIdx: number): string {
  let n = colIdx;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFB8C4D4' } },
  bottom: { style: 'thin', color: { argb: 'FFB8C4D4' } },
  left: { style: 'thin', color: { argb: 'FFB8C4D4' } },
  right: { style: 'thin', color: { argb: 'FFB8C4D4' } },
};

const FILL_COURSE: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A6E' } };
const FILL_GROUP_HDR: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD5DDEA' } };
const FILL_SUB_HDR: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EDF5' } };
const FILL_ENHANCED: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBE3EF' } };
const FILL_SOCIAL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE9E7' } };
const FILL_EDITABLE: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF9DB' } };
const FILL_DRAFT_WARN: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };

export async function generateSemesterStipendExcel(
  input: SemesterExcelExportInput
): Promise<{ buffer: Buffer; grandTotalKzt: number; monthTotals: Record<string, number> }> {
  // Sort newest first left-to-right (e.g. 2026-12, 2026-11, 2026-10, 2026-09)
  const months = [...input.months].sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  if (months.length === 0) {
    throw new Error('Не выбрано ни одного месяца для выгрузки Excel.');
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  const ws = wb.addWorksheet('Стипендия', {
    views: [{ state: 'frozen', ySplit: 3 }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: months.length === 1 ? 1 : 0,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });

  // Load emblem image once if available
  let emblemImageId: number | null = null;
  const emblemCandidates = [
    path.join(process.cwd(), 'public', 'assets', 'etec-stipend-emblem.png'),
    path.join(process.cwd(), 'public', 'assets', 'etec-official-emblem.png'),
  ];
  for (const p of emblemCandidates) {
    if (fs.existsSync(p)) {
      emblemImageId = wb.addImage({
        buffer: fs.readFileSync(p) as unknown as ExcelJS.Buffer,
        extension: 'png',
      });
      break;
    }
  }

  const hasDraftMonth = months.some((m) => m.status === 'DRAFT');

  // Column widths for every month block (7 cols + 1 narrow spacer between blocks)
  const blockColWidths = [4.5, 36, 15, 13.5, 10, 14, 12.5];
  months.forEach((_, idx) => {
    const c0 = idx * 8 + 1;
    blockColWidths.forEach((w, offset) => {
      ws.getColumn(c0 + offset).width = w;
    });
    if (idx < months.length - 1) {
      ws.getColumn(c0 + 7).width = 2.5;
    }
  });

  // Build unified course -> group -> union of students across ALL selected months
  const coursesMap = new Map<
    number,
    Map<
      string,
      {
        meta: GroupQualificationMeta & { course: number };
        students: Array<{ key: string; fullName: string; iin: string }>;
        byMonthStudent: Map<string, Map<string, MonthlyStipendRecipient>>;
      }
    >
  >();

  for (const m of months) {
    for (const r of m.recipients) {
      const course = r.course || input.groupsMeta[r.groupName]?.course || 2;
      if (!coursesMap.has(course)) coursesMap.set(course, new Map());
      const gMap = coursesMap.get(course)!;
      if (!gMap.has(r.groupName)) {
        const meta = input.groupsMeta[r.groupName] || {
          groupName: r.groupName,
          course,
          specialtyCode: '',
          specialtyName: '',
          qualificationCode: '',
          qualificationName: '',
          baseEducation: '9' as const,
          languageRu: 'русский язык',
          tariff: '4S' as StipendTariffCode,
        };
        gMap.set(r.groupName, {
          meta,
          students: [],
          byMonthStudent: new Map(),
        });
      }
      const gEntry = gMap.get(r.groupName)!;
      const stKey = r.iin || r.studentId || r.fullName;
      if (!gEntry.byMonthStudent.has(m.monthKey)) {
        gEntry.byMonthStudent.set(m.monthKey, new Map());
      }
      gEntry.byMonthStudent.get(m.monthKey)!.set(stKey, r);
      if (!gEntry.students.some((s) => s.key === stKey)) {
        gEntry.students.push({ key: stKey, fullName: r.fullName, iin: r.iin });
      }
    }
  }

  // Sort courses asc, groups inside course alphabetically (or canonical order), students by compareKzRu
  const sortedCourses = [...coursesMap.keys()].sort((a, b) => a - b);
  for (const c of sortedCourses) {
    const gMap = coursesMap.get(c)!;
    for (const gEntry of gMap.values()) {
      gEntry.students.sort((a, b) => compareKzRu(a.fullName, b.fullName));
    }
  }

  // Pre-calculate exact vertical row layout so formulas can reference the rate table rows cleanly!
  let cursorRow = 1;
  // Rows 1..3: Header per block
  ws.getRow(1).height = 46;
  ws.getRow(2).height = 22;
  ws.getRow(3).height = 20;
  cursorRow = 4;

  // Optional DRAFT banner row if any month is DRAFT
  let draftBannerRow: number | null = null;
  if (hasDraftMonth) {
    draftBannerRow = cursorRow;
    ws.getRow(draftBannerRow).height = 24;
    cursorRow++;
  }

  interface GroupRowLayout {
    course: number;
    groupName: string;
    meta: GroupQualificationMeta & { course: number };
    headerRow: number; // Group name + Тариф: 3W/4S
    descRow: number;
    colHdrRow: number;
    startRow: number;
    endRow: number;
    totHdrRow: number;
    totRow: number;
    students: Array<{ key: string; fullName: string; iin: string }>;
    byMonthStudent: Map<string, Map<string, MonthlyStipendRecipient>>;
  }

  const courseRowStarts: Array<{ course: number; row: number }> = [];
  const groupLayouts: GroupRowLayout[] = [];
  const firstGroupRow = cursorRow + 1;

  for (const course of sortedCourses) {
    courseRowStarts.push({ course, row: cursorRow });
    ws.getRow(cursorRow).height = 22;
    cursorRow++;

    const gMap = coursesMap.get(course)!;
    const sortedGroups = [...gMap.keys()].sort((a, b) => compareKzRu(a, b));
    for (const gName of sortedGroups) {
      const gEntry = gMap.get(gName)!;
      const headerRow = cursorRow++;
      const descRow = cursorRow++;
      const colHdrRow = cursorRow++;
      const startRow = cursorRow;
      const endRow = startRow + Math.max(gEntry.students.length - 1, 0);
      cursorRow = endRow + 1;
      const totHdrRow = cursorRow++;
      const totRow = cursorRow++;

      ws.getRow(headerRow).height = 20;
      ws.getRow(descRow).height = 30;
      ws.getRow(colHdrRow).height = 20;
      ws.getRow(totHdrRow).height = 18;
      ws.getRow(totRow).height = 20;

      groupLayouts.push({
        course,
        groupName: gName,
        meta: gEntry.meta,
        headerRow,
        descRow,
        colHdrRow,
        startRow,
        endRow,
        totHdrRow,
        totRow,
        students: gEntry.students,
        byMonthStudent: gEntry.byMonthStudent,
      });
    }
  }

  const lastGroupTotRow = groupLayouts.length > 0 ? groupLayouts[groupLayouts.length - 1].totRow : cursorRow;
  cursorRow++; // blank separator row

  // Summary block 1: By courses + ВСЕГО
  const courseSummaryHdrRow = cursorRow++;
  const courseSummaryRows: Record<number, number> = {};
  for (const c of sortedCourses) {
    courseSummaryRows[c] = cursorRow++;
  }
  const courseSummaryTotalRow = cursorRow++;
  cursorRow++; // blank row

  // Summary block 2: By tariff (counts)
  const tariffCntHdrRow = cursorRow++;
  const tariffCnt4SRow = cursorRow++;
  const tariffCnt3WRow = cursorRow++;
  const tariffCntTotalRow = cursorRow++;
  cursorRow++; // blank row

  // Summary block 3: By tariff (amounts ₸)
  const tariffSumHdrRow = cursorRow++;
  const tariffSum4SRow = cursorRow++;
  const tariffSum3WRow = cursorRow++;
  const tariffSumTotalRow = cursorRow++;
  cursorRow++; // blank row

  // Summary block 4: Rate table per 1 student (used by all INDEX/MATCH formulas!)
  const rateHdrRow = cursorRow++;
  const rate4SRow = cursorRow++;
  const rate3WRow = cursorRow++;
  const ratePctRow = cursorRow++;
  cursorRow++; // blank row

  // Signatories (5 rows)
  const sigStartRow = cursorRow;
  cursorRow += 5;

  // Optional unresolved groups block if DRAFT
  const allUnresolved = months.flatMap((m) =>
    (m.unresolvedGroups || []).map((u) => ({ month: m.monthLabelTitle, ...u }))
  );
  let unresolvedStartRow: number | null = null;
  if (allUnresolved.length > 0) {
    cursorRow++;
    unresolvedStartRow = cursorRow;
    cursorRow += 2 + allUnresolved.length;
  }

  cursorRow += 2; // blank rows before ИТОГО ЗА ПЕРИОД
  const periodTitleRow = cursorRow++;
  const periodHdrRow = cursorRow++;
  const periodFirstMonthRow = cursorRow;
  const periodLastMonthRow = periodFirstMonthRow + months.length - 1;
  const periodTotalRow = periodLastMonthRow + 1;

  // Track totals for verification
  const monthTotals: Record<string, number> = {};

  // Render each month block (left to right)
  months.forEach((m, bIdx) => {
    const c0 = bIdx * 8 + 1;
    const L = (offset: number) => colLetter(c0 + offset);

    // Precompute exact rates for cached formula values
    const r4S = {
      std: computeStipendAmount('4S', 'Обычная', m.rates).amount,
      enh: computeStipendAmount('4S', 'Повышенная', m.rates).amount,
      orp: computeStipendAmount('4S', 'Сирота', m.rates).amount,
      dis: computeStipendAmount('4S', 'Инвалид', m.rates).amount,
    };
    const r3W = {
      std: computeStipendAmount('3W', 'Обычная', m.rates).amount,
      enh: computeStipendAmount('3W', 'Повышенная', m.rates).amount,
      orp: computeStipendAmount('3W', 'Сирота', m.rates).amount,
      dis: computeStipendAmount('3W', 'Инвалид', m.rates).amount,
    };

    // Row 1: Kazakh name | Emblem | Russian name
    ws.mergeCells(1, c0, 1, c0 + 1);
    ws.mergeCells(1, c0 + 3, 1, c0 + 6);
    const kzCell = ws.getCell(1, c0);
    kzCell.value = 'ЕУРАЗИЯ\nТЕХНИКА-ЭКОНОМИКАЛЫҚ\nКОЛЛЕДЖІ';
    kzCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1F3A6E' } };
    kzCell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };

    const ruCell = ws.getCell(1, c0 + 3);
    ruCell.value = 'ЕВРАЗИЙСКИЙ\nТЕХНИКО-ЭКОНОМИЧЕСКИЙ\nКОЛЛЕДЖ';
    ruCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1F3A6E' } };
    ruCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    if (emblemImageId !== null) {
      ws.addImage(emblemImageId, {
        tl: { col: c0 + 2 - 1 + 0.25, row: 0.1 },
        ext: { width: 42, height: 42 },
      });
    }

    // Row 2: Title
    ws.mergeCells(2, c0, 2, c0 + 6);
    const titleCell = ws.getCell(2, c0);
    titleCell.value =
      m.status === 'DRAFT'
        ? 'ЧЕРНОВИК — О назначении стипендии'
        : m.isPreliminary || input.showPreliminaryBanner
        ? 'О назначении стипендии (Предварительно)'
        : 'О назначении стипендии';
    titleCell.font = {
      name: 'Calibri',
      size: 12,
      bold: true,
      color: { argb: m.status === 'DRAFT' ? 'FFB91C1C' : 'FF1F3A6E' },
    };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

    // Row 3: Subtitle + Date
    ws.mergeCells(3, c0, 3, c0 + 4);
    ws.mergeCells(3, c0 + 5, 3, c0 + 6);
    const subCell = ws.getCell(3, c0);
    subCell.value = `Список на стипендию: ${m.monthLabelLower}${m.sourceLabel ? ` (${m.sourceLabel})` : ''}`;
    subCell.font = { name: 'Calibri', size: 10, bold: true };
    subCell.alignment = { horizontal: 'left', vertical: 'middle' };

    const dateCell = ws.getCell(3, c0 + 5);
    dateCell.value = m.docDate;
    dateCell.font = { name: 'Calibri', size: 10, bold: true };
    dateCell.alignment = { horizontal: 'right', vertical: 'middle' };
    dateCell.numFmt = 'DD.MM.YYYY';

    // Optional draft banner row
    if (draftBannerRow !== null) {
      ws.mergeCells(draftBannerRow, c0, draftBannerRow, c0 + 6);
      const dbCell = ws.getCell(draftBannerRow, c0);
      dbCell.value =
        m.status === 'DRAFT'
          ? 'ЧЕРНОВИК: имеются группы со статусом «Рано» или «Проверить»'
          : 'Утверждённый месяц';
      dbCell.font = {
        name: 'Calibri',
        size: 10,
        bold: true,
        color: { argb: m.status === 'DRAFT' ? 'FF991B1B' : 'FF166534' },
      };
      dbCell.fill =
        m.status === 'DRAFT'
          ? FILL_DRAFT_WARN
          : { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      dbCell.alignment = { horizontal: 'center', vertical: 'middle' };
    }

    // Course banner rows
    for (const cs of courseRowStarts) {
      ws.mergeCells(cs.row, c0, cs.row, c0 + 6);
      const cell = ws.getCell(cs.row, c0);
      cell.value = `${cs.course} курс`;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = FILL_COURSE;
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    }

    // Accumulators for cached totals
    const courseTotalsCache: Record<number, { cnt: number; std: number; enh: number; orp: number; dis: number; sum: number }> = {};
    for (const c of sortedCourses) {
      courseTotalsCache[c] = { cnt: 0, std: 0, enh: 0, orp: 0, dis: 0, sum: 0 };
    }
    const tariffCntCache = {
      '4S': { std: 0, enh: 0, orp: 0, dis: 0 },
      '3W': { std: 0, enh: 0, orp: 0, dis: 0 },
    };

    // Group sections
    for (const gl of groupLayouts) {
      const mMap = gl.byMonthStudent.get(m.monthKey) || new Map<string, MonthlyStipendRecipient>();

      // Group header row
      ws.mergeCells(gl.headerRow, c0, gl.headerRow, c0 + 4);
      const gNameCell = ws.getCell(gl.headerRow, c0);
      gNameCell.value = gl.groupName;
      gNameCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF1F3A6E' } };
      gNameCell.fill = FILL_GROUP_HDR;
      gNameCell.alignment = { horizontal: 'left', vertical: 'middle' };

      const tLbl = ws.getCell(gl.headerRow, c0 + 5);
      tLbl.value = 'Тариф:';
      tLbl.font = { name: 'Calibri', size: 10, bold: true };
      tLbl.fill = FILL_GROUP_HDR;
      tLbl.alignment = { horizontal: 'right', vertical: 'middle' };

      const tVal = ws.getCell(gl.headerRow, c0 + 6);
      tVal.value = gl.meta.tariff;
      tVal.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F3A6E' } };
      tVal.fill = FILL_GROUP_HDR;
      tVal.alignment = { horizontal: 'center', vertical: 'middle' };

      for (let k = 0; k < 7; k++) {
        ws.getCell(gl.headerRow, c0 + k).border = THIN_BORDER;
      }

      // Description row
      ws.mergeCells(gl.descRow, c0, gl.descRow, c0 + 6);
      const dCell = ws.getCell(gl.descRow, c0);
      dCell.value = formatGroupDescriptionLine(gl.meta);
      dCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF334155' } };
      dCell.fill = FILL_SUB_HDR;
      dCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      for (let k = 0; k < 7; k++) ws.getCell(gl.descRow, c0 + k).border = THIN_BORDER;

      // Column headers
      const colTitles = ['№', 'ФИО', 'ИИН', 'Вид', 'Надбавка', 'Примечание', 'Сумма, ₸'];
      colTitles.forEach((t, k) => {
        const cell = ws.getCell(gl.colHdrRow, c0 + k);
        cell.value = t;
        cell.font = { name: 'Calibri', size: 9, bold: true };
        cell.fill = FILL_SUB_HDR;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = THIN_BORDER;
      });

      // Student rows (aligned by unified student list!)
      let seqNo = 0;
      let gStd = 0;
      let gEnh = 0;
      let gOrp = 0;
      let gDis = 0;
      let gSum = 0;

      gl.students.forEach((st, sIdx) => {
        const rr = gl.startRow + sIdx;
        const rec = mMap.get(st.key);
        if (!rec) {
          // Student did not receive stipend in this month -> empty cells, no №
          for (let k = 0; k < 7; k++) {
            const cell = ws.getCell(rr, c0 + k);
            cell.value = null;
            cell.border = THIN_BORDER;
          }
          return;
        }

        seqNo++;
        const computed = computeStipendAmount(gl.meta.tariff, rec.kind, m.rates);
        const amt = computed.amount;
        gSum += amt;
        if (rec.kind === 'Обычная') gStd++;
        else if (rec.kind === 'Повышенная') gEnh++;
        else if (rec.kind === 'Сирота') gOrp++;
        else if (rec.kind === 'Инвалид') gDis++;

        const rowFill =
          rec.kind === 'Повышенная'
            ? FILL_ENHANCED
            : rec.kind === 'Сирота' || rec.kind === 'Инвалид'
            ? FILL_SOCIAL
            : undefined;

        const cNo = ws.getCell(rr, c0);
        cNo.value = seqNo;
        cNo.alignment = { horizontal: 'center', vertical: 'middle' };

        const cFio = ws.getCell(rr, c0 + 1);
        cFio.value = rec.fullName;
        cFio.alignment = { horizontal: 'left', vertical: 'middle' };

        const cIin = ws.getCell(rr, c0 + 2);
        cIin.value = String(rec.iin || '').trim();
        cIin.numFmt = '@';
        cIin.alignment = { horizontal: 'center', vertical: 'middle' };

        const cKind = ws.getCell(rr, c0 + 3);
        cKind.value = rec.kind;
        cKind.alignment = { horizontal: 'center', vertical: 'middle' };

        const cMk = ws.getCell(rr, c0 + 4);
        if (computed.markupPct > 0) {
          cMk.value = computed.markupPct / 100;
          cMk.numFmt = '0%';
        } else {
          cMk.value = null;
        }
        cMk.alignment = { horizontal: 'center', vertical: 'middle' };

        const cNote = ws.getCell(rr, c0 + 5);
        cNote.value = rec.note || null;
        cNote.alignment = { horizontal: 'left', vertical: 'middle' };

        const cAmt = ws.getCell(rr, c0 + 6);
        cAmt.value = {
          formula: `INDEX($${L(2)}$${rate4SRow}:$${L(5)}$${rate3WRow},IF($${L(6)}$${gl.headerRow}="3W",2,1),MATCH(${L(3)}${rr},$${L(2)}$${rateHdrRow}:$${L(5)}$${rateHdrRow},0))`,
          result: amt,
        };
        cAmt.numFmt = '#,##0';
        cAmt.alignment = { horizontal: 'right', vertical: 'middle' };

        for (let k = 0; k < 7; k++) {
          const cell = ws.getCell(rr, c0 + k);
          cell.font = { name: 'Calibri', size: 10, bold: k === 6 };
          cell.border = THIN_BORDER;
          if (rowFill && k !== 5) cell.fill = rowFill;
        }
      });

      // Group summary header
      const totTitles = ['Тариф', 'Кол-во студентов', 'Обычная', 'Повышенная', 'Сироты', 'Инвалиды', 'Сумма, ₸'];
      totTitles.forEach((t, k) => {
        const cell = ws.getCell(gl.totHdrRow, c0 + k);
        cell.value = t;
        cell.font = { name: 'Calibri', size: 9, bold: true };
        cell.fill = FILL_SUB_HDR;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = THIN_BORDER;
      });

      // Group summary formulas row
      const gCnt = gStd + gEnh + gOrp + gDis;
      ws.getCell(gl.totRow, c0).value = { formula: `${L(6)}${gl.headerRow}`, result: gl.meta.tariff };
      ws.getCell(gl.totRow, c0 + 1).value = {
        formula: `SUM(${L(2)}${gl.totRow}:${L(5)}${gl.totRow})`,
        result: gCnt,
      };
      ws.getCell(gl.totRow, c0 + 2).value = {
        formula: `COUNTIF(${L(3)}${gl.startRow}:${L(3)}${gl.endRow},"Обычная")`,
        result: gStd,
      };
      ws.getCell(gl.totRow, c0 + 3).value = {
        formula: `COUNTIF(${L(3)}${gl.startRow}:${L(3)}${gl.endRow},"Повышенная")`,
        result: gEnh,
      };
      ws.getCell(gl.totRow, c0 + 4).value = {
        formula: `COUNTIF(${L(3)}${gl.startRow}:${L(3)}${gl.endRow},"Сирота")`,
        result: gOrp,
      };
      ws.getCell(gl.totRow, c0 + 5).value = {
        formula: `COUNTIF(${L(3)}${gl.startRow}:${L(3)}${gl.endRow},"Инвалид")`,
        result: gDis,
      };
      ws.getCell(gl.totRow, c0 + 6).value = {
        formula: `SUM(${L(6)}${gl.startRow}:${L(6)}${gl.endRow})`,
        result: gSum,
      };

      for (let k = 0; k < 7; k++) {
        const cell = ws.getCell(gl.totRow, c0 + k);
        cell.font = { name: 'Calibri', size: 10, bold: true };
        cell.fill = FILL_GROUP_HDR;
        cell.border = THIN_BORDER;
        cell.alignment = { horizontal: k === 6 ? 'right' : 'center', vertical: 'middle' };
        if (k === 6) cell.numFmt = '#,##0';
      }

      // Accumulate into course & tariff caches
      courseTotalsCache[gl.course].cnt += gCnt;
      courseTotalsCache[gl.course].std += gStd;
      courseTotalsCache[gl.course].enh += gEnh;
      courseTotalsCache[gl.course].orp += gOrp;
      courseTotalsCache[gl.course].dis += gDis;
      courseTotalsCache[gl.course].sum += gSum;

      tariffCntCache[gl.meta.tariff].std += gStd;
      tariffCntCache[gl.meta.tariff].enh += gEnh;
      tariffCntCache[gl.meta.tariff].orp += gOrp;
      tariffCntCache[gl.meta.tariff].dis += gDis;
    }

    // 1. Summary by course
    const cHdrs = ['Курс', 'Кол-во студентов', 'Обычная', 'Повышенная', 'Сироты', 'Инвалиды', 'Сумма, ₸'];
    cHdrs.forEach((h, k) => {
      const cell = ws.getCell(courseSummaryHdrRow, c0 + k);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 9, bold: true };
      cell.fill = FILL_GROUP_HDR;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = THIN_BORDER;
    });

    let totalCnt = 0;
    let totalStd = 0;
    let totalEnh = 0;
    let totalOrp = 0;
    let totalDis = 0;
    let totalSum = 0;

    for (const c of sortedCourses) {
      const cr = courseSummaryRows[c];
      const gRows = groupLayouts.filter((g) => g.course === c).map((g) => g.totRow);
      const cache = courseTotalsCache[c];
      totalCnt += cache.cnt;
      totalStd += cache.std;
      totalEnh += cache.enh;
      totalOrp += cache.orp;
      totalDis += cache.dis;
      totalSum += cache.sum;

      ws.getCell(cr, c0).value = `${c} курс`;
      const sumCols = [cache.cnt, cache.std, cache.enh, cache.orp, cache.dis, cache.sum];
      sumCols.forEach((val, idx) => {
        const col = c0 + 1 + idx;
        const colL = L(1 + idx);
        const formula = gRows.length > 0 ? gRows.map((gr) => `${colL}${gr}`).join('+') : '0';
        const cell = ws.getCell(cr, col);
        cell.value = { formula, result: val };
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: idx === 5 ? 'right' : 'center', vertical: 'middle' };
      });
      for (let k = 0; k < 7; k++) {
        const cell = ws.getCell(cr, c0 + k);
        cell.font = { name: 'Calibri', size: 10, bold: k === 0 || k === 6 };
        cell.border = THIN_BORDER;
      }
    }

    // ВСЕГО row
    const firstCourseRow = sortedCourses.length > 0 ? courseSummaryRows[sortedCourses[0]] : courseSummaryHdrRow;
    const lastCourseRow = sortedCourses.length > 0 ? courseSummaryRows[sortedCourses[sortedCourses.length - 1]] : courseSummaryHdrRow;
    ws.getCell(courseSummaryTotalRow, c0).value = 'ВСЕГО';
    [totalCnt, totalStd, totalEnh, totalOrp, totalDis, totalSum].forEach((val, idx) => {
      const colL = L(1 + idx);
      const cell = ws.getCell(courseSummaryTotalRow, c0 + 1 + idx);
      cell.value = {
        formula: sortedCourses.length > 0 ? `SUM(${colL}${firstCourseRow}:${colL}${lastCourseRow})` : '0',
        result: val,
      };
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: idx === 5 ? 'right' : 'center', vertical: 'middle' };
    });
    for (let k = 0; k < 7; k++) {
      const cell = ws.getCell(courseSummaryTotalRow, c0 + k);
      cell.font = { name: 'Calibri', size: 10, bold: true };
      cell.fill = FILL_GROUP_HDR;
      cell.border = THIN_BORDER;
    }

    monthTotals[m.monthKey] = totalSum;

    // 2. By tariff (counts)
    ['Тариф', 'Количество студентов', 'Обычная', 'Повышенная', 'Сирота', 'Инвалид', 'Всего'].forEach((h, k) => {
      const cell = ws.getCell(tariffCntHdrRow, c0 + k);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 9, bold: true };
      cell.fill = FILL_GROUP_HDR;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = THIN_BORDER;
    });

    const writeTariffCntRow = (rowNum: number, code: StipendTariffCode, label: string) => {
      const tc = tariffCntCache[code];
      const tot = tc.std + tc.enh + tc.orp + tc.dis;
      ws.getCell(rowNum, c0).value = code;
      ws.getCell(rowNum, c0 + 1).value = label;
      [tc.std, tc.enh, tc.orp, tc.dis].forEach((val, idx) => {
        const colL = L(2 + idx);
        const cell = ws.getCell(rowNum, c0 + 2 + idx);
        cell.value = {
          formula: `SUMIF($${L(0)}$${firstGroupRow}:$${L(0)}$${lastGroupTotRow},"${code}",$${colL}$${firstGroupRow}:$${colL}$${lastGroupTotRow})`,
          result: val,
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });
      const cTot = ws.getCell(rowNum, c0 + 6);
      cTot.value = { formula: `SUM(${L(2)}${rowNum}:${L(5)}${rowNum})`, result: tot };
      cTot.alignment = { horizontal: 'center', vertical: 'middle' };
      for (let k = 0; k < 7; k++) {
        const cell = ws.getCell(rowNum, c0 + k);
        cell.font = { name: 'Calibri', size: 10, bold: k === 0 || k === 6 };
        cell.border = THIN_BORDER;
      }
    };
    writeTariffCntRow(tariffCnt4SRow, '4S', 'Специалисты среднего звена');
    writeTariffCntRow(tariffCnt3WRow, '3W', 'Рабочие квалификации');

    ws.getCell(tariffCntTotalRow, c0).value = 'ВСЕГО';
    [totalStd, totalEnh, totalOrp, totalDis, totalCnt].forEach((val, idx) => {
      const colL = L(2 + idx);
      const cell = ws.getCell(tariffCntTotalRow, c0 + 2 + idx);
      cell.value = { formula: `SUM(${colL}${tariffCnt4SRow}:${colL}${tariffCnt3WRow})`, result: val };
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    for (let k = 0; k < 7; k++) {
      const cell = ws.getCell(tariffCntTotalRow, c0 + k);
      cell.font = { name: 'Calibri', size: 10, bold: true };
      cell.fill = FILL_GROUP_HDR;
      cell.border = THIN_BORDER;
    }

    // 3. By tariff (amounts ₸)
    ['Тариф', 'Сумма за месяц, ₸', 'Обычная', 'Повышенная', 'Сирота', 'Инвалид', 'Всего, ₸'].forEach((h, k) => {
      const cell = ws.getCell(tariffSumHdrRow, c0 + k);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 9, bold: true };
      cell.fill = FILL_GROUP_HDR;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = THIN_BORDER;
    });

    const sum4S = [
      tariffCntCache['4S'].std * r4S.std,
      tariffCntCache['4S'].enh * r4S.enh,
      tariffCntCache['4S'].orp * r4S.orp,
      tariffCntCache['4S'].dis * r4S.dis,
    ];
    const sum3W = [
      tariffCntCache['3W'].std * r3W.std,
      tariffCntCache['3W'].enh * r3W.enh,
      tariffCntCache['3W'].orp * r3W.orp,
      tariffCntCache['3W'].dis * r3W.dis,
    ];

    const writeTariffSumRow = (
      rowNum: number,
      cntRow: number,
      rateRow: number,
      code: StipendTariffCode,
      label: string,
      vals: number[]
    ) => {
      const rowTot = vals.reduce((a, b) => a + b, 0);
      ws.getCell(rowNum, c0).value = code;
      ws.getCell(rowNum, c0 + 1).value = label;
      vals.forEach((val, idx) => {
        const colL = L(2 + idx);
        const cell = ws.getCell(rowNum, c0 + 2 + idx);
        cell.value = { formula: `${colL}${cntRow}*${colL}${rateRow}`, result: val };
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      });
      const cTot = ws.getCell(rowNum, c0 + 6);
      cTot.value = { formula: `SUM(${L(2)}${rowNum}:${L(5)}${rowNum})`, result: rowTot };
      cTot.numFmt = '#,##0';
      cTot.alignment = { horizontal: 'right', vertical: 'middle' };
      for (let k = 0; k < 7; k++) {
        const cell = ws.getCell(rowNum, c0 + k);
        cell.font = { name: 'Calibri', size: 10, bold: k === 0 || k === 6 };
        cell.border = THIN_BORDER;
      }
    };
    writeTariffSumRow(tariffSum4SRow, tariffCnt4SRow, rate4SRow, '4S', 'Специалисты среднего звена', sum4S);
    writeTariffSumRow(tariffSum3WRow, tariffCnt3WRow, rate3WRow, '3W', 'Рабочие квалификации', sum3W);

    ws.getCell(tariffSumTotalRow, c0).value = 'ВСЕГО';
    [
      sum4S[0] + sum3W[0],
      sum4S[1] + sum3W[1],
      sum4S[2] + sum3W[2],
      sum4S[3] + sum3W[3],
      totalSum,
    ].forEach((val, idx) => {
      const colL = L(2 + idx);
      const cell = ws.getCell(tariffSumTotalRow, c0 + 2 + idx);
      cell.value = { formula: `SUM(${colL}${tariffSum4SRow}:${colL}${tariffSum3WRow})`, result: val };
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    });
    for (let k = 0; k < 7; k++) {
      const cell = ws.getCell(tariffSumTotalRow, c0 + k);
      cell.font = { name: 'Calibri', size: 10, bold: true };
      cell.fill = FILL_GROUP_HDR;
      cell.border = THIN_BORDER;
    }

    // 4. Rate table per 1 student
    ['Тариф', 'Размер на одного студента, ₸', 'Обычная', 'Повышенная', 'Сирота', 'Инвалид', 'База, ₸'].forEach(
      (h, k) => {
        const cell = ws.getCell(rateHdrRow, c0 + k);
        cell.value = h;
        cell.font = { name: 'Calibri', size: 9, bold: true };
        cell.fill = FILL_GROUP_HDR;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = THIN_BORDER;
      }
    );

    const writeRateRow = (
      rowNum: number,
      code: StipendTariffCode,
      label: string,
      baseVal: number,
      cached: [number, number, number, number]
    ) => {
      ws.getCell(rowNum, c0).value = code;
      ws.getCell(rowNum, c0 + 1).value = label;
      cached.forEach((val, idx) => {
        const colL = L(2 + idx);
        const cell = ws.getCell(rowNum, c0 + 2 + idx);
        cell.value = {
          formula: `ROUND($${L(6)}${rowNum}*(1+${colL}$${ratePctRow}),0)`,
          result: val,
        };
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      });
      const cBase = ws.getCell(rowNum, c0 + 6);
      cBase.value = baseVal;
      cBase.numFmt = '#,##0';
      cBase.fill = FILL_EDITABLE;
      cBase.alignment = { horizontal: 'right', vertical: 'middle' };
      for (let k = 0; k < 7; k++) {
        const cell = ws.getCell(rowNum, c0 + k);
        cell.font = { name: 'Calibri', size: 10, bold: k === 0 || k === 6 };
        cell.border = THIN_BORDER;
      }
    };
    writeRateRow(rate4SRow, '4S', 'Специалисты среднего звена', m.rates.base4S, [
      r4S.std,
      r4S.enh,
      r4S.orp,
      r4S.dis,
    ]);
    writeRateRow(rate3WRow, '3W', 'Рабочие квалификации', m.rates.base3W, [
      r3W.std,
      r3W.enh,
      r3W.orp,
      r3W.dis,
    ]);

    ws.getCell(ratePctRow, c0 + 1).value = 'Надбавка';
    ws.getCell(ratePctRow, c0 + 1).font = { name: 'Calibri', size: 9, bold: true };
    [
      m.rates.markupStandardPct / 100,
      m.rates.markupEnhancedPct / 100,
      m.rates.markupOrphanPct / 100,
      m.rates.markupDisabilityPct / 100,
    ].forEach((pct, idx) => {
      const cell = ws.getCell(ratePctRow, c0 + 2 + idx);
      cell.value = pct;
      cell.numFmt = '0%';
      cell.fill = FILL_EDITABLE;
      cell.font = { name: 'Calibri', size: 10, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = THIN_BORDER;
    });

    // 5. Signatories (5 rows)
    const sigLines =
      m.rawSignatoryLines && m.rawSignatoryLines.length === 5
        ? m.rawSignatoryLines
        : formatSignatoryRows(m.signatories);
    sigLines.forEach((txt, sIdx) => {
      const sr = sigStartRow + sIdx;
      ws.mergeCells(sr, c0, sr, c0 + 6);
      const cell = ws.getCell(sr, c0);
      cell.value = txt;
      cell.font = { name: 'Calibri', size: 10, bold: sIdx === 1 || sIdx === 3 };
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });
  });

  // Unresolved groups block (if DRAFT)
  if (unresolvedStartRow !== null && allUnresolved.length > 0) {
    ws.mergeCells(unresolvedStartRow, 1, unresolvedStartRow, 7);
    const uh = ws.getCell(unresolvedStartRow, 1);
    uh.value = 'ГРУППЫ БЕЗ РЕШЕНИЯ (ЧЕРНОВИК)';
    uh.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF991B1B' } };
    uh.fill = FILL_DRAFT_WARN;
    ws.getCell(unresolvedStartRow + 1, 1).value = '№';
    ws.getCell(unresolvedStartRow + 1, 2).value = 'Группа';
    ws.getCell(unresolvedStartRow + 1, 3).value = 'Месяц';
    ws.mergeCells(unresolvedStartRow + 1, 4, unresolvedStartRow + 1, 7);
    ws.getCell(unresolvedStartRow + 1, 4).value = 'Причина';
    allUnresolved.forEach((u, idx) => {
      const rr = unresolvedStartRow! + 2 + idx;
      ws.getCell(rr, 1).value = idx + 1;
      ws.getCell(rr, 2).value = u.groupName;
      ws.getCell(rr, 3).value = u.month;
      ws.mergeCells(rr, 4, rr, 7);
      ws.getCell(rr, 4).value = u.reason;
      for (let k = 1; k <= 7; k++) ws.getCell(rr, k).border = THIN_BORDER;
    });
  }

  // Final block: ИТОГО ЗА ПЕРИОД (chronological: earliest -> latest)
  const chronoMonths = [...months].reverse();
  const periodTitle =
    chronoMonths.length === 1
      ? `ИТОГО ЗА ПЕРИОД: ${chronoMonths[0].monthLabelLower}`
      : `ИТОГО ЗА ПЕРИОД: ${chronoMonths[0].monthLabelLower} – ${chronoMonths[chronoMonths.length - 1].monthLabelLower}`;

  ws.mergeCells(periodTitleRow, 1, periodTitleRow, 7);
  const ptCell = ws.getCell(periodTitleRow, 1);
  ptCell.value = periodTitle;
  ptCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  ptCell.fill = FILL_COURSE;
  ptCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(periodTitleRow).height = 22;

  ['№', 'Месяц', 'Обычная', 'Повышенная', 'Сироты', 'Инвалиды', 'Сумма, ₸'].forEach((h, k) => {
    const cell = ws.getCell(periodHdrRow, 1 + k);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 9, bold: true };
    cell.fill = FILL_GROUP_HDR;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = THIN_BORDER;
  });

  let grandTotalKzt = 0;
  chronoMonths.forEach((m, idx) => {
    const rr = periodFirstMonthRow + idx;
    // Find which horizontal block index this month occupies
    const bIdx = months.findIndex((x) => x.monthKey === m.monthKey);
    const c0 = bIdx * 8 + 1;
    const L = (offset: number) => colLetter(c0 + offset);

    const cnt = m.recipients.length;
    const std = m.recipients.filter((r) => r.kind === 'Обычная').length;
    const enh = m.recipients.filter((r) => r.kind === 'Повышенная').length;
    const orp = m.recipients.filter((r) => r.kind === 'Сирота').length;
    const dis = m.recipients.filter((r) => r.kind === 'Инвалид').length;
    const sum = monthTotals[m.monthKey] || 0;
    grandTotalKzt += sum;

    ws.getCell(rr, 1).value = idx + 1;
    ws.getCell(rr, 1).alignment = { horizontal: 'center', vertical: 'middle' };

    ws.getCell(rr, 2).value = {
      formula: `"${m.monthLabelTitle}, студентов: "&${L(1)}${courseSummaryTotalRow}`,
      result: `${m.monthLabelTitle}, студентов: ${cnt}`,
    };
    ws.getCell(rr, 3).value = { formula: `${L(2)}${courseSummaryTotalRow}`, result: std };
    ws.getCell(rr, 4).value = { formula: `${L(3)}${courseSummaryTotalRow}`, result: enh };
    ws.getCell(rr, 5).value = { formula: `${L(4)}${courseSummaryTotalRow}`, result: orp };
    ws.getCell(rr, 6).value = { formula: `${L(5)}${courseSummaryTotalRow}`, result: dis };
    ws.getCell(rr, 7).value = { formula: `${L(6)}${courseSummaryTotalRow}`, result: sum };

    for (let k = 1; k <= 7; k++) {
      const cell = ws.getCell(rr, k);
      cell.font = { name: 'Calibri', size: 10, bold: k === 7 };
      cell.border = THIN_BORDER;
      if (k >= 3) {
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: k === 7 ? 'right' : 'center', vertical: 'middle' };
      }
    }
  });

  ws.getCell(periodTotalRow, 2).value = 'Сумма за период';
  ws.getCell(periodTotalRow, 7).value = {
    formula: `SUM(G${periodFirstMonthRow}:G${periodLastMonthRow})`,
    result: grandTotalKzt,
  };
  for (let k = 1; k <= 7; k++) {
    const cell = ws.getCell(periodTotalRow, k);
    cell.font = { name: 'Calibri', size: 10, bold: true };
    cell.fill = FILL_GROUP_HDR;
    cell.border = THIN_BORDER;
    if (k === 7) {
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    }
  }

  const outBuf = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(outBuf),
    grandTotalKzt,
    monthTotals,
  };
}
