import ExcelJS from 'exceljs';
import type { ContingentPaymentStatus, SpecialCategoryCode } from '@/lib/contingent-meta';

export type ContingentOrderType =
  | 'ENROLLMENT'
  | 'COURSE_TRANSFER'
  | 'GROUP_TRANSFER'
  | 'ACADEMIC_LEAVE'
  | 'EXPULSION'
  | 'REINSTATEMENT';

export interface ContingentOrderRef {
  number: string;
  date?: string;
  type: ContingentOrderType;
  reason: string;
}

export interface ContingentImportRow {
  rowNumber: number;
  nobdId?: string;
  iin: string;
  fullName: string;
  email: string;
  phone?: string;
  login: string;
  groupName: string;
  previousGroup?: string;
  curatorName?: string;
  specialtyCode: string;
  specialtyName: string;
  qualificationCode?: string;
  qualificationName?: string;
  educationLevel?: string;
  course: number;
  subgroup: number;
  fundingType: 'STATE_GRANT' | 'PAID';
  fundingSource: 'MB' | 'RB' | 'PAID';
  studyLanguage: 'ru' | 'kk' | 'en';
  studyForm: string;
  status: 'ACTIVE' | 'ACADEMIC_LEAVE' | 'EXPELLED' | 'GRADUATED';
  academicLeaveReason?: string;
  expulsionReason?: string;
  isDualEducation: boolean;
  scholarshipAssigned: boolean;
  scholarshipAmount: number;
  stipendTier?: string;
  tuitionFee: number;
  tuitionPaid: number;
  tuitionDebt: number;
  discountPercent?: number;
  paymentStatus?: ContingentPaymentStatus;
  paymentNote?: string;
  specialCategories: SpecialCategoryCode[];
  notes: string[];
  orders: ContingentOrderRef[];
  admissionYear: number;
  enrollmentOrderNo?: string;
  enrollmentDate?: string;
  graduationDate?: string;
  birthDate?: string;
  gender?: string;
  source?: string;
  iinCorrupted?: boolean;
  errors: string[];
}

export async function generateContingentTemplateXlsx(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Шаблон контингента');

  const headers = [
    'ИИН (12 цифр)',
    'ФИО полностью',
    'Email',
    'Логин (необязательно)',
    'Группа',
    'Код специальности',
    'Курс (1-4)',
    'Подгруппа (1 или 2)',
    'Форма обучения (GRANT или PAID)',
    'Год поступления',
  ];

  const hRow = ws.addRow(headers);
  hRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF182840' },
    };
  });

  ws.addRow([
    '070418550111',
    'Ахметов Данияр Серикович',
    'd.akhmetov@etec.edu.kz',
    'akhmetov_d',
    'МПО 9-24-2',
    '06130100',
    2,
    1,
    'GRANT',
    2024,
  ]);
  ws.addRow([
    '070922650222',
    'Нурланова Аружан Кайратовна',
    'a.nurlanova@etec.edu.kz',
    'nurlanova_a',
    'МПО 9-24-2',
    '06130100',
    2,
    2,
    'PAID',
    2024,
  ]);

  ws.columns = [
    { width: 16 },
    { width: 32 },
    { width: 26 },
    { width: 20 },
    { width: 16 },
    { width: 18 },
    { width: 12 },
    { width: 18 },
    { width: 26 },
    { width: 16 },
  ];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

function decodeTextBuffer(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.alloc(buffer.length - 2);
    for (let i = 2; i < buffer.length - 1; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return swapped.toString('utf16le');
  }
  let zeroCount = 0;
  const sampleLen = Math.min(buffer.length, 200);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) zeroCount++;
  }
  if (zeroCount > sampleLen * 0.25) {
    return buffer.toString('utf16le').replace(/^\uFEFF/, '');
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

function parseDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function cellToString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v.trim();
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const obj = v as unknown as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((r) => (r && typeof r === 'object' ? String((r as { text?: string }).text || '') : ''))
        .join('')
        .trim();
    }
    if (obj.result !== undefined && obj.result !== null) {
      return String(obj.result).trim();
    }
    if (typeof obj.text === 'string') return obj.text.trim();
  }
  return String(cell.text || '').trim();
}

export function sanitizeIin(raw: string): { iin: string; corrupted: boolean } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { iin: '', corrupted: false };
  // Excel scientific notation corruption e.g. "1,00401E+11" or "1.004E+11"
  if (/[eE][+-]?\d+/.test(trimmed)) {
    return { iin: '', corrupted: true };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 12) return { iin: digits, corrupted: false };
  if (digits.length === 11) return { iin: '0' + digits, corrupted: false };
  return { iin: digits, corrupted: digits.length > 0 && digits.length !== 12 };
}

export function normalizePersonName(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/сирота|инвалид|выпустилась/gi, ' ')
    .replace(/(?:^|[^а-яёәіңғүұқөһa-z])(?:дис|до)(?=$|[^а-яёәіңғүұқөһa-z])/gi, ' ')
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-яәіңғүұқөһ\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanDisplayFullName(raw: string): string {
  return String(raw || '')
    .replace(/(?:^|\s)(?:сирота|инвалид|выпустилась)(?=$|\s|[.,;])/gi, ' ')
    .replace(/(?:^|\s)(?:ДИС|ДО)(?=$|\s|[.,;])/g, ' ')
    .replace(/^\d{11,12}\s*[-,.:]?\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeGroupName(raw: string): {
  groupName: string;
  previousGroup?: string;
  isDistanceGroup: boolean;
} {
  let s = String(raw || '')
    .replace(/^Группа:\s*/i, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s || s === '0') {
    return { groupName: 'Без группы', isDistanceGroup: false };
  }

  let previousGroup: string | undefined;
  const afterMatch = s.match(/^(.+?)\s+(?:после|были|был[аи]?)\s+(.+)$/i);
  if (afterMatch) {
    s = afterMatch[1].trim();
    previousGroup = afterMatch[2].trim();
  }

  let isDistanceGroup = false;
  if (/\s+дс$/i.test(s) || /\s+дис$/i.test(s) || /\s+до$/i.test(s)) {
    isDistanceGroup = true;
    s = s.replace(/\s+(?:дс|дис|до)$/i, '').trim();
  }

  // Canonicalize ETEC spacing quirks so Excel & NOBD groups match 1-to-1
  s = s
    .replace(/^МТОРА\s+([ЭСМ])\s+/i, 'МТОРА$1 ')
    .replace(/^МТОР\s+Э\s+/i, 'МТОРЭ ')
    .replace(/^Уи\s+А\s+/i, 'УиА ')
    .replace(/\s+/g, ' ')
    .trim();

  return { groupName: s || 'Без группы', previousGroup, isDistanceGroup };
}

function inferGroupMeta(groupName: string, specText = ''): {
  admissionYear: number;
  course: number;
  language: 'ru' | 'kk' | 'en';
} {
  // Pattern e.g. "МПО 9-25-1" or "МПО 11-24-1" or "КЮР 9-23-2"
  const m = groupName.match(/(9|11)-(\d{2})-(\d)/);
  let admissionYear = 2025;
  let course = 2;
  let language: 'ru' | 'kk' | 'en' = 'ru';

  if (m) {
    const baseGrade = Number(m[1]);
    const yy = Number(m[2]);
    const track = Number(m[3]);
    admissionYear = 2000 + yy;
    // Academic year 2026-2027:
    // 2026 admission -> 1 course, 2025 -> 2 course, 2024 -> 3 course, 2023 -> 4 course
    // For baseGrade=11: 2025 -> 2 course (or 3), 2024 -> 3 course
    const rawCourse = 2027 - admissionYear + (baseGrade === 11 ? 0 : 0);
    course = Math.min(4, Math.max(1, rawCourse));
    // Track 1 is Kazakh division, Track 2/3 is Russian division (unless spec explicitly says otherwise)
    language = track === 1 ? 'kk' : 'ru';
  }

  const lowerSpec = specText.toLowerCase();
  if (lowerSpec.includes('каз отд') || lowerSpec.includes('каз')) {
    language = 'kk';
  } else if (lowerSpec.includes('рус отд') || lowerSpec.includes('рус')) {
    language = 'ru';
  }

  return { admissionYear, course, language };
}

function parseSpecialtyField(raw: string): { code: string; name: string; qualCode?: string; qualName?: string } {
  const clean = String(raw || '')
    .replace(/\r?\n/g, ' ')
    .replace(/[«»"*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    return { code: '06130100', name: 'Программное обеспечение (по видам)' };
  }

  let qualCode: string | undefined;
  let qualName: string | undefined;
  const qualMatch = clean.match(/\b([34][WS]\d{6,10})\s+([^;]+)/i);
  if (qualMatch) {
    qualCode = qualMatch[1].toUpperCase();
    qualName = `${qualCode} ${qualMatch[2].trim()}`.slice(0, 140);
  }

  const beforeSemi = clean.split(';')[0].trim();
  const m = beforeSemi.match(/^(\d{6,10})\s+(.+)$/);
  if (m) {
    const code = m[1].trim();
    const name = m[2]
      .replace(/(?:^|\s)(?:каз\s*отд|рус\s*отд|каз|рус|дис)(?=$|\s)/gi, ' ')
      .replace(/\b[34][WS]\d{6,10}.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { code, name: name || `Специальность ${code}`, qualCode, qualName };
  }

  // Fallback by well-known specialty keywords
  const lower = clean.toLowerCase();
  if (lower.includes('бухгалтер') || lower.includes('учет и аудит')) {
    return { code: '04110100', name: 'Учет и аудит', qualCode, qualName };
  }
  if (lower.includes('правовед') || lower.includes('юрист')) {
    return { code: '04210100', name: 'Правоведение', qualCode, qualName };
  }
  if (lower.includes('менеджмент')) {
    return { code: '04130100', name: 'Менеджмент (по отраслям и областям применения)', qualCode, qualName };
  }
  if (lower.includes('вычислительн')) {
    return { code: '06120100', name: 'Вычислительная техника и информационные сети (по видам)', qualCode, qualName };
  }
  if (lower.includes('программн')) {
    return { code: '06130100', name: 'Программное обеспечение (по видам)', qualCode, qualName };
  }
  if (lower.includes('электромех')) {
    return {
      code: '07130700',
      name: 'Техническое обслуживание, ремонт и эксплуатация электромеханического оборудования',
      qualCode,
      qualName,
    };
  }
  if (lower.includes('автомобильн')) {
    return {
      code: '07161300',
      name: 'Техническое обслуживание, ремонт и эксплуатация автомобильного транспорта',
      qualCode,
      qualName,
    };
  }
  if (lower.includes('организация перевозок')) {
    return {
      code: '10410300',
      name: 'Организация перевозок и управление движением на автомобильном транспорте',
      qualCode,
      qualName,
    };
  }

  return { code: '06130100', name: beforeSemi.slice(0, 120) || 'Специальность ТиПО', qualCode, qualName };
}

function inferSpecialtyFromGroup(groupName: string): {
  code: string;
  name: string;
  qualCode?: string;
  qualName?: string;
} {
  const upper = groupName.toUpperCase();
  if (upper.startsWith('МВТИИС')) {
    return { code: '06120100', name: 'Вычислительная техника и информационные сети (по видам)' };
  }
  if (upper.startsWith('МПО') || upper.startsWith('КПО')) {
    return { code: '06130100', name: 'Программное обеспечение (по видам)' };
  }
  if (upper.startsWith('МОПУАТ') || upper.startsWith('КОПУАТ')) {
    return {
      code: '10410300',
      name: 'Организация перевозок и управление движением на автомобильном транспорте',
    };
  }
  if (upper.startsWith('МТОРА')) {
    return {
      code: '07161300',
      name: 'Техническое обслуживание, ремонт и эксплуатация автомобильного транспорта',
    };
  }
  if (upper.startsWith('МТОРЭ') || upper.startsWith('МТОР Э')) {
    return {
      code: '07130700',
      name: 'Техническое обслуживание, ремонт и эксплуатация электромеханического оборудования',
    };
  }
  if (upper.startsWith('КЮР')) {
    return { code: '04210100', name: 'Правоведение' };
  }
  if (upper.startsWith('КМН')) {
    return { code: '04130100', name: 'Менеджмент (по отраслям и областям применения)' };
  }
  if (upper.startsWith('УИА') || upper.startsWith('УИ А')) {
    return { code: '04110100', name: 'Учет и аудит' };
  }
  return { code: '06130100', name: 'Программное обеспечение (по видам)' };
}

function parseQualificationField(raw: string): { code?: string; name?: string } {
  const clean = raw.trim();
  if (!clean) return {};
  const m = clean.match(/^([0-9A-Z]{6,14})\s+(.+)$/i);
  if (m) {
    return { code: m[1].trim(), name: clean };
  }
  return { name: clean };
}

function parseScholarshipAmount(raw: string): number {
  if (!raw) return 0;
  // NOBD format: [{dimensions={38251=01, 101=1}, value=43574}, ...]
  const matches = [...raw.matchAll(/value=(\d+)/g)];
  if (matches.length > 0) {
    const nums = matches.map((m) => Number(m[1])).filter((n) => Number.isFinite(n));
    if (nums.length > 0) return nums[nums.length - 1];
  }
  // ETEC Excel format: "2025-2026-41896" or "2025-2026-54465" or "76574"
  const yearDash = raw.match(/20\d{2}-20\d{2}-(\d[\d\s,.]*)/);
  if (yearDash) {
    const num = Number(yearDash[1].replace(/\s/g, '').replace(',', '.'));
    if (Number.isFinite(num) && num > 1000) return Math.round(num);
  }
  const plain = Number(raw.replace(/[^\d.]/g, ''));
  return Number.isFinite(plain) && plain > 1000 && plain < 500000 ? Math.round(plain) : 0;
}

function parseIsoDate(raw: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // DD.MM.YYYY or DD.MM.YY
  const dmy = trimmed.match(/(\d{2})\.(\d{2})\.(\d{2,4})/);
  if (dmy) {
    const dd = Number(dmy[1]);
    let mm = Number(dmy[2]);
    let yyyy = Number(dmy[3]);
    if (yyyy < 100) yyyy += 2000;
    // Guard against typos in Excel like 29.28.25 -> 29.08.25
    if (mm > 12 && mm === 28) mm = 8;
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
  }
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 1990 && d.getFullYear() <= 2035) {
    return d.toISOString();
  }
  return undefined;
}

function parseStudyPeriod(raw: string): { enrollmentDate?: string; graduationDate?: string } {
  const s = String(raw || '');
  const enrollMatch = s.match(/зачислен[^:]*:\s*([0-9.]+)/i);
  const gradMatch = s.match(/окончан[^:]*:\s*([0-9.]+)/i);
  return {
    enrollmentDate: enrollMatch ? parseIsoDate(enrollMatch[1]) : undefined,
    graduationDate: gradMatch ? parseIsoDate(gradMatch[1]) : undefined,
  };
}

function parseOrdersFromText(raw: string): ContingentOrderRef[] {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const results: ContingentOrderRef[] = [];
  const regex = /(?:Приказ|Пр\.?)\s*№?\s*([0-9]+(?:\/[0-9]+)?(?:\s*-\s*[А-ЯA-Z])?)\s*(?:от\s*)?(\d{2}\.\d{2}\.\d{2,4})?/gi;
  const matches = [...text.matchAll(regex)];

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startIdx = m.index ?? 0;
    const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    const snippet = text.slice(startIdx, endIdx).trim();
    const rawNum = m[1].replace(/\s+/g, '').toUpperCase();
    const dateIso = m[2] ? parseIsoDate(m[2]) : undefined;
    const yearTag = dateIso ? new Date(dateIso).getUTCFullYear() : '2026';
    const orderNumber = `№${rawNum}/${yearTag}`;

    const lower = snippet.toLowerCase();
    let type: ContingentOrderType = 'ENROLLMENT';
    if (/отчисл/.test(lower)) type = 'EXPULSION';
    else if (/акад.*отпуск|призыв|вс\s*рк|беремен/.test(lower)) type = 'ACADEMIC_LEAVE';
    else if (/восстанов/.test(lower)) type = 'REINSTATEMENT';
    else if (/перевод|перевест|расформиров/.test(lower)) type = 'GROUP_TRANSFER';
    else if (/зачисл/.test(lower)) type = 'ENROLLMENT';
    else if (/скидк|фин\s*поддерж|питани|изм\s*фам|изм\s*фи/.test(lower)) {
      // Financial / allowance / rename orders shouldn't overwrite student status
      continue;
    }

    if (!results.some((r) => r.number === orderNumber && r.type === type)) {
      results.push({
        number: orderNumber,
        date: dateIso,
        type,
        reason: snippet.slice(0, 220),
      });
    }
  }
  return results;
}

function parseDiscountPercent(text: string): number | undefined {
  const m =
    text.match(/скидк[аиу]?\s*(?:в\s*размере\s*)?(\d{1,2})\s*%/i) ||
    text.match(/(\d{1,2})\s*%\s*скидк/i) ||
    text.match(/фин\s*поддерж[а-я]*\s*(?:в\s*)?(\d{1,2})\s*%/i);
  if (!m) return undefined;
  const pct = Number(m[1]);
  return Number.isFinite(pct) && pct > 0 && pct <= 100 ? pct : undefined;
}

function addCat(set: Set<SpecialCategoryCode>, cat: SpecialCategoryCode) {
  set.add(cat);
}

/**
 * Parses raw NOBD Contingent CSV (UTF-16LE TAB-delimited or UTF-8 CSV/TSV).
 */
export function parseNobdCsv(buffer: Buffer): ContingentImportRow[] {
  const text = decodeTextBuffer(buffer);
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delim =
    tabCount >= semiCount && tabCount >= commaCount
      ? '\t'
      : semiCount >= commaCount
      ? ';'
      : ',';

  const headers = parseDelimitedLine(headerLine, delim);

  const findCol = (patterns: RegExp[]): number => {
    for (const re of patterns) {
      const idx = headers.findIndex((h) => re.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colNobdId = findCol([/ID контингента/i, /EI Контингента/i]);
  const colIin = findCol([/^ИИН$/i, /\bИИН\b/i, /\biin\b/i]);
  const colLast = findCol([/^Фамилия$/i, /фамилия/i]);
  const colFirst = findCol([/^Имя$/i, /^имя$/i]);
  const colMiddle = findCol([/^Отчество$/i, /отчество/i]);
  const colFullName = findCol([/^ФИО/i, /полное имя/i]);
  const colBirth = findCol([/Дата рождения/i]);
  const colGender = findCol([/^Пол\b/i, /\[206\]/]);
  const colPhone = findCol([/Сотовый телефон/i, /\[6914\]/, /телефон/i]);
  const colEmail = findCol([/Электронный адрес/i, /\[6915\]/, /email/i]);
  const colGroup = findCol([/Код группы/i, /\[6159\]/, /^Группа$/i]);
  const colCourse = findCol([/Курс обучения/i, /\[5802\]/, /^Курс/i]);
  const colLang = findCol([/Язык обучения/i, /\[209\]/]);
  const colForm = findCol([/Форма обучения/i, /\[5568\]/]);
  const colSpec = findCol([/\[speciality_a\]/, /^Специальность$/i, /Код специальности/i]);
  const colQual = findCol([/\[qualification_a\]/, /\[426\]/, /^Квалификация/i]);
  const colLevel = findCol([/\[education_level\]/, /Уровень образования/i]);
  const colFunding = findCol([/\[6662\]/, /Обучение за счет средств/i, /Форма оплаты/i]);
  const colTuition = findCol([/\[6663\]/, /Стоимость обучения/i]);
  const colScholFlag = findCol([/\[447\]/, /Назначена стипендия/i]);
  const colScholAmt = findCol([/\[470\]/, /размер стипендии/i]);
  const colAcadLeave = findCol([/\[6754\]/, /академическом отпуске/i]);
  const colDual = findCol([/\[6390\]/, /дуального обучения/i]);
  const colOrderNo = findCol([/\[5672\]/, /Номер приказа прибытия/i]);
  const colEnrollDate = findCol([/\[267\]/, /Дата прибытия\/зачисления/i]);
  const colGradDate = findCol([/\[date_graduation_specialty\]/, /Дата окончания обучения/i]);

  // NOBD social / special columns
  const colOrphan = findCol([/\[251\]/, /Ребенок\s*-\s*сирота/i]);
  const colDisability = findCol([/\[253\]/, /инвалидностью/i]);
  const colAsp = findCol([/\[7064\]/, /адресной социальной помощи/i]);
  const colLargeFamily = findCol([/\[7822\]/, /многодетной семьи/i]);
  const colQuota = findCol([/\[availability_quota\]/, /квота при поступлении/i]);
  const colHotFood = findCol([/\[6641\]/, /горячим питанием/i]);
  const colExpelReason = findCol([/\[5804\]/, /Причина выбытия/i]);
  const colExpelOrder = findCol([/\[5673\]/, /Номер приказа выбытия/i]);

  const rows: ContingentImportRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseDelimitedLine(lines[i], delim);
    const get = (idx: number) => (idx >= 0 && idx < cols.length ? cols[idx].trim() : '');

    const { iin: cleanIin, corrupted: iinCorrupted } = sanitizeIin(get(colIin));
    const rawFullName =
      colFullName >= 0 && get(colFullName)
        ? get(colFullName)
        : [get(colLast), get(colFirst), get(colMiddle)].filter(Boolean).join(' ').trim();
    const fullName = cleanDisplayFullName(rawFullName);

    if (!cleanIin && !fullName) continue;

    const grpParsed = normalizeGroupName(get(colGroup));
    const specParsed = parseSpecialtyField(get(colSpec));
    const qualParsed = parseQualificationField(get(colQual));

    const courseMatch = get(colCourse).match(/(\d)/);
    const course = courseMatch ? Math.min(4, Math.max(1, Number(courseMatch[1]))) : 1;

    const langRaw = get(colLang).toLowerCase();
    const studyLanguage: 'ru' | 'kk' | 'en' = langRaw.includes('каз')
      ? 'kk'
      : langRaw.includes('англ') || langRaw.includes('en')
      ? 'en'
      : 'ru';

    const fundRaw = get(colFunding).toLowerCase();
    const fundingSource: 'MB' | 'RB' | 'PAID' =
      fundRaw.includes('самофин') || fundRaw.includes('плат') || fundRaw === 'paid'
        ? 'PAID'
        : fundRaw.includes('рб')
        ? 'RB'
        : 'MB';
    const fundingType: 'STATE_GRANT' | 'PAID' =
      fundingSource === 'PAID' ? 'PAID' : 'STATE_GRANT';

    const tuitionThousand = Number(get(colTuition).replace(',', '.').replace(/[^\d.]/g, ''));
    const tuitionFee =
      fundingType === 'PAID' && Number.isFinite(tuitionThousand) && tuitionThousand > 0
        ? tuitionThousand < 10000
          ? Math.round(tuitionThousand * 1000)
          : Math.round(tuitionThousand)
        : 0;

    const scholarshipAssigned = get(colScholFlag).toLowerCase() === 'да';
    const scholarshipAmount = scholarshipAssigned ? parseScholarshipAmount(get(colScholAmt)) : 0;

    const acadLeaveRaw = get(colAcadLeave);
    const inAcadLeave = Boolean(acadLeaveRaw && acadLeaveRaw.toLowerCase() !== 'нет');

    const expelReasonRaw = get(colExpelReason);
    const isExpelled = Boolean(expelReasonRaw && /отчисл/i.test(expelReasonRaw));

    const isDualEducation = get(colDual).toLowerCase() === 'да';

    const enrollDateIso = parseIsoDate(get(colEnrollDate));
    const admissionYear = enrollDateIso
      ? new Date(enrollDateIso).getFullYear()
      : inferGroupMeta(grpParsed.groupName).admissionYear;

    const categories = new Set<SpecialCategoryCode>();
    if (get(colOrphan).toLowerCase() === 'да') addCat(categories, 'ORPHAN');
    if (get(colDisability).toLowerCase() === 'да') addCat(categories, 'DISABILITY');
    if (get(colAsp).toLowerCase() === 'да') addCat(categories, 'ASP');
    if (get(colLargeFamily).toLowerCase() === 'да') addCat(categories, 'LARGE_FAMILY');
    const quotaVal = get(colQuota).toLowerCase();
    if (quotaVal && !quotaVal.includes('не относится')) {
      addCat(categories, 'SPECIAL_CHILD_FAMILY');
    }
    if (get(colHotFood).toLowerCase().includes('охвачен')) {
      addCat(categories, 'HOT_MEALS');
    }
    if (grpParsed.isDistanceGroup || /дистанц/i.test(get(colForm))) {
      addCat(categories, 'DISTANCE_LEARNING');
    }

    const login = cleanIin ? `st_${cleanIin}` : `st_row_${i}`;
    const rawEmail = get(colEmail).toLowerCase();
    const email = rawEmail && rawEmail.includes('@') ? rawEmail : `${login}@etec.edu.kz`;

    const errors: string[] = [];
    if (!/^\d{12}$/.test(cleanIin)) {
      errors.push(
        iinCorrupted
          ? 'ИИН повреждён Excel (экспоненц. формат) — требуется сверка со списком XLSX'
          : 'ИИН должен содержать ровно 12 цифр'
      );
    }
    if (fullName.length < 3) errors.push('Не указано ФИО');

    const orders: ContingentOrderRef[] = [];
    const expelOrderNo = get(colExpelOrder);
    if (isExpelled && expelOrderNo) {
      orders.push({
        number: `№${expelOrderNo}/2026`,
        type: 'EXPULSION',
        reason: expelReasonRaw || 'Отчислен (НОБД)',
      });
    }

    rows.push({
      rowNumber: i + 1,
      nobdId: get(colNobdId) || undefined,
      iin: cleanIin,
      fullName,
      email,
      phone: get(colPhone) || undefined,
      login,
      groupName: grpParsed.groupName,
      previousGroup: grpParsed.previousGroup,
      specialtyCode: specParsed.code,
      specialtyName: specParsed.name,
      qualificationCode: qualParsed.code || specParsed.qualCode,
      qualificationName: qualParsed.name || specParsed.qualName,
      educationLevel: get(colLevel) || undefined,
      course,
      subgroup: (i % 2) + 1,
      fundingType,
      fundingSource,
      studyLanguage,
      studyForm: grpParsed.isDistanceGroup ? 'дистанционная' : get(colForm) || 'очная',
      status: isExpelled ? 'EXPELLED' : inAcadLeave ? 'ACADEMIC_LEAVE' : 'ACTIVE',
      academicLeaveReason: inAcadLeave ? acadLeaveRaw : undefined,
      expulsionReason: isExpelled ? expelReasonRaw : undefined,
      isDualEducation,
      scholarshipAssigned,
      scholarshipAmount,
      tuitionFee,
      tuitionPaid: fundingType === 'PAID' ? tuitionFee : 0,
      tuitionDebt: 0,
      paymentStatus: fundingType === 'PAID' ? 'STANDARD' : 'GRANT',
      specialCategories: [...categories],
      notes: [],
      orders,
      admissionYear: Number.isFinite(admissionYear) ? admissionYear : 2025,
      enrollmentOrderNo: get(colOrderNo) || undefined,
      enrollmentDate: enrollDateIso,
      graduationDate: parseIsoDate(get(colGradDate)),
      birthDate: parseIsoDate(get(colBirth)),
      gender: get(colGender) || undefined,
      source: 'NOBD_CSV',
      iinCorrupted,
      errors,
    });
  }

  return rows;
}

const GROUP_HEADER_PATTERN =
  /(?:Группа:|МВТиИС|МОПУАТ|МОПУАТО|МТОРА|МТОРЭ|МТОР\s*Э|МПО|КПО|КЮР|КМН|КГ\s|КОПУАТ|Уи\s*А|ПЛАТНОЕ|Академ|ОТЧИСЛЕН)/i;

interface LookupEntry {
  iin: string;
  fullName: string;
  specText: string;
  periodText: string;
  fundingText: string;
  tuitionText: string;
  groupName: string;
}

/**
 * Parses the real ETEC multi-sheet contingent Excel workbook
 * (`26-27 для журналов прав` + `01.09.26 г. 26-27 уч год` + `отчисл` + `18.07.26 г. 25-26 уч год`).
 */
export async function parseEtecWorkWorkbook(wb: ExcelJS.Workbook): Promise<ContingentImportRow[]> {
  const ws1 = wb.getWorksheet('18.07.26 г. 25-26 уч год');
  const ws2 = wb.getWorksheet('01.09.26 г. 26-27 уч год');
  const ws4 = wb.getWorksheet('26-27 для журналов прав');
  const ws5 = wb.getWorksheet('отчисл');

  // Step 1: Build name -> historical IIN/specialty lookup from Sheet 1 & Sheet 2
  const historyLookup = new Map<string, LookupEntry>();

  if (ws1) {
    let curGrp = '';
    for (let r = 2; r <= ws1.rowCount; r++) {
      const row = ws1.getRow(r);
      const col3 = cellToString(row.getCell(3));
      const col4 = cellToString(row.getCell(4));
      if (!col3 && !col4) continue;
      if (col4 && GROUP_HEADER_PATTERN.test(col4) && !sanitizeIin(col3).iin) {
        if (!/ПЛАТНОЕ|Академ|ОТЧИСЛЕН|^\d+$/i.test(col4)) {
          curGrp = normalizeGroupName(col4).groupName;
        }
        continue;
      }
      const { iin } = sanitizeIin(col3);
      if (!iin) continue;
      const fullName = cleanDisplayFullName(col4);
      const nn = normalizePersonName(fullName);
      if (nn) {
        historyLookup.set(nn, {
          iin,
          fullName,
          specText: cellToString(row.getCell(5)),
          periodText: cellToString(row.getCell(6)),
          fundingText: cellToString(row.getCell(7)),
          tuitionText: cellToString(row.getCell(9)),
          groupName: curGrp,
        });
      }
    }
  }

  if (ws2) {
    let curGrp = '';
    for (let r = 2; r <= ws2.rowCount; r++) {
      const row = ws2.getRow(r);
      const fio = cellToString(row.getCell(6));
      const iinRaw = cellToString(row.getCell(7));
      const { iin } = sanitizeIin(iinRaw);
      if (!iin && fio && GROUP_HEADER_PATTERN.test(fio)) {
        if (!/ПЛАТНОЕ|Академ|ОТЧИСЛЕН|^\d+$/i.test(fio)) {
          curGrp = normalizeGroupName(fio).groupName;
        }
        continue;
      }
      if (iin && fio) {
        const cleanName = cleanDisplayFullName(fio);
        const nn = normalizePersonName(cleanName);
        if (nn) {
          historyLookup.set(nn, {
            iin,
            fullName: cleanName,
            specText: cellToString(row.getCell(8)),
            periodText: cellToString(row.getCell(9)),
            fundingText: cellToString(row.getCell(11)),
            tuitionText: cellToString(row.getCell(10)),
            groupName: curGrp,
          });
        }
      }
    }
  }

  const byIin = new Map<string, ContingentImportRow>();
  const byName = new Map<string, ContingentImportRow>();

  // Step 2: Parse primary authoritative sheet `26-27 для журналов прав`
  const primarySheet = ws4 || ws2;
  if (primarySheet) {
    const isWs4 = primarySheet === ws4;
    let currentGroup = 'Без группы';
    let currentPrevGroup: string | undefined;
    let currentCurator: string | undefined;
    let inPaidSection = false;
    let inAcadSection = false;
    let seq = 0;

    for (let r = 2; r <= primarySheet.rowCount; r++) {
      const row = primarySheet.getRow(r);
      const colC = cellToString(row.getCell(3));
      const colE = cellToString(row.getCell(5));
      const colH = isWs4 ? cellToString(row.getCell(8)) : '';
      const colFio = cellToString(row.getCell(isWs4 ? 9 : 6));
      const colNonRes = isWs4 ? cellToString(row.getCell(10)) : '';
      const colIin = cellToString(row.getCell(isWs4 ? 11 : 7));
      const colSpec = cellToString(row.getCell(isWs4 ? 12 : 8));
      const colPeriod = cellToString(row.getCell(isWs4 ? 13 : 9));
      const colTuition = cellToString(row.getCell(isWs4 ? 14 : 10));
      const colFunding = cellToString(row.getCell(isWs4 ? 15 : 11));
      const colStipend = cellToString(row.getCell(isWs4 ? 16 : 12));
      const colNotes = cellToString(row.getCell(isWs4 ? 17 : 13));
      const colPayment = isWs4 ? cellToString(row.getCell(18)) : cellToString(row.getCell(14));
      const colNotice = isWs4 ? cellToString(row.getCell(19)) : '';

      const { iin: parsedIin } = sanitizeIin(colIin);

      // Detect group or section headers
      if (!parsedIin && colFio && (GROUP_HEADER_PATTERN.test(colFio) || (!colSpec && !colFunding))) {
        if (/^ПЛАТНОЕ/i.test(colFio)) {
          inPaidSection = true;
        } else if (/^Академ/i.test(colFio)) {
          inAcadSection = true;
          inPaidSection = false;
        } else if (!/^\d+$|итого|с сиротами|без сирот/i.test(colFio)) {
          const parsedGrp = normalizeGroupName(colFio);
          currentGroup = parsedGrp.groupName;
          currentPrevGroup = parsedGrp.previousGroup;
          const curCandidate = colH || colC;
          if (curCandidate && !/^(итого|\d+)$/i.test(curCandidate)) {
            const normCur = curCandidate.replace(/\s+/g, ' ').trim();
            // Canonicalize known curator spelling variants across sheets
            currentCurator =
              /^Рамазанов\s+Ес[иі]мхан$/i.test(normCur)
                ? 'Рамазанов Есімхан Ермекұлы'
                : normCur;
          }
          inPaidSection = false;
          inAcadSection = false;
        }
        continue;
      }

      if (!colFio && !parsedIin) continue;
      if (/ФИО обучающегося/i.test(colFio) || /ИИН обучающегося/i.test(colIin)) continue;

      const cleanName = cleanDisplayFullName(colFio);
      const nn = normalizePersonName(cleanName);
      let iin = parsedIin;
      if (!iin && nn && historyLookup.has(nn)) {
        iin = historyLookup.get(nn)!.iin;
      }
      if (!iin || !cleanName) continue;

      seq++;
      const allContext = [colH, colFio, colNonRes, colSpec, colFunding, colStipend, colNotes, colPayment, colNotice].join(' | ');
      const categories = new Set<SpecialCategoryCode>();

      // Detect special categories
      if (/сирот/i.test(allContext)) addCat(categories, 'ORPHAN');
      if (/инвалид/i.test(allContext)) addCat(categories, 'DISABILITY');
      if (/многодет/i.test(allContext)) addCat(categories, 'LARGE_FAMILY');
      if (/кормильц/i.test(allContext)) addCat(categories, 'SURVIVOR_LOSS');
      if (/особый\s*ребенок|зпр/i.test(allContext)) addCat(categories, 'SPECIAL_CHILD_FAMILY');
      if (/питани/i.test(colNotes)) addCat(categories, 'HOT_MEALS');
      if (colNonRes && (/иногород/i.test(colNonRes) || /^и(?:\s|$)/i.test(colNonRes.trim()))) {
        addCat(categories, 'NON_RESIDENT');
      }
      if (
        /^до$/i.test(colH.trim()) ||
        /(?:^|[^а-яёәіңғүұқөһa-z])(?:дис|до)(?=$|[^а-яёәіңғүұқөһa-z])/i.test(`${colFio} ${colSpec}`)
      ) {
        addCat(categories, 'DISTANCE_LEARNING');
      }
      if (/свободн[а-я]*\s*посещ/i.test(allContext)) addCat(categories, 'FREE_ATTENDANCE');
      if (/не\s*ходит|часто\s*пропуска|не\s*посеща/i.test(allContext)) addCat(categories, 'ATTENDANCE_RISK');
      if (/нет\s*докум|нет\s*личного|нет\s*акад/i.test(allContext)) addCat(categories, 'MISSING_DOCS');

      // Stipend tiers
      let stipendTier: string | undefined;
      if (/75\s*%/i.test(colH)) {
        stipendTier = '75% ПОВЫШ';
        addCat(categories, 'ELEVATED_75');
      } else if (/30\s*%/i.test(colH)) {
        stipendTier = '30% ПОВЫШ';
        addCat(categories, 'ELEVATED_30');
      } else if (/15\s*%/i.test(colH)) {
        stipendTier = '15% ПОВЫШ';
        addCat(categories, 'ELEVATED_15');
      } else if (/нет\s*стипенд/i.test(colH)) {
        stipendTier = 'НЕТ СТИПЕНДИИ';
        addCat(categories, 'NO_SCHOLARSHIP');
      }

      // Funding & grant transfer
      const fundLower = colFunding.toLowerCase();
      const isGrantTransfer = /перевод[а-я]*.*(?:грант|гарнт)|вакантн[а-я]*.*госзаказ/i.test(
        `${colFunding} ${colNotes}`
      );
      if (isGrantTransfer) addCat(categories, 'GRANT_TRANSFER');

      const isPaid =
        !isGrantTransfer &&
        (fundLower.includes('плат') ||
          (!fundLower.includes('грант') && !fundLower.includes('гарнт') && inPaidSection));
      const fundingType: 'STATE_GRANT' | 'PAID' = isPaid ? 'PAID' : 'STATE_GRANT';
      const fundingSource: 'MB' | 'RB' | 'PAID' = isPaid ? 'PAID' : 'MB';

      // Group transfer & reinstatement markers
      if (currentPrevGroup || /перевод|перевест|расформиров/i.test(colNotes)) {
        addCat(categories, 'GROUP_TRANSFER');
      }
      if (/восстанов/i.test(colNotes)) {
        addCat(categories, 'REINSTATED');
      }

      // Discounts
      const discountPercent = parseDiscountPercent(colNotes);
      if (discountPercent) addCat(categories, 'DISCOUNT');

      // Tuition fee & payment status
      let rawTuition = 0;
      if (isPaid) {
        const cleanedTuition = colTuition.replace(/\s/g, '').replace(',', '.');
        const num = Number(cleanedTuition.replace(/[^\d.]/g, ''));
        if (Number.isFinite(num) && num >= 50000 && num <= 2000000) {
          rawTuition = Math.round(num);
        } else {
          rawTuition = 500000;
        }
      }
      const tuitionFee =
        isPaid && discountPercent ? Math.round(rawTuition * (1 - discountPercent / 100)) : rawTuition;

      let paymentStatus: ContingentPaymentStatus = isPaid ? 'STANDARD' : 'GRANT';
      let tuitionPaid = isPaid ? tuitionFee : 0;
      let tuitionDebt = 0;
      let paymentNote: string | undefined;

      const payText = `${colPayment} ${colNotice}`.trim();
      if (isPaid) {
        if (/уведомление/i.test(payText)) {
          paymentStatus = 'NOTICE_SENT';
          tuitionPaid = 0;
          tuitionDebt = tuitionFee;
          paymentNote = payText;
          addCat(categories, 'PAYMENT_NOTICE');
          if (/нет\s*оплаты/i.test(payText)) addCat(categories, 'PAYMENT_UNPAID');
          if (/не\s*отвечает/i.test(payText)) addCat(categories, 'PAYMENT_NO_ANSWER');
        } else if (/нет\s*оплаты/i.test(payText)) {
          paymentStatus = 'UNPAID';
          tuitionPaid = 0;
          tuitionDebt = tuitionFee;
          paymentNote = payText;
          addCat(categories, 'PAYMENT_UNPAID');
        } else if (/не\s*отвечает/i.test(payText)) {
          paymentStatus = 'NO_ANSWER';
          tuitionPaid = 0;
          tuitionDebt = tuitionFee;
          paymentNote = payText;
          addCat(categories, 'PAYMENT_NO_ANSWER');
        } else if (/оплат[ауи]|оплатил/i.test(payText)) {
          paymentStatus = 'PAID';
          tuitionPaid = tuitionFee;
          tuitionDebt = 0;
          paymentNote = payText;
          addCat(categories, 'PAYMENT_CONFIRMED');
        }
      }

      // Status detection (EXPELLED > ACADEMIC_LEAVE > GRADUATED > ACTIVE)
      const statusText = `${colH} | ${colNotes}`;
      let status: ContingentImportRow['status'] = 'ACTIVE';
      let academicLeaveReason: string | undefined;
      let expulsionReason: string | undefined;

      if (/выпустил/i.test(statusText + ' ' + colFio)) {
        status = 'GRADUATED';
      } else if (
        /отчисл/i.test(colH) ||
        (/отчисл/i.test(colNotes) && !/восстанов/i.test(colNotes))
      ) {
        status = 'EXPELLED';
        expulsionReason = (colH && /отчисл/i.test(colH) ? colH : colNotes).slice(0, 220);
      } else if (
        inAcadSection ||
        /акад.*отпуск/i.test(colH) ||
        (/акад.*отпуск|призван\s+в\s+ряды/i.test(colNotes) && !/восстанов/i.test(colNotes))
      ) {
        status = 'ACADEMIC_LEAVE';
        academicLeaveReason = (colNotes || colH || 'Академический отпуск').slice(0, 220);
      }

      // Stipend amount
      const parsedStipend = parseScholarshipAmount(colStipend);
      let scholarshipAmount = 0;
      let scholarshipAssigned = false;
      if (fundingType === 'STATE_GRANT' && status === 'ACTIVE' && stipendTier !== 'НЕТ СТИПЕНДИИ') {
        scholarshipAssigned = true;
        if (parsedStipend > 0) {
          scholarshipAmount = parsedStipend;
        } else if (stipendTier === '75% ПОВЫШ') {
          scholarshipAmount = 76574;
        } else if (stipendTier === '30% ПОВЫШ') {
          scholarshipAmount = 54465;
        } else if (stipendTier === '15% ПОВЫШ') {
          scholarshipAmount = 48180;
        } else {
          scholarshipAmount = 41896;
        }
      }

      // Specialty, dates, group meta
      const specParsed = colSpec
        ? parseSpecialtyField(colSpec)
        : inferSpecialtyFromGroup(currentGroup);
      // For students in the bottom "Академ отпуск" block, try to detect their real group from notes
      let finalGroup = currentGroup;
      if (inAcadSection) {
        const grpInNote = colNotes.match(
          /\b((?:МВТиИС|МОПУАТО|МОПУАТ|МТОРА[ЭСМ]?|МТОРЭ|МПО|КПО|КЮР|КМН|КОПУАТ|УиА)\s+(?:9|11)-\d{2}-\d)\b/i
        );
        if (grpInNote) {
          finalGroup = normalizeGroupName(grpInNote[1]).groupName;
        }
      }

      const grpMeta = inferGroupMeta(finalGroup, colSpec);
      const period = parseStudyPeriod(colPeriod);
      const orders = parseOrdersFromText(`${colH} ${colNotes}`);

      const notes: string[] = [];
      if (colNotes && colNotes !== '.') notes.push(colNotes.slice(0, 240));
      if (colPayment && !notes.includes(colPayment)) notes.push(colPayment.slice(0, 120));
      if (colNotice && !/^[а-яёәіңғүұқөһ]+\s+[а-яёәіңғүұқөһ]+/i.test(colNotice)) {
        notes.push(colNotice.slice(0, 120));
      }
      if (colStipend && !/^\d|^20\d{2}-/.test(colStipend)) {
        notes.push(colStipend.slice(0, 120));
      }

      const login = `st_${iin}`;
      const record: ContingentImportRow = {
        rowNumber: r,
        iin,
        fullName: cleanName,
        email: `${login}@etec.edu.kz`,
        phone: colE ? colE.slice(0, 40) : undefined,
        login,
        groupName: finalGroup,
        previousGroup: currentPrevGroup,
        curatorName: currentCurator,
        specialtyCode: specParsed.code,
        specialtyName: specParsed.name,
        qualificationCode: specParsed.qualCode,
        qualificationName: specParsed.qualName,
        course: grpMeta.course,
        subgroup: (seq % 2) + 1,
        fundingType,
        fundingSource,
        studyLanguage: grpMeta.language,
        studyForm: categories.has('DISTANCE_LEARNING') ? 'дистанционная' : 'очная',
        status,
        academicLeaveReason,
        expulsionReason,
        isDualEducation: false,
        scholarshipAssigned,
        scholarshipAmount,
        stipendTier,
        tuitionFee,
        tuitionPaid,
        tuitionDebt,
        discountPercent,
        paymentStatus,
        paymentNote,
        specialCategories: [...categories],
        notes,
        orders,
        admissionYear: period.enrollmentDate
          ? new Date(period.enrollmentDate).getUTCFullYear()
          : grpMeta.admissionYear,
        enrollmentOrderNo: orders.find((o) => o.type === 'ENROLLMENT')?.number,
        enrollmentDate: period.enrollmentDate,
        graduationDate: period.graduationDate,
        source: isWs4 ? 'EXCEL_26_27' : 'EXCEL_01_09',
        errors: [],
      };

      // Deduplicate within Sheet 4: prefer ACTIVE over older duplicate, or keep later entry if richer
      const existing = byIin.get(iin);
      if (!existing || (existing.status !== 'ACTIVE' && record.status === 'ACTIVE')) {
        byIin.set(iin, record);
        byName.set(nn, record);
      }
    }
  }

  // Step 3: Add students from Sheet 2 (`01.09.26 г. 26-27 уч год`) NOT already in Sheet 4
  // (captures GRADUATED "ВЫПУСТИЛАСЬ", EXPELLED students with real IINs, and extra ACADEMIC_LEAVE)
  if (ws2 && ws4) {
    let curGroup = 'Без группы';
    let curCurator: string | undefined;
    let seq2 = 0;

    for (let r = 2; r <= ws2.rowCount; r++) {
      const row = ws2.getRow(r);
      const col1 = cellToString(row.getCell(1));
      const col3 = cellToString(row.getCell(3));
      const fio = cellToString(row.getCell(6));
      const iinRaw = cellToString(row.getCell(7));
      const specRaw = cellToString(row.getCell(8));
      const periodRaw = cellToString(row.getCell(9));
      const tuitionRaw = cellToString(row.getCell(10));
      const fundRaw = cellToString(row.getCell(11));
      const note13 = cellToString(row.getCell(13));
      const note14 = cellToString(row.getCell(14));
      const note15 = cellToString(row.getCell(15));

      const { iin } = sanitizeIin(iinRaw);
      if (!iin && fio && GROUP_HEADER_PATTERN.test(fio)) {
        if (!/ПЛАТНОЕ|Академ|ОТЧИСЛЕН|^\d+$/i.test(fio)) {
          curGroup = normalizeGroupName(fio).groupName;
          if (col3) curCurator = col3;
        }
        continue;
      }
      if (!iin || !fio) continue;
      if (/ФИО обучающегося/i.test(fio)) continue;

      const cleanName = cleanDisplayFullName(fio);
      const nn = normalizePersonName(cleanName);
      if (byIin.has(iin) || byName.has(nn)) continue;

      const allNote = [fio, note13, note14, note15].filter(Boolean).join(' | ');
      let status: ContingentImportRow['status'] = 'EXPELLED';
      let expulsionReason: string | undefined;
      let academicLeaveReason: string | undefined;

      if (/выпустил/i.test(allNote)) {
        status = 'GRADUATED';
      } else if (/акад.*отпуск|призван/i.test(allNote) && !/отчисл/i.test(allNote)) {
        status = 'ACADEMIC_LEAVE';
        academicLeaveReason = (note13 || note14 || 'Академический отпуск').slice(0, 220);
      } else {
        // Not in Sheet 4 (26-27 active) -> expelled/left
        status = 'EXPELLED';
        expulsionReason = (
          note13 ||
          note14 ||
          (!col1 ? 'Отчислен / выбыл из контингента 26-27' : 'Выбыл до 01.09.2026')
        ).slice(0, 220);
      }

      seq2++;
      const isPaid = /плат/i.test(fundRaw);
      const specParsed = specRaw ? parseSpecialtyField(specRaw) : inferSpecialtyFromGroup(curGroup);
      const grpMeta = inferGroupMeta(curGroup, specRaw);
      const period = parseStudyPeriod(periodRaw);
      const orders = parseOrdersFromText(allNote);
      const categories = new Set<SpecialCategoryCode>();
      if (/сирот/i.test(allNote)) addCat(categories, 'ORPHAN');
      if (/инвалид/i.test(allNote)) addCat(categories, 'DISABILITY');

      const numTuition = isPaid ? Number(tuitionRaw.replace(/[^\d]/g, '')) : 0;
      const tuitionFee = isPaid && numTuition >= 50000 ? numTuition : 0;

      const login = `st_${iin}`;
      const rec: ContingentImportRow = {
        rowNumber: 1000 + r,
        iin,
        fullName: cleanName,
        email: `${login}@etec.edu.kz`,
        login,
        groupName: curGroup,
        curatorName: curCurator,
        specialtyCode: specParsed.code,
        specialtyName: specParsed.name,
        course: grpMeta.course,
        subgroup: (seq2 % 2) + 1,
        fundingType: isPaid ? 'PAID' : 'STATE_GRANT',
        fundingSource: isPaid ? 'PAID' : 'MB',
        studyLanguage: grpMeta.language,
        studyForm: 'очная',
        status,
        academicLeaveReason,
        expulsionReason,
        isDualEducation: false,
        scholarshipAssigned: false,
        scholarshipAmount: 0,
        tuitionFee,
        tuitionPaid: 0,
        tuitionDebt: 0,
        paymentStatus: isPaid ? 'STANDARD' : 'GRANT',
        specialCategories: [...categories],
        notes: [note13, note14].filter(Boolean).map((x) => x.slice(0, 220)),
        orders,
        admissionYear: period.enrollmentDate
          ? new Date(period.enrollmentDate).getUTCFullYear()
          : grpMeta.admissionYear,
        enrollmentDate: period.enrollmentDate,
        graduationDate: period.graduationDate,
        source: 'EXCEL_01_09',
        errors: [],
      };
      byIin.set(iin, rec);
      byName.set(nn, rec);
    }
  }

  // Step 4: Parse Sheet 5 (`отчисл`) — enrich existing expelled rows with exact reason/order,
  // and add any expelled student not yet in byIin/byName using real IIN from Sheet 1/2 lookup
  if (ws5) {
    let curGroup = 'Без группы';
    for (let r = 2; r <= ws5.rowCount; r++) {
      const c1 = cellToString(ws5.getRow(r).getCell(1));
      const c2 = cellToString(ws5.getRow(r).getCell(2));
      if (!c1) continue;
      if (GROUP_HEADER_PATTERN.test(c1) && !c2) {
        curGroup = normalizeGroupName(c1).groupName;
        continue;
      }
      const cleanName = cleanDisplayFullName(c1);
      const nn = normalizePersonName(cleanName);
      if (!nn) continue;

      const existing = byName.get(nn);
      if (existing) {
        // Keep Sheet 4's ACTIVE status (transfers/reinstatements), only enrich orders/notes
        if (c2) {
          const extraOrders = parseOrdersFromText(c2);
          for (const o of extraOrders) {
            if (!existing.orders.some((x) => x.number === o.number && x.type === o.type)) {
              existing.orders.push(o);
            }
          }
          if (existing.status === 'EXPELLED' && !existing.expulsionReason) {
            existing.expulsionReason = c2.slice(0, 220);
          }
          if (!existing.notes.some((n) => n.includes(c2.slice(0, 30)))) {
            existing.notes.push(c2.slice(0, 220));
          }
        }
        continue;
      }

      // Not in Sheet 4 or Sheet 2 — look up real IIN from Sheet 1 (`18.07.26`)
      const hist = historyLookup.get(nn);
      if (!hist || !hist.iin) continue;
      if (byIin.has(hist.iin)) continue;

      const grpName = curGroup !== 'Без группы' ? curGroup : hist.groupName || 'Без группы';
      const specParsed = hist.specText
        ? parseSpecialtyField(hist.specText)
        : inferSpecialtyFromGroup(grpName);
      const grpMeta = inferGroupMeta(grpName, hist.specText);
      const period = parseStudyPeriod(hist.periodText);
      const isPaid = /плат/i.test(hist.fundingText);
      const orders = parseOrdersFromText(c2);
      const isAcad = /акад.*отпуск/i.test(c2) && !/отчисл/i.test(c2);
      const login = `st_${hist.iin}`;

      const rec: ContingentImportRow = {
        rowNumber: 2000 + r,
        iin: hist.iin,
        fullName: cleanName,
        email: `${login}@etec.edu.kz`,
        login,
        groupName: grpName,
        specialtyCode: specParsed.code,
        specialtyName: specParsed.name,
        course: grpMeta.course,
        subgroup: 1,
        fundingType: isPaid ? 'PAID' : 'STATE_GRANT',
        fundingSource: isPaid ? 'PAID' : 'MB',
        studyLanguage: grpMeta.language,
        studyForm: 'очная',
        status: isAcad ? 'ACADEMIC_LEAVE' : 'EXPELLED',
        academicLeaveReason: isAcad ? c2.slice(0, 220) : undefined,
        expulsionReason: !isAcad ? (c2 || 'Отчислен (реестр отчисленных)').slice(0, 220) : undefined,
        isDualEducation: false,
        scholarshipAssigned: false,
        scholarshipAmount: 0,
        tuitionFee: 0,
        tuitionPaid: 0,
        tuitionDebt: 0,
        paymentStatus: isPaid ? 'STANDARD' : 'GRANT',
        specialCategories: [],
        notes: c2 ? [c2.slice(0, 220)] : [],
        orders,
        admissionYear: period.enrollmentDate
          ? new Date(period.enrollmentDate).getUTCFullYear()
          : grpMeta.admissionYear,
        enrollmentDate: period.enrollmentDate,
        graduationDate: period.graduationDate,
        source: 'EXCEL_OTCHISL',
        errors: [],
      };
      byIin.set(hist.iin, rec);
      byName.set(nn, rec);
    }
  }

  // Guarantee unique emails across all merged rows (NOBD often shares parent/college emails)
  const mergedList = [...byIin.values()];
  const emailUsage = new Map<string, number>();
  for (const row of mergedList) {
    const key = row.email.toLowerCase();
    emailUsage.set(key, (emailUsage.get(key) || 0) + 1);
  }
  const seenEmails = new Set<string>();
  for (const row of mergedList) {
    const key = row.email.toLowerCase();
    if ((emailUsage.get(key) || 0) > 1 || seenEmails.has(key)) {
      row.email = `${row.login}@etec.edu.kz`;
    }
    seenEmails.add(row.email.toLowerCase());
  }

  return mergedList;
}

/**
 * Merges ETEC Excel workbook rows (primary for 26-27 groups, curators, statuses, stipends, payments, discounts)
 * with NOBD CSV rows (primary for birthDate, gender, phone, email, nobdId, studyLanguage, MB/RB, NOBD social flags).
 */
export function mergeContingentSources(
  excelRows: ContingentImportRow[],
  csvRows: ContingentImportRow[]
): ContingentImportRow[] {
  const byIin = new Map<string, ContingentImportRow>();
  const byName = new Map<string, ContingentImportRow>();

  for (const r of excelRows) {
    if (!r.iin) continue;
    const copy: ContingentImportRow = {
      ...r,
      specialCategories: [...r.specialCategories],
      notes: [...r.notes],
      orders: [...r.orders],
      errors: [...r.errors],
    };
    byIin.set(copy.iin, copy);
    const nn = normalizePersonName(copy.fullName);
    if (nn) byName.set(nn, copy);
  }

  for (const c of csvRows) {
    const nn = normalizePersonName(c.fullName);
    const target = (c.iin && byIin.get(c.iin)) || (nn ? byName.get(nn) : undefined);

    if (target) {
      // Enrich Excel record with authoritative NOBD metadata
      if (c.nobdId) target.nobdId = c.nobdId;
      if (c.birthDate) target.birthDate = c.birthDate;
      if (c.gender) target.gender = c.gender;
      if (c.phone && !target.phone) target.phone = c.phone;
      if (c.email && !c.email.endsWith('@etec.edu.kz')) target.email = c.email;
      if (c.qualificationCode && !target.qualificationCode) target.qualificationCode = c.qualificationCode;
      if (c.qualificationName && !target.qualificationName) target.qualificationName = c.qualificationName;
      if (c.educationLevel) target.educationLevel = c.educationLevel;
      if (c.enrollmentDate && !target.enrollmentDate) target.enrollmentDate = c.enrollmentDate;
      if (c.graduationDate && !target.graduationDate) target.graduationDate = c.graduationDate;
      if (c.enrollmentOrderNo && !target.enrollmentOrderNo) target.enrollmentOrderNo = c.enrollmentOrderNo;
      if (c.isDualEducation) target.isDualEducation = true;
      target.studyLanguage = c.studyLanguage;
      // Preserve RB (republican budget) from NOBD when student is on STATE_GRANT
      if (target.fundingType === 'STATE_GRANT' && c.fundingSource === 'RB') {
        target.fundingSource = 'RB';
      }
      // Prefer NOBD course when valid (handles 11-grade groups accurately)
      if (c.course >= 1 && c.course <= 4) {
        target.course = c.course;
      }
      // Union special categories (adds LARGE_FAMILY, ASP, HOT_MEALS, DISABILITY, ORPHAN, etc.)
      const mergedCats = new Set<SpecialCategoryCode>([
        ...target.specialCategories,
        ...c.specialCategories,
      ]);
      target.specialCategories = [...mergedCats];
      if (mergedCats.has('DISTANCE_LEARNING')) {
        target.studyForm = 'дистанционная';
      }
      // If NOBD says academic leave and Excel was ACTIVE without reinstatement order
      if (
        c.status === 'ACADEMIC_LEAVE' &&
        target.status === 'ACTIVE' &&
        !target.specialCategories.includes('REINSTATED')
      ) {
        target.status = 'ACADEMIC_LEAVE';
        target.academicLeaveReason = c.academicLeaveReason || target.academicLeaveReason;
      }
      target.source = 'MERGED';
    } else if (/^\d{12}$/.test(c.iin)) {
      // Student present only in NOBD CSV with a valid 12-digit IIN
      byIin.set(c.iin, c);
      if (nn) byName.set(nn, c);
    }
  }

  // Guarantee unique emails across all merged rows (NOBD often shares parent/college emails)
  const mergedList = [...byIin.values()];
  const emailUsage = new Map<string, number>();
  for (const row of mergedList) {
    const key = row.email.toLowerCase();
    emailUsage.set(key, (emailUsage.get(key) || 0) + 1);
  }
  const seenEmails = new Set<string>();
  for (const row of mergedList) {
    const key = row.email.toLowerCase();
    if ((emailUsage.get(key) || 0) > 1 || seenEmails.has(key)) {
      row.email = `${row.login}@etec.edu.kz`;
    }
    seenEmails.add(row.email.toLowerCase());
  }

  return mergedList;
}

export async function parseContingentExcel(buffer: Buffer): Promise<ContingentImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);

  // Auto-detect ETEC multi-sheet contingent workbook
  if (
    wb.getWorksheet('26-27 для журналов прав') ||
    wb.getWorksheet('01.09.26 г. 26-27 уч год')
  ) {
    return parseEtecWorkWorkbook(wb);
  }

  // Fallback: standard 10-column ETEC template
  const ws = wb.worksheets[0];
  if (!ws) return [];

  const rows: ContingentImportRow[] = [];

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const { iin } = sanitizeIin(cellToString(row.getCell(1)));
    const fullName = cleanDisplayFullName(cellToString(row.getCell(2)));
    const rawEmail = cellToString(row.getCell(3));
    const rawLogin = cellToString(row.getCell(4));
    const groupName = normalizeGroupName(cellToString(row.getCell(5))).groupName;
    const specialtyCode = cellToString(row.getCell(6));
    const course = Number(row.getCell(7).value || 1);
    const subgroup = Number(row.getCell(8).value || 1) === 2 ? 2 : 1;
    const fundingRaw = cellToString(row.getCell(9)).toUpperCase() || 'GRANT';
    const admissionYear = Number(row.getCell(10).value || new Date().getFullYear());

    if (!iin && !fullName && !rawEmail) return;

    const errors: string[] = [];
    if (!/^\d{12}$/.test(iin)) errors.push('ИИН должен содержать ровно 12 цифр');
    if (fullName.length < 3) errors.push('Не указано ФИО');
    if (!groupName || groupName === 'Без группы') errors.push('Не указана группа');
    if (!specialtyCode) errors.push('Не указан код специальности');

    const fundingType: 'STATE_GRANT' | 'PAID' =
      fundingRaw === 'PAID' || fundingRaw.includes('ПЛАТ') || fundingRaw.includes('САМОФИН')
        ? 'PAID'
        : 'STATE_GRANT';
    const fundingSource: 'MB' | 'RB' | 'PAID' =
      fundingType === 'PAID' ? 'PAID' : fundingRaw === 'RB' ? 'RB' : 'MB';

    const login = rawLogin || `st_${iin}`;
    const email = rawEmail.includes('@') ? rawEmail.toLowerCase() : `${login}@etec.edu.kz`;
    const tuitionFee = fundingType === 'PAID' ? 500000 : 0;

    rows.push({
      rowNumber,
      iin,
      fullName,
      email,
      login,
      groupName,
      specialtyCode,
      specialtyName: `Специальность ${specialtyCode}`,
      course: Number.isFinite(course) && course >= 1 && course <= 4 ? course : 1,
      subgroup,
      fundingType,
      fundingSource,
      studyLanguage: 'ru',
      studyForm: 'очная',
      status: 'ACTIVE',
      isDualEducation: false,
      scholarshipAssigned: fundingType === 'STATE_GRANT',
      scholarshipAmount: fundingType === 'STATE_GRANT' ? 41896 : 0,
      tuitionFee,
      tuitionPaid: fundingType === 'PAID' ? tuitionFee : 0,
      tuitionDebt: 0,
      paymentStatus: fundingType === 'PAID' ? 'STANDARD' : 'GRANT',
      specialCategories: [],
      notes: [],
      orders: [],
      admissionYear: Number.isFinite(admissionYear) ? admissionYear : 2025,
      source: 'XLSX_TEMPLATE',
      errors,
    });
  });

  return rows;
}

export async function parseContingentFile(
  buffer: Buffer,
  fileName: string
): Promise<{ format: 'NOBD_CSV' | 'XLSX' | 'ETEC_XLSX'; rows: ContingentImportRow[] }> {
  const lower = fileName.toLowerCase();
  const isZipXlsx = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (lower.endsWith('.xlsx') || isZipXlsx) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    const isEtecWork = Boolean(
      wb.getWorksheet('26-27 для журналов прав') ||
        wb.getWorksheet('01.09.26 г. 26-27 уч год')
    );
    const rows = isEtecWork
      ? await parseEtecWorkWorkbook(wb)
      : await parseContingentExcel(buffer);
    return { format: isEtecWork ? 'ETEC_XLSX' : 'XLSX', rows };
  }
  return { format: 'NOBD_CSV', rows: parseNobdCsv(buffer) };
}
