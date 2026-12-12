import ExcelJS from 'exceljs';
import { scoreToGradeMeta } from './grading';

export type ScholarshipTier =
  | 'ENHANCED'
  | 'STANDARD'
  | 'LOST'
  | 'PENDING'
  | 'PAID_OK'
  | 'PAID_DEBT';

export interface ScholarshipEvaluation {
  tier: ScholarshipTier;
  labelRu: string;
  excelBgArgb: string;
  count5: number;
  count4: number;
  count3: number;
  count2: number;
  passPercent: number;
  qualityPercent: number;
  avgScore: number | null;
  debtAlert: boolean;
}

export function scoreToTraditionalNumeric(score: number | null): 5 | 4 | 3 | 2 | null {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  if (score >= 90) return 5;
  if (score >= 70) return 4;
  if (score >= 50) return 3;
  return 2;
}

/**
 * Evaluates a student's semester results for Group Summary & Scholarship color coding:
 * - Grant (STATE_GRANT): all "5" (>=90) -> ENHANCED (green); no "3"/"2" (all >=70) -> STANDARD (white);
 *   any "3" or "2" (<70) -> LOST (brown).
 * - Paid (PAID): tuitionDebt > debtThreshold -> PAID_DEBT (red tint), else PAID_OK (light gray/white).
 */
export function evaluateStudentSummary(params: {
  fundingType: 'STATE_GRANT' | 'PAID';
  tuitionDebt: number;
  debtThreshold: number;
  scores: Array<number | null>;
}): ScholarshipEvaluation {
  const validScores = params.scores.filter(
    (s): s is number => s !== null && s !== undefined && !Number.isNaN(s)
  );
  let count5 = 0;
  let count4 = 0;
  let count3 = 0;
  let count2 = 0;

  for (const s of validScores) {
    const t = scoreToTraditionalNumeric(s);
    if (t === 5) count5++;
    else if (t === 4) count4++;
    else if (t === 3) count3++;
    else if (t === 2) count2++;
  }

  const total = validScores.length;
  const passPercent =
    total > 0 ? Math.round(((count5 + count4 + count3) / total) * 1000) / 10 : 0;
  const qualityPercent =
    total > 0 ? Math.round(((count5 + count4) / total) * 1000) / 10 : 0;
  const avgScore =
    total > 0
      ? Math.round((validScores.reduce((a, b) => a + b, 0) / total) * 10) / 10
      : null;

  const debtAlert =
    params.fundingType === 'PAID' && params.tuitionDebt > params.debtThreshold;

  if (params.fundingType === 'PAID') {
    return {
      tier: debtAlert ? 'PAID_DEBT' : 'PAID_OK',
      labelRu: debtAlert
        ? `Платное (долг ${params.tuitionDebt.toLocaleString('ru-RU')} ₸)`
        : 'Платное (без долга)',
      excelBgArgb: debtAlert ? 'FFFEE2E2' : 'FFF8FAFC',
      count5,
      count4,
      count3,
      count2,
      passPercent,
      qualityPercent,
      avgScore,
      debtAlert,
    };
  }

  if (total === 0) {
    return {
      tier: 'PENDING',
      labelRu: 'Грант (нет оценок)',
      excelBgArgb: 'FFFFFFFF',
      count5,
      count4,
      count3,
      count2,
      passPercent,
      qualityPercent,
      avgScore,
      debtAlert: false,
    };
  }

  if (count3 > 0 || count2 > 0) {
    return {
      tier: 'LOST',
      labelRu: 'Лишение стипендии',
      excelBgArgb: 'FFD7B899', // Brownish highlight per ETEC requirement
      count5,
      count4,
      count3,
      count2,
      passPercent,
      qualityPercent,
      avgScore,
      debtAlert: false,
    };
  }

  if (count5 === total && count5 > 0) {
    return {
      tier: 'ENHANCED',
      labelRu: 'Повышенная стипендия (все «5»)',
      excelBgArgb: 'FFDCFCE7', // Green highlight for all 5s
      count5,
      count4,
      count3,
      count2,
      passPercent,
      qualityPercent,
      avgScore,
      debtAlert: false,
    };
  }

  return {
    tier: 'STANDARD',
    labelRu: 'Обычная стипендия',
    excelBgArgb: 'FFFFFFFF', // White for standard scholarship
    count5,
    count4,
    count3,
    count2,
    passPercent,
    qualityPercent,
    avgScore,
    debtAlert: false,
  };
}

function thinBorders(): Partial<ExcelJS.Borders> {
  return {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };
}

function countLetterGroups(letters: Array<string | null>) {
  let a = 0;
  let bPlusToCPlus = 0;
  let cToD = 0;
  let f = 0;
  for (const l of letters) {
    if (!l) continue;
    if (l === 'A' || l === 'A-') a++;
    else if (['B+', 'B', 'B-', 'C+'].includes(l)) bPlusToCPlus++;
    else if (['C', 'C-', 'D+', 'D'].includes(l)) cToD++;
    else f++;
  }
  return { a, bPlusToCPlus, cToD, f };
}

export interface Order130ExamExportInput {
  number: string;
  subjectCode: string;
  subjectName: string;
  course: number;
  semester: number;
  groupName: string;
  specialtyText: string;
  qualificationText: string;
  examinerName: string;
  examDate: Date | null;
  writtenStart?: string | null;
  writtenEnd?: string | null;
  oralStart?: string | null;
  oralEnd?: string | null;
  totalDurationMinutes?: number | null;
  rows: Array<{
    index: number;
    fullName: string;
    admissionRating: number | null;
    ticketNumber: string | null;
    writtenScore: number | null;
    oralScore: number | null;
    examTotalScore: number | null;
    finalScore: number | null;
    letter: string | null;
    gpa: number | null;
  }>;
}

/**
 * Generates bilingual KK/RU Exam Statement matching ETEC "Образец_экзаменационной_ведомости.xlsx"
 * (Форма к Приказу МОН РК от 06.04.2020 №130).
 */
export async function generateOrder130ExamXlsx(
  input: Order130ExamExportInput
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'АИС ETEC Platonus';
  const ws = wb.addWorksheet('Экзаменационная ведомость');

  ws.mergeCells('E1:L1');
  ws.getCell('E1').value =
    'ҚР БҒМ 06.04.2020 ж. № 130 бұйрығының нысаны / Форма к Приказу МОН РК от 06.04.2020 года № 130';
  ws.getCell('E1').alignment = { horizontal: 'right' };
  ws.getCell('E1').font = { size: 9, italic: true };

  ws.mergeCells('A2:L2');
  ws.getCell('A2').value =
    'ҚАЗАҚСТАН РЕСПУБЛИКАСЫНЫҢ ОҚУ-АҒАРТУ МИНИСТРЛІГІ / МИНИСТЕРСТВО ПРОСВЕЩЕНИЯ РЕСПУБЛИКИ КАЗАХСТАН';
  ws.getCell('A2').alignment = { horizontal: 'center' };
  ws.getCell('A2').font = { bold: true, size: 10 };

  ws.mergeCells('A3:L3');
  ws.getCell('A3').value = `Емтихан ведомосы / Экзаменационная ведомость № ${input.number}`;
  ws.getCell('A3').alignment = { horizontal: 'center' };
  ws.getCell('A3').font = { bold: true, size: 12 };

  ws.mergeCells('A4:L4');
  ws.getCell('A4').value =
    '«Еуразия технико-экономикалық колледжі» мекемесі / Учреждение «Евразийский технико-экономический колледж»';
  ws.getCell('A4').alignment = { horizontal: 'center' };
  ws.getCell('A4').font = { bold: true, size: 10 };

  ws.mergeCells('A6:L6');
  ws.getCell('A6').value = `Модуль немесе пән / По дисциплине (модулю): [${input.subjectCode}] ${input.subjectName}`;
  ws.mergeCells('A7:L7');
  ws.getCell('A7').value = `Курсы / курс: ${input.course}   |   Семестр: ${input.semester}   |   Тобы / группа: ${input.groupName}`;
  ws.mergeCells('A8:L8');
  ws.getCell('A8').value = `Мамандық / специальность: ${input.specialtyText}`;
  ws.mergeCells('A9:L9');
  ws.getCell('A9').value = `Біліктілік / квалификация: ${input.qualificationText}`;
  ws.mergeCells('A10:L10');
  ws.getCell('A10').value = `Емтихан алушы / экзаменатор: ${input.examinerName}`;

  // Multi-row header matching Order #130
  ws.mergeCells('A12:A14');
  ws.getCell('A12').value = '№ р/с\nп/п';
  ws.mergeCells('B12:C13');
  ws.getCell('B12').value = 'Емтиханға жіберу рейтингі /\nРейтинг допуска к экзамену';
  ws.mergeCells('D12:D14');
  ws.getCell('D12').value = 'Билет № /\nНомер билета';
  ws.mergeCells('E12:E14');
  ws.getCell('E12').value = 'Білім алушының Т.А.Ә. /\nФ.И.О. обучающегося';
  ws.mergeCells('F12:K12');
  ws.getCell('F12').value = 'Емтихандар бойынша бағалар / Оценки по экзаменам';
  ws.mergeCells('L12:L14');
  ws.getCell('L12').value = 'Емтихан алушының қолы /\nПодпись экзаменатора';

  ws.mergeCells('F13:G13');
  ws.getCell('F13').value = 'Жазбаша / Письменно';
  ws.mergeCells('H13:I13');
  ws.getCell('H13').value = 'Ауызша / Устно';
  ws.mergeCells('J13:K13');
  ws.getCell('J13').value = 'Жалпы / Общая';

  ws.getCell('B14').value = 'Әріптік / Букв.';
  ws.getCell('C14').value = 'Сандық / Цифр.';
  ws.getCell('F14').value = 'Әріптік';
  ws.getCell('G14').value = 'Сандық';
  ws.getCell('H14').value = 'Әріптік';
  ws.getCell('I14').value = 'Сандық';
  ws.getCell('J14').value = 'Әріптік';
  ws.getCell('K14').value = 'Сандық';

  for (let r = 12; r <= 14; r++) {
    for (let c = 1; c <= 12; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.font = { bold: true, size: 8.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      cell.border = thinBorders();
    }
  }

  let currentRow = 15;
  for (const r of input.rows) {
    const rdMeta = r.admissionRating !== null ? scoreToGradeMeta(r.admissionRating) : null;
    const wMeta = r.writtenScore !== null ? scoreToGradeMeta(r.writtenScore) : null;
    const oMeta = r.oralScore !== null ? scoreToGradeMeta(r.oralScore) : null;
    const totalMeta = r.finalScore !== null ? scoreToGradeMeta(r.finalScore) : null;

    const row = ws.getRow(currentRow);
    row.values = [
      r.index,
      rdMeta?.letter ?? '—',
      rdMeta ? rdMeta.gpa.toFixed(2) : '—',
      r.ticketNumber ?? '',
      r.fullName,
      wMeta?.letter ?? '',
      wMeta ? wMeta.gpa.toFixed(2) : '',
      oMeta?.letter ?? '',
      oMeta ? oMeta.gpa.toFixed(2) : '',
      r.letter ?? totalMeta?.letter ?? '',
      r.gpa !== null ? r.gpa.toFixed(2) : totalMeta ? totalMeta.gpa.toFixed(2) : '',
      '',
    ];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > 12) return;
      cell.border = thinBorders();
      cell.font = { size: 9 };
      cell.alignment = { horizontal: col === 5 ? 'left' : 'center', vertical: 'middle' };
    });
    currentRow++;
  }

  const counts = countLetterGroups(input.rows.map((r) => r.letter));
  currentRow++;
  const dateStr = input.examDate
    ? new Date(input.examDate).toLocaleDateString('ru-RU')
    : '"____" ______________ 202___ ж./г.';
  ws.getCell(`A${currentRow}`).value = `Күні / Дата: ${dateStr}`;
  ws.getCell(`I${currentRow}`).value = 'Бағалардың саны / Количество оценок:';
  ws.getCell(`I${currentRow}`).font = { bold: true, size: 9 };

  ws.getCell(`A${currentRow + 1}`).value = `Жазбаша / письменного: ${input.writtenStart || '___'} – ${input.writtenEnd || '___'}`;
  ws.getCell(`I${currentRow + 1}`).value = `A, A-: ${counts.a}`;

  ws.getCell(`A${currentRow + 2}`).value = `Ауызша / устного: ${input.oralStart || '___'} – ${input.oralEnd || '___'}`;
  ws.getCell(`I${currentRow + 2}`).value = `B+, B, B-, C+: ${counts.bPlusToCPlus}`;

  const hrs = input.totalDurationMinutes ? Math.floor(input.totalDurationMinutes / 60) : '___';
  const mins = input.totalDurationMinutes ? input.totalDurationMinutes % 60 : '___';
  ws.getCell(`A${currentRow + 3}`).value = `Барлық сағат / Всего часов: ${hrs} ч. ${mins} мин.`;
  ws.getCell(`I${currentRow + 3}`).value = `C, C-, D+, D: ${counts.cToD}`;

  ws.getCell(`A${currentRow + 4}`).value = `Емтихан алушының қолы / Подпись экзаменатора: ________________ / ${input.examinerName}`;
  ws.getCell(`I${currentRow + 4}`).value = `FX, F: ${counts.f}`;

  ws.getCell(`A${currentRow + 5}`).value = 'Офис-тіркеуші / Офис Регистратора: ________________ (қолы / подпись)';

  ws.columns = [
    { width: 6 },
    { width: 9 },
    { width: 9 },
    { width: 10 },
    { width: 32 },
    { width: 8 },
    { width: 8 },
    { width: 8 },
    { width: 8 },
    { width: 8 },
    { width: 8 },
    { width: 16 },
  ];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export interface Order130CreditExportInput {
  number: string;
  academicYear: string;
  subjectCode: string;
  subjectName: string;
  course: number;
  semester: number;
  groupName: string;
  specialtyText: string;
  teacherName: string;
  examDate: Date | null;
  rows: Array<{
    index: number;
    fullName: string;
    ro1: number | null;
    ro2: number | null;
    ro3: number | null;
    ro4: number | null;
    ro5: number | null;
    roAvg: number | null;
    creditScore: number | null;
    finalScore: number | null;
    letter: string | null;
    gpa: number | null;
    traditional: string | null;
  }>;
}

/**
 * Generates bilingual KK/RU Credit/Intermediate Attestation Statement matching ETEC "Образец зачетной ведомости.xlsx"
 * (Форма к Приказу МОН РК от 06.04.2020 №130, ОН 1..5 / РО 1..5).
 */
export async function generateOrder130CreditXlsx(
  input: Order130CreditExportInput
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'АИС ETEC Platonus';
  const ws = wb.addWorksheet('Зачётная ведомость');

  ws.mergeCells('E1:N1');
  ws.getCell('E1').value =
    'ҚР БҒМ 06.04.2020 ж. № 130 бұйрығының нысаны / Форма к Приказу МОН РК от 06.04.2020 года № 130';
  ws.getCell('E1').alignment = { horizontal: 'right' };
  ws.getCell('E1').font = { size: 9, italic: true };

  ws.mergeCells('A2:N2');
  ws.getCell('A2').value =
    'ҚАЗАҚСТАН РЕСПУБЛИКАСЫНЫҢ ОҚУ-АҒАРТУ МИНИСТРЛІГІ / МИНИСТЕРСТВО ПРОСВЕЩЕНИЯ РЕСПУБЛИКИ КАЗАХСТАН';
  ws.getCell('A2').alignment = { horizontal: 'center' };
  ws.getCell('A2').font = { bold: true, size: 10 };

  ws.mergeCells('A3:N3');
  ws.getCell('A3').value = 'Алматы қалалық білім басқармасы / Управление образования города Алматы';
  ws.getCell('A3').alignment = { horizontal: 'center' };

  ws.mergeCells('A4:N4');
  ws.getCell('A4').value =
    '«Еуразия технико-экономикалық колледжі» мекемесі / Учреждение «Евразийский технико-экономический колледж»';
  ws.getCell('A4').alignment = { horizontal: 'center' };
  ws.getCell('A4').font = { bold: true };

  ws.mergeCells('A5:N5');
  ws.getCell('A5').value = `Аралық бағалау ведомосы / Ведомость промежуточной аттестации № ${input.number}`;
  ws.getCell('A5').alignment = { horizontal: 'center' };
  ws.getCell('A5').font = { bold: true, size: 12 };

  ws.mergeCells('A6:N6');
  ws.getCell('A6').value = `${input.academicYear} оқу жылы / учебный год`;
  ws.getCell('A6').alignment = { horizontal: 'center' };

  ws.mergeCells('A7:N7');
  ws.getCell('A7').value = `Пән / предмет: [${input.subjectCode}] ${input.subjectName}`;
  ws.mergeCells('A8:N8');
  ws.getCell('A8').value = `Курс: ${input.course}   |   Семестр: ${input.semester}   |   Топ / группа: ${input.groupName}`;
  ws.mergeCells('A9:N9');
  ws.getCell('A9').value = `Мамандық / специальность: ${input.specialtyText}`;
  ws.mergeCells('A10:N10');
  ws.getCell('A10').value = `Пән мұғалімі / Преподаватель: ${input.teacherName}`;

  ws.mergeCells('A12:A13');
  ws.getCell('A12').value = '№ р/с\nп/п';
  ws.mergeCells('B12:C13');
  ws.getCell('B12').value = 'Білім алушының Т.А.Ә. /\nФ.И.О. обучающегося';
  ws.mergeCells('D12:J12');
  ws.getCell('D12').value = 'Оқу нәтижесі / Результат обучения';
  ws.mergeCells('K12:N12');
  ws.getCell('K12').value = 'Қорытынды бағалау / Итоговая оценка';

  const subHeaders = [
    'ОН 1 / РО 1',
    'ОН 2 / РО 2',
    'ОН 3 / РО 3',
    'ОН 4 / РО 4',
    'ОН 5 / РО 5',
    'Орташа балл /\nСредний балл',
    'Аралық бағалау /\nЗачёт',
    'Балл',
    'Әріптік /\nБуквенная',
    'Цифрлық /\nЦифровая',
    'Дәстүрлі /\nТрадиционная',
  ];
  subHeaders.forEach((h, idx) => {
    ws.getCell(13, 4 + idx).value = h;
  });

  for (let r = 12; r <= 13; r++) {
    for (let c = 1; c <= 14; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.font = { bold: true, size: 8.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      cell.border = thinBorders();
    }
  }

  let cur = 14;
  for (const r of input.rows) {
    ws.mergeCells(`B${cur}:C${cur}`);
    const row = ws.getRow(cur);
    row.getCell(1).value = r.index;
    row.getCell(2).value = r.fullName;
    row.getCell(4).value = r.ro1 ?? '';
    row.getCell(5).value = r.ro2 ?? '';
    row.getCell(6).value = r.ro3 ?? '';
    row.getCell(7).value = r.ro4 ?? '';
    row.getCell(8).value = r.ro5 ?? '';
    row.getCell(9).value = r.roAvg !== null ? r.roAvg.toFixed(1) : '';
    row.getCell(10).value = r.creditScore ?? '';
    row.getCell(11).value = r.finalScore !== null ? r.finalScore.toFixed(1) : '';
    row.getCell(12).value = r.letter ?? '';
    row.getCell(13).value = r.gpa !== null ? r.gpa.toFixed(2) : '';
    row.getCell(14).value = r.traditional ?? '';

    for (let c = 1; c <= 14; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorders();
      cell.font = { size: 9 };
      cell.alignment = { horizontal: c === 2 ? 'left' : 'center', vertical: 'middle' };
    }
    cur++;
  }

  const counts = countLetterGroups(input.rows.map((r) => r.letter));
  cur++;
  ws.getCell(`B${cur}`).value = `Пән мұғалімі / Преподаватель: ________________ / ${input.teacherName}`;
  ws.getCell(`K${cur}`).value = 'Бағалардың саны / Количество оценок:';
  ws.getCell(`K${cur}`).font = { bold: true, size: 9 };

  ws.getCell(`B${cur + 1}`).value = 'Оқу бөлімінің басшысы / Зав. учебного отдела: ________________';
  ws.getCell(`K${cur + 1}`).value = `A, A-: ${counts.a}`;
  ws.getCell(`K${cur + 2}`).value = `B+, B, B-, C+: ${counts.bPlusToCPlus}`;
  ws.getCell(`K${cur + 3}`).value = `C, C-, D+, D: ${counts.cToD}`;
  ws.getCell(`K${cur + 4}`).value = `FX, F: ${counts.f}`;
  const dateStr = input.examDate
    ? new Date(input.examDate).toLocaleDateString('ru-RU')
    : '"____" ______________ 202___ ж./г.';
  ws.getCell(`B${cur + 3}`).value = `Бағалау уақыты / Время проведения зачета: ${dateStr}`;

  ws.columns = [
    { width: 6 },
    { width: 18 },
    { width: 16 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 11 },
    { width: 11 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 16 },
  ];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export interface GroupSummarySubjectCol {
  streamId: string;
  subjectCode: string;
  subjectName: string;
  hoursTotal: number;
  controlFormLabel: string;
}

export interface GroupSummaryStudentRow {
  index: number;
  studentId: string;
  fullName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  fundingSource: string;
  tuitionDebt: number;
  scoresByStream: Record<string, { score: number | null; letter: string | null; trad5: number | null }>;
  evaluation: ScholarshipEvaluation;
}

export interface GroupSummaryExportInput {
  academicYear: string;
  groupName: string;
  course: number;
  semester: number;
  subjects: GroupSummarySubjectCol[];
  students: GroupSummaryStudentRow[];
}

/**
 * Generates bilingual KK/RU Group Summary Sheet matching ETEC "Образец сводной ведомости.xlsx"
 * with automatic scholarship row coloring (green=enhanced, white=standard, brown=lost, red=paid debt > 100k).
 */
export async function generateGroupSummaryXlsx(
  input: GroupSummaryExportInput
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'АИС ETEC Platonus';
  const ws = wb.addWorksheet('Сводная ведомость');

  const subjCount = Math.max(1, input.subjects.length);
  const startStatsCol = 3 + subjCount; // 1=№, 2=ФИО, 3..(2+N)=subjects, then 7 stats cols
  const lastCol = startStatsCol + 6;

  ws.mergeCells(1, 1, 1, lastCol);
  ws.getCell(1, 1).value = 'СВОДНАЯ ВЕДОМОСТЬ / ЖИЫНТЫҚ ВЕДОМОСТЬ';
  ws.getCell(1, 1).font = { bold: true, size: 13 };
  ws.getCell(1, 1).alignment = { horizontal: 'center' };

  ws.mergeCells(2, 1, 2, lastCol);
  ws.getCell(2, 1).value = `Оқу жылы / Учебный год: ${input.academicYear}   |   Топ / Группа: ${input.groupName}   |   Курс: ${input.course}, Семестр: ${input.semester}`;
  ws.getCell(2, 1).font = { bold: true, size: 10 };

  // Header rows (rows 4..6)
  ws.mergeCells(4, 1, 6, 1);
  ws.getCell(4, 1).value = '№';
  ws.mergeCells(4, 2, 4, 2);
  ws.getCell(4, 2).value = 'Білім алушының Т.А.Ә. / Ф.И.О.';
  ws.getCell(5, 2).value = 'Кол-во часов:';
  ws.getCell(6, 2).value = 'Форма контроля:';

  input.subjects.forEach((subj, i) => {
    const col = 3 + i;
    ws.getCell(4, col).value = `${i + 1}. ${subj.subjectName}`;
    ws.getCell(5, col).value = subj.hoursTotal;
    ws.getCell(6, col).value = subj.controlFormLabel;
  });

  const statHeaders = [
    '"5"',
    '"4"',
    '"3"',
    '% Үлгерімі',
    '% Білім сапасы',
    'Орта баллы',
    'Стипендия / Статус оплаты',
  ];
  statHeaders.forEach((h, idx) => {
    ws.mergeCells(4, startStatsCol + idx, 6, startStatsCol + idx);
    ws.getCell(4, startStatsCol + idx).value = h;
  });

  for (let r = 4; r <= 6; r++) {
    for (let c = 1; c <= lastCol; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { bold: true, size: 8.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorders();
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {
          argb:
            c >= startStatsCol && c <= startStatsCol + 2
              ? 'FFFFF7ED'
              : c > startStatsCol + 2
              ? 'FFFEF3C7'
              : 'FFF8FAFC',
        },
      };
    }
  }

  let rowNum = 7;
  for (const st of input.students) {
    const row = ws.getRow(rowNum);
    row.getCell(1).value = st.index;
    row.getCell(2).value = st.fullName;

    input.subjects.forEach((subj, idx) => {
      const val = st.scoresByStream[subj.streamId];
      row.getCell(3 + idx).value =
        val && val.score !== null ? `${Math.round(val.score)} (${val.trad5 ?? ''})` : '—';
    });

    row.getCell(startStatsCol).value = st.evaluation.count5;
    row.getCell(startStatsCol + 1).value = st.evaluation.count4;
    row.getCell(startStatsCol + 2).value = st.evaluation.count3;
    row.getCell(startStatsCol + 3).value = `${st.evaluation.passPercent}%`;
    row.getCell(startStatsCol + 4).value = `${st.evaluation.qualityPercent}%`;
    row.getCell(startStatsCol + 5).value = st.evaluation.avgScore ?? '—';
    row.getCell(startStatsCol + 6).value = st.evaluation.labelRu;

    for (let c = 1; c <= lastCol; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorders();
      cell.font = { size: 9, bold: c === 2 || c === lastCol };
      cell.alignment = { horizontal: c === 2 || c === lastCol ? 'left' : 'center', vertical: 'middle' };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: st.evaluation.excelBgArgb },
      };
    }
    rowNum++;
  }

  // Per-subject summary footer (matching Образец сводной ведомости.xlsx R35..R41)
  ws.mergeCells(rowNum, 1, rowNum, lastCol);
  ws.getCell(rowNum, 1).value =
    'Әр пән бойынша топтың оқу үлгерімі / Успеваемость группы по каждому предмету';
  ws.getCell(rowNum, 1).font = { bold: true, size: 9 };
  ws.getCell(rowNum, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  rowNum++;

  const footerLabels = ['"5"', '"4"', '"3"', '% Үлгерімі', '% Білім сапасы', 'Орта баллы'];
  footerLabels.forEach((lbl, fIdx) => {
    const r = ws.getRow(rowNum + fIdx);
    r.getCell(2).value = lbl;
    r.getCell(2).font = { bold: true, size: 9 };
    r.getCell(2).border = thinBorders();

    input.subjects.forEach((subj, sIdx) => {
      const scores = input.students
        .map((st) => st.scoresByStream[subj.streamId]?.score ?? null)
        .filter((v): v is number => v !== null);
      const c5 = scores.filter((s) => s >= 90).length;
      const c4 = scores.filter((s) => s >= 70 && s < 90).length;
      const c3 = scores.filter((s) => s >= 50 && s < 70).length;
      const tot = scores.length;
      const cell = r.getCell(3 + sIdx);
      if (fIdx === 0) cell.value = c5;
      else if (fIdx === 1) cell.value = c4;
      else if (fIdx === 2) cell.value = c3;
      else if (fIdx === 3) cell.value = tot > 0 ? `${Math.round(((c5 + c4 + c3) / tot) * 100)}%` : '—';
      else if (fIdx === 4) cell.value = tot > 0 ? `${Math.round(((c5 + c4) / tot) * 100)}%` : '—';
      else cell.value = tot > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / tot) * 10) / 10 : '—';
      cell.border = thinBorders();
      cell.alignment = { horizontal: 'center' };
      cell.font = { size: 9 };
    });
  });

  const sigRow = rowNum + footerLabels.length + 2;
  ws.getCell(sigRow, 2).value = 'Зав. отделением: ________________________';
  ws.getCell(sigRow + 1, 2).value = 'Офис-регистратор: ________________________';

  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 30;
  for (let i = 0; i < subjCount; i++) {
    ws.getColumn(3 + i).width = 14;
  }
  ws.getColumn(startStatsCol).width = 7;
  ws.getColumn(startStatsCol + 1).width = 7;
  ws.getColumn(startStatsCol + 2).width = 7;
  ws.getColumn(startStatsCol + 3).width = 11;
  ws.getColumn(startStatsCol + 4).width = 12;
  ws.getColumn(startStatsCol + 5).width = 11;
  ws.getColumn(startStatsCol + 6).width = 28;

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}
