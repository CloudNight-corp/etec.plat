import ExcelJS from 'exceljs';

export interface ContingentImportRow {
  rowNumber: number;
  iin: string;
  fullName: string;
  email: string;
  login: string;
  groupName: string;
  specialtyCode: string;
  course: number;
  subgroup: number;
  fundingType: 'STATE_GRANT' | 'PAID';
  admissionYear: number;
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
    'ИС-21-А',
    '06130100',
    2,
    1,
    'GRANT',
    2025,
  ]);
  ws.addRow([
    '070922650222',
    'Нурланова Аружан Кайратовна',
    'a.nurlanova@etec.edu.kz',
    'nurlanova_a',
    'ИС-21-А',
    '06130100',
    2,
    2,
    'PAID',
    2025,
  ]);

  ws.columns = [
    { width: 16 },
    { width: 32 },
    { width: 26 },
    { width: 20 },
    { width: 14 },
    { width: 18 },
    { width: 12 },
    { width: 18 },
    { width: 26 },
    { width: 16 },
  ];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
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
    if (rowNumber === 1) return; // header

    const iin = String(row.getCell(1).text || '').trim();
    const fullName = String(row.getCell(2).text || '').trim();
    const email = String(row.getCell(3).text || '').trim();
    const rawLogin = String(row.getCell(4).text || '').trim();
    const groupName = String(row.getCell(5).text || '').trim();
    const specialtyCode = String(row.getCell(6).text || '').trim();
    const course = Number(row.getCell(7).value || 1);
    const subgroup = Number(row.getCell(8).value || 1) === 2 ? 2 : 1;
    const fundingRaw = String(row.getCell(9).text || 'GRANT').trim().toUpperCase();
    const admissionYear = Number(row.getCell(10).value || new Date().getFullYear());

    if (!iin && !fullName && !email) return; // skip empty trailing rows

    const errors: string[] = [];
    if (!/^\d{12}$/.test(iin)) errors.push('ИИН должен содержать ровно 12 цифр');
    if (fullName.length < 3) errors.push('Не указано ФИО');
    if (!email.includes('@')) errors.push('Некорректный Email');
    if (!groupName) errors.push('Не указана группа');
    if (!specialtyCode) errors.push('Не указан код специальности');

    const fundingType: 'STATE_GRANT' | 'PAID' =
      fundingRaw === 'PAID' || fundingRaw === 'ПЛАТНАЯ' ? 'PAID' : 'STATE_GRANT';

    const login = rawLogin || `st_${iin}`;

    rows.push({
      rowNumber,
      iin,
      fullName,
      email,
      login,
      groupName,
      specialtyCode,
      course: Number.isFinite(course) && course >= 1 && course <= 4 ? course : 1,
      subgroup,
      fundingType,
      admissionYear: Number.isFinite(admissionYear) ? admissionYear : 2025,
      errors,
    });
  });

  return rows;
}
