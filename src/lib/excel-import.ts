import ExcelJS from 'exceljs';

export interface ContingentImportRow {
  rowNumber: number;
  nobdId?: string;
  iin: string;
  fullName: string;
  email: string;
  phone?: string;
  login: string;
  groupName: string;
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
  status: 'ACTIVE' | 'ACADEMIC_LEAVE';
  academicLeaveReason?: string;
  isDualEducation: boolean;
  scholarshipAssigned: boolean;
  scholarshipAmount: number;
  tuitionFee: number;
  admissionYear: number;
  enrollmentOrderNo?: string;
  enrollmentDate?: string;
  graduationDate?: string;
  birthDate?: string;
  gender?: string;
  errors: string[];
}

export async function generateContingentTemplateXlsx(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Контингент_шаблон');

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
      fgColor: { argb: 'FFEA580C' },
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
  // Heuristic: lots of zero bytes -> UTF-16LE without BOM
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

function parseSpecialtyField(raw: string): { code: string; name: string } {
  const clean = raw.replace(/\*+$/, '').trim();
  const m = clean.match(/^(\d{6,10})\s+(.+)$/);
  if (m) {
    return { code: m[1].trim(), name: m[2].trim() };
  }
  return { code: clean.slice(0, 12) || '06130100', name: clean || 'Специальность ТиПО' };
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
  const plain = Number(raw.replace(/[^\d.]/g, ''));
  return Number.isFinite(plain) ? Math.round(plain) : 0;
}

function parseIsoDate(raw: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) return d.toISOString();
  // DD.MM.YYYY
  const m = trimmed.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) {
    const dt = new Date(`${m[3]}-${m[2]}-${m[1]}`);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  return undefined;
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

  const rows: ContingentImportRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseDelimitedLine(lines[i], delim);
    const get = (idx: number) => (idx >= 0 && idx < cols.length ? cols[idx].trim() : '');

    const rawIin = get(colIin).replace(/\D/g, '');
    const fullName =
      colFullName >= 0 && get(colFullName)
        ? get(colFullName)
        : [get(colLast), get(colFirst), get(colMiddle)].filter(Boolean).join(' ').trim();

    if (!rawIin && !fullName) continue;

    const groupName = get(colGroup) || 'Без группы';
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

    const isDualEducation = get(colDual).toLowerCase() === 'да';

    const enrollDateIso = parseIsoDate(get(colEnrollDate));
    const admissionYear = enrollDateIso
      ? new Date(enrollDateIso).getFullYear()
      : new Date().getFullYear();

    const login = rawIin ? `st_${rawIin}` : `st_row_${i}`;
    const rawEmail = get(colEmail).toLowerCase();
    const email = rawEmail && rawEmail.includes('@') ? rawEmail : `${login}@etec.edu.kz`;

    const errors: string[] = [];
    if (!/^\d{12}$/.test(rawIin)) errors.push('ИИН должен содержать ровно 12 цифр');
    if (fullName.length < 3) errors.push('Не указано ФИО');

    rows.push({
      rowNumber: i + 1,
      nobdId: get(colNobdId) || undefined,
      iin: rawIin,
      fullName,
      email,
      phone: get(colPhone) || undefined,
      login,
      groupName,
      specialtyCode: specParsed.code,
      specialtyName: specParsed.name,
      qualificationCode: qualParsed.code,
      qualificationName: qualParsed.name,
      educationLevel: get(colLevel) || undefined,
      course,
      subgroup: (i % 2) + 1,
      fundingType,
      fundingSource,
      studyLanguage,
      studyForm: get(colForm) || 'очная',
      status: inAcadLeave ? 'ACADEMIC_LEAVE' : 'ACTIVE',
      academicLeaveReason: inAcadLeave ? acadLeaveRaw : undefined,
      isDualEducation,
      scholarshipAssigned,
      scholarshipAmount,
      tuitionFee,
      admissionYear: Number.isFinite(admissionYear) ? admissionYear : 2025,
      enrollmentOrderNo: get(colOrderNo) || undefined,
      enrollmentDate: enrollDateIso,
      graduationDate: parseIsoDate(get(colGradDate)),
      birthDate: parseIsoDate(get(colBirth)),
      gender: get(colGender) || undefined,
      errors,
    });
  }

  return rows;
}

export async function parseContingentExcel(
  buffer: Buffer
): Promise<ContingentImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];

  const rows: ContingentImportRow[] = [];

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const iin = String(row.getCell(1).text || '').replace(/\D/g, '').trim();
    const fullName = String(row.getCell(2).text || '').trim();
    const rawEmail = String(row.getCell(3).text || '').trim();
    const rawLogin = String(row.getCell(4).text || '').trim();
    const groupName = String(row.getCell(5).text || '').trim();
    const specialtyCode = String(row.getCell(6).text || '').trim();
    const course = Number(row.getCell(7).value || 1);
    const subgroup = Number(row.getCell(8).value || 1) === 2 ? 2 : 1;
    const fundingRaw = String(row.getCell(9).text || 'GRANT').trim().toUpperCase();
    const admissionYear = Number(row.getCell(10).value || new Date().getFullYear());

    if (!iin && !fullName && !rawEmail) return;

    const errors: string[] = [];
    if (!/^\d{12}$/.test(iin)) errors.push('ИИН должен содержать ровно 12 цифр');
    if (fullName.length < 3) errors.push('Не указано ФИО');
    if (!groupName) errors.push('Не указана группа');
    if (!specialtyCode) errors.push('Не указан код специальности');

    const fundingType: 'STATE_GRANT' | 'PAID' =
      fundingRaw === 'PAID' || fundingRaw.includes('ПЛАТ') || fundingRaw.includes('САМОФИН')
        ? 'PAID'
        : 'STATE_GRANT';
    const fundingSource: 'MB' | 'RB' | 'PAID' =
      fundingType === 'PAID' ? 'PAID' : fundingRaw === 'RB' ? 'RB' : 'MB';

    const login = rawLogin || `st_${iin}`;
    const email = rawEmail.includes('@') ? rawEmail.toLowerCase() : `${login}@etec.edu.kz`;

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
      scholarshipAmount: fundingType === 'STATE_GRANT' ? 41898 : 0,
      tuitionFee: fundingType === 'PAID' ? 500000 : 0,
      admissionYear: Number.isFinite(admissionYear) ? admissionYear : 2025,
      errors,
    });
  });

  return rows;
}

export async function parseContingentFile(
  buffer: Buffer,
  fileName: string
): Promise<{ format: 'NOBD_CSV' | 'XLSX'; rows: ContingentImportRow[] }> {
  const lower = fileName.toLowerCase();
  const isZipXlsx = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (lower.endsWith('.xlsx') || isZipXlsx) {
    return { format: 'XLSX', rows: await parseContingentExcel(buffer) };
  }
  return { format: 'NOBD_CSV', rows: parseNobdCsv(buffer) };
}
