import ExcelJS from 'exceljs';

export type PracticeKindValue = 'PRODUCTION' | 'EDUCATIONAL';

export interface ParsedPracticeOutcomeRow {
  code: string;
  groupName: string;
  roCode: string;
  hours: number | null;
  textKk: string;
  textRu: string;
  note: string;
}

export interface ParsedPracticeRow {
  code: string;
  kind: PracticeKindValue;
  groupName: string;
  course: number;
  semester: number;
  rupSemester: number;
  groupLangExcel: 'kk' | 'ru';
  moduleNum: number;
  moduleCodeExcel: string;
  titleKk: string;
  titleRu: string;
  moduleTitleKk: string;
  moduleTitleRu: string;
  roCodesText: string;
  hoursTotal: number;
  controlRaw: string;
  startDate: string;
  endDate: string;
  dateAccuracy: string;
  note: string;
  checkHoursFlag: boolean;
  outcomes: ParsedPracticeOutcomeRow[];
}

/**
 * Normalizes group name by collapsing/removing spaces and standardizing hyphens ONLY.
 * Strictly distinguishes МОПУАТ vs МОПУАТО and МТОРЭ vs МТОРАЭ (never fuzzy-guesses!).
 */
export function normalizeGroupLookupKey(name: string): string {
  return (name || '')
    .trim()
    .toUpperCase()
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, '');
}

export function isMixedPracticeControl(controlRaw: string | null | undefined): boolean {
  const s = (controlRaw || '').trim().toLowerCase();
  if (!s) return false;
  const hasExam = /экзамен|емтихан/.test(s);
  const hasCredit = /зач|сынақ/.test(s);
  return hasExam && hasCredit;
}

export function formatPracticeControlLabel(
  controlRaw: string | null | undefined,
  lang: 'kk' | 'ru' = 'ru'
): string {
  const s = (controlRaw || '').trim();
  if (!s) return lang === 'kk' ? 'Көрсетілмеген' : 'Не указан';
  const low = s.toLowerCase();
  if (low === 'зачёт' || low === 'зачет') return lang === 'kk' ? 'Сынақ' : 'Зачёт';
  if (low === 'экзамен') return lang === 'kk' ? 'Емтихан' : 'Экзамен';
  return s;
}

export function mapPracticeControlToForm(
  controlRaw: string | null | undefined
): { controlForm: 'EXAM' | 'DIFF_CREDIT' | 'PRACTICE'; autoStatementAllowed: boolean } {
  const s = (controlRaw || '').trim().toLowerCase();
  if (!s) return { controlForm: 'PRACTICE', autoStatementAllowed: true };
  if (isMixedPracticeControl(s)) {
    return { controlForm: 'PRACTICE', autoStatementAllowed: false };
  }
  if (/экзамен|емтихан/.test(s)) return { controlForm: 'EXAM', autoStatementAllowed: true };
  if (/зач|сынақ/.test(s)) return { controlForm: 'DIFF_CREDIT', autoStatementAllowed: true };
  return { controlForm: 'PRACTICE', autoStatementAllowed: true };
}

export function formatPracticeDateRange(params: {
  startDate?: string | null;
  endDate?: string | null;
  dateAccuracy?: string | null;
}): string {
  const st = (params.startDate || '').trim();
  const en = (params.endDate || '').trim();
  const acc = (params.dateAccuracy || '').trim().toLowerCase();
  if (!st && !en) return '';
  const approx = acc.includes('рассчитан') ? ' (примерно)' : '';
  if (st && en) return `${st} – ${en}${approx}`;
  if (st) return `с ${st}${approx}`;
  return en;
}

export function formatPracticeDisplayTitle(params: {
  titleKk: string;
  titleRu: string;
  moduleNum: number;
  kind: PracticeKindValue;
  roCodesText?: string | null;
  groupLanguage?: string | null;
}): { title: string; moduleCode: string; roLabel: string } {
  const isKk = (params.groupLanguage || 'ru').toLowerCase() === 'kk';
  const moduleCode = isKk ? `КМ ${params.moduleNum}` : `ПМ ${params.moduleNum}`;
  const fallbackTitle =
    params.kind === 'PRODUCTION'
      ? isKk
        ? `${moduleCode}. Өндірістік тәжірибе`
        : `${moduleCode}. Производственная практика`
      : isKk
      ? `${moduleCode}. Оқу тәжірибе`
      : `${moduleCode}. Учебная практика`;
  const title = (isKk ? params.titleKk : params.titleRu)?.trim() || fallbackTitle;
  const rawRo = (params.roCodesText || '').trim();
  const roLabel = rawRo
    ? rawRo
        .split(/[,;]+/)
        .map((c) => c.trim())
        .filter(Boolean)
        .map((c) => (isKk ? `ОН ${c.replace(/^(?:ОН|РО)\s*/i, '')}` : `РО ${c.replace(/^(?:ОН|РО)\s*/i, '')}`))
        .join(', ')
    : '';
  return { title, moduleCode, roLabel };
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    const dd = String(val.getDate()).padStart(2, '0');
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const yyyy = val.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }
  if (typeof val === 'object' && val !== null && 'richText' in val) {
    const rt = (val as { richText: Array<{ text: string }> }).richText;
    return rt.map((x) => x.text).join('').trim();
  }
  if (typeof val === 'object' && val !== null && 'result' in val) {
    return cellToString((val as { result: unknown }).result);
  }
  return String(val).trim();
}

function cellToIntOrNull(val: unknown): number | null {
  const s = cellToString(val).replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Parses official ETEC Excel workbook "Производственная_практика_по_группам.xlsx"
 * reading strictly ONLY sheets "Для загрузки" and "РО для загрузки".
 */
export async function parsePracticesWorkbookBuffer(buffer: Buffer | ArrayBuffer): Promise<{
  practices: ParsedPracticeRow[];
  totalOutcomes: number;
  productionCount: number;
  educationalCount: number;
  productionHoursSum: number;
  sem1ProductionCount: number;
  sem2ProductionCount: number;
}> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(buffer as any);

  const mainSheet = wb.getWorksheet('Для загрузки');
  const roSheet = wb.getWorksheet('РО для загрузки');

  if (!mainSheet) {
    throw new Error('В Excel не найден лист «Для загрузки».');
  }

  // Parse outcomes keyed by practice code (ПП-001, УП-001...)
  const outcomesByCode = new Map<string, ParsedPracticeOutcomeRow[]>();
  let totalOutcomes = 0;

  if (roSheet) {
    for (let r = 5; r <= roSheet.rowCount; r++) {
      const row = roSheet.getRow(r);
      const code = cellToString(row.getCell(1).value);
      if (!code) continue;
      const groupName = cellToString(row.getCell(2).value);
      const roCode = cellToString(row.getCell(3).value);
      const note = cellToString(row.getCell(7).value);
      // Respect explicit Excel rule: if note says "не загружать" for hours or cell is empty, keep hours null!
      const rawHours = cellToIntOrNull(row.getCell(4).value);
      const hours = /не загружать/i.test(note) ? null : rawHours;
      const textKk = cellToString(row.getCell(5).value);
      const textRu = cellToString(row.getCell(6).value);

      const item: ParsedPracticeOutcomeRow = {
        code,
        groupName,
        roCode,
        hours,
        textKk,
        textRu,
        note,
      };
      if (!outcomesByCode.has(code)) outcomesByCode.set(code, []);
      outcomesByCode.get(code)!.push(item);
      totalOutcomes++;
    }
  }

  const practices: ParsedPracticeRow[] = [];

  for (let r = 5; r <= mainSheet.rowCount; r++) {
    const row = mainSheet.getRow(r);
    const code = cellToString(row.getCell(1).value);
    if (!code) continue;

    const kindRaw = cellToString(row.getCell(2).value).toLowerCase();
    const kind: PracticeKindValue =
      kindRaw.includes('учебн') || code.toUpperCase().startsWith('УП')
        ? 'EDUCATIONAL'
        : 'PRODUCTION';

    const groupName = cellToString(row.getCell(3).value);
    const course = cellToIntOrNull(row.getCell(4).value) ?? 2;
    const semester = cellToIntOrNull(row.getCell(5).value) ?? 1;
    const rupSemester = cellToIntOrNull(row.getCell(6).value) ?? semester;
    const langRaw = cellToString(row.getCell(7).value).toLowerCase();
    const groupLangExcel: 'kk' | 'ru' = langRaw.startsWith('каз') || langRaw === 'kk' ? 'kk' : 'ru';
    const moduleNum = cellToIntOrNull(row.getCell(8).value) ?? 1;
    const moduleCodeExcel = cellToString(row.getCell(9).value);
    const titleKk = cellToString(row.getCell(10).value);
    const titleRu = cellToString(row.getCell(11).value);
    const moduleTitleKk = cellToString(row.getCell(12).value);
    const moduleTitleRu = cellToString(row.getCell(13).value);
    const roCodesText = cellToString(row.getCell(14).value);
    // Hours strictly from "Часы" column (never sum RO hours!)
    const hoursTotal = cellToIntOrNull(row.getCell(15).value) ?? 0;
    const controlRaw = cellToString(row.getCell(16).value);
    const startDate = cellToString(row.getCell(17).value);
    const endDate = cellToString(row.getCell(18).value);
    const dateAccuracy = cellToString(row.getCell(19).value);
    const note = cellToString(row.getCell(20).value);

    // Explicitly flag the 2 disputed-hours cards mentioned in prompt-practice.md (КМН 9-25-2 ПМ 3, КЮР 9-24-2 ПМ 4 sem 1)
    const normGrp = normalizeGroupLookupKey(groupName);
    const checkHoursFlag =
      (normGrp === 'КМН9-25-2' && moduleNum === 3) ||
      (normGrp === 'КЮР9-24-2' && moduleNum === 4 && semester === 1) ||
      /в тарификации \d+\s*ч/i.test(note);

    practices.push({
      code,
      kind,
      groupName,
      course,
      semester,
      rupSemester,
      groupLangExcel,
      moduleNum,
      moduleCodeExcel,
      titleKk,
      titleRu,
      moduleTitleKk,
      moduleTitleRu,
      roCodesText,
      hoursTotal,
      controlRaw,
      startDate,
      endDate,
      dateAccuracy,
      note,
      checkHoursFlag,
      outcomes: outcomesByCode.get(code) || [],
    });
  }

  const production = practices.filter((p) => p.kind === 'PRODUCTION');
  const educational = practices.filter((p) => p.kind === 'EDUCATIONAL');
  const productionHoursSum = production.reduce((acc, p) => acc + p.hoursTotal, 0);
  const sem1ProductionCount = production.filter((p) => p.semester === 1).length;
  const sem2ProductionCount = production.filter((p) => p.semester === 2).length;

  return {
    practices,
    totalOutcomes,
    productionCount: production.length,
    educationalCount: educational.length,
    productionHoursSum,
    sem1ProductionCount,
    sem2ProductionCount,
  };
}
