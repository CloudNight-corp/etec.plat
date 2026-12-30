import ExcelJS from 'exceljs';
import { buildDocumentTitle, buildPortalFileName, formatSemesterPeriod } from '@/lib/file-name';
import { scoreToGrade5 } from './grade-scale';
import { compareKzRu } from './kz-sort';
import { scoreToGradeMeta } from './grading';

export type ScholarshipTier =
  | 'ENHANCED'
  | 'STANDARD'
  | 'LOST'
  | 'PENDING'
  | 'EARLY'
  | 'PAID_OK'
  | 'PAID_DEBT';

export type SummaryPeriod =
  | 'SEM1'
  | 'SEM2'
  | 'YEAR_1'
  | 'YEARS_3'
  | 'YEARS_4'
  | 'ALL';

export const SUMMARY_PERIOD_LABELS: Record<SummaryPeriod, string> = {
  SEM1: '1 семестр',
  SEM2: '2 семестр',
  YEAR_1: 'За 1 учебный год',
  YEARS_3: 'За 3 года обучения',
  YEARS_4: 'За 4 года обучения',
  ALL: 'За весь период обучения',
};

export interface ScholarshipEvaluation {
  tier: ScholarshipTier;
  labelRu: string;
  preliminaryTier?: ScholarshipTier;
  preliminaryLabelRu?: string;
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

export function scoreToTraditionalNumeric(
  score: number | null,
  roundFirst = false
): 5 | 4 | 3 | 2 | null {
  return scoreToGrade5(score, { roundFirst });
}

/**
 * Evaluates a student's results for Group Summary & Scholarship color coding:
 * - When group is not yet complete (groupEarlyLabel set, section 1.1):
 *   grant students get tier = 'EARLY' ("Рано: закрыто X из Y") while preliminaryTier
 *   is kept separately for the "Показать предварительно" toggle.
 * - Grant (STATE_GRANT): all "5" (>=90) -> ENHANCED (green); no "3"/"2" (all >=70) -> STANDARD (white);
 *   any "3" or "2" (<70) -> LOST (amber).
 * - Paid (PAID): tuitionDebt > debtThreshold -> PAID_DEBT (red tint), else PAID_OK (light gray/white).
 */
export function evaluateStudentSummary(params: {
  fundingType: 'STATE_GRANT' | 'PAID';
  tuitionDebt: number;
  debtThreshold: number;
  scores: Array<number | null>;
  groupEarlyLabel?: string | null;
  roundFirst?: boolean;
}): ScholarshipEvaluation {
  const validScores = params.scores.filter(
    (s): s is number => s !== null && s !== undefined && !Number.isNaN(s)
  );
  let count5 = 0;
  let count4 = 0;
  let count3 = 0;
  let count2 = 0;

  for (const s of validScores) {
    const t = scoreToTraditionalNumeric(s, Boolean(params.roundFirst));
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
      labelRu: debtAlert ? 'Платное, долг' : 'Платное',
      excelBgArgb: debtAlert ? 'FFFFDCDC' : 'FFECEFF4',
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

  let prelimTier: ScholarshipTier = 'STANDARD';
  let prelimLabel = 'Обычная';
  let prelimBg = 'FFFFFFFF';

  if (total === 0) {
    prelimTier = 'PENDING';
    prelimLabel = 'Нет оценок';
    prelimBg = 'FFF8FAFC';
  } else if (count3 > 0 || count2 > 0) {
    prelimTier = 'LOST';
    prelimLabel = 'Лишение';
    prelimBg = 'FFFFF0B8';
  } else if (count5 === total && count5 > 0) {
    prelimTier = 'ENHANCED';
    prelimLabel = 'Повышенная';
    prelimBg = 'FFDCF7E6';
  }

  if (params.groupEarlyLabel) {
    return {
      tier: 'EARLY',
      labelRu: params.groupEarlyLabel,
      preliminaryTier: prelimTier,
      preliminaryLabelRu: prelimLabel,
      excelBgArgb: 'FFF1F5F9',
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
    tier: prelimTier,
    labelRu: prelimLabel,
    preliminaryTier: prelimTier,
    preliminaryLabelRu: prelimLabel,
    excelBgArgb: prelimBg,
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
  formattedSubjectLine?: string;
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
 * Generates bilingual KK/RU Exam Statement matching EXACTLY ETEC "Образец_экзаменационной_ведомости.xlsx"
 * (Форма к Приказу МОН РК от 06.04.2020 №130, A..L, headers R13..R15, data R16..).
 */
export async function generateOrder130ExamXlsx(
  input: Order130ExamExportInput
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  wb.title = buildDocumentTitle(
    buildPortalFileName({
      kind: 'EXAM_STATEMENT',
      ext: 'xlsx',
      docNumber: input.number,
      groupName: input.groupName,
      subjectName: input.subjectName,
    })
  );
  const ws = wb.addWorksheet('Экзаменационная ведомость');

  ws.mergeCells('E1:L1');
  ws.getCell('E1').value =
    'ҚР БҒМ 06.04.2020 ж. № 130 бұйрығының нысаны/\nФорма к Приказу МОН РК от 06.04.2020 года № 130';
  ws.getCell('E1').alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
  ws.getCell('E1').font = { name: 'Times New Roman', size: 9, italic: true };
  ws.getRow(1).height = 26;

  ws.mergeCells('A2:L2');
  ws.getCell('A2').value =
    'ҚАЗАҚСТАН РЕСПУБЛИКАСЫНЫҢ ОҚУ-АҒАРТУ МИНИСТРЛІГІ   /   МИНИСТЕРСТВО ПРОСВЕЩЕНИЯ РЕСПУБЛИКИ КАЗАХСТАН';
  ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A2').font = { name: 'Times New Roman', bold: true, size: 10 };

  ws.mergeCells('A3:L3');
  ws.getCell('A3').value =
    'Емтихан ведомосы/Экзаменационная ведомость\n(білім алушыларды кредиттік және (немесе) модульдік оқыту технологиясы бойынша аралық аттестаттау үшін /\nдля промежуточной аттестации обучающихся по кредитной и (или) модульной технологии обучения)';
  ws.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A3').font = { name: 'Times New Roman', bold: true, size: 10 };
  ws.getRow(3).height = 38;

  ws.mergeCells('A4:L4');
  ws.getCell('A4').value =
    '«Еуразия технико-экономикалық колледжі» мекемесі  /  Учреждение «Евразийский технико-экономический колледж»';
  ws.getCell('A4').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A4').font = { name: 'Times New Roman', bold: true, size: 10 };

  ws.mergeCells('A5:L5');
  ws.getCell('A5').value =
    '(техникалық және кәсіптік, орта білімнен кейінгі білім беру ұйымының атауы /\nнаименование организации технического и профессионального, послесреднего образования)';
  ws.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A5').font = { name: 'Times New Roman', italic: true, size: 8.5 };
  ws.getRow(5).height = 24;

  ws.mergeCells('A6:L6');
  ws.getCell('A6').value =
    `Емтихан ведомосы/Экзаменационная ведомость № ${input.number} (білім алушыларды аралық аттестаттау үшін / для промежуточной аттестации)`;
  ws.getCell('A6').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A6').font = { name: 'Times New Roman', bold: true, size: 11 };

  ws.mergeCells('A7:L7');
  const examSubjectText = (input.formattedSubjectLine || input.subjectName || '').trim();
  ws.getCell('A7').value = {
    richText: [
      {
        text: 'Модуль немесе пән бойынша модуль индексі/Индекс модуля, по дисциплине и (или) модулю: ',
        font: { name: 'Times New Roman', size: 10 },
      },
      {
        text: examSubjectText,
        font: { name: 'Times New Roman', bold: true, size: 10 },
      },
    ],
  };
  ws.getCell('A7').alignment = { vertical: 'middle', wrapText: true };
  if (examSubjectText.length > 55) ws.getRow(7).height = 28;

  ws.mergeCells('A8:L8');
  ws.getCell('A8').value = `${input.course} курсы/курса     ${input.semester} семестр,     ${input.groupName} тобы/группы`;
  ws.getCell('A8').font = { name: 'Times New Roman', size: 10 };

  ws.mergeCells('A9:L9');
  ws.getCell('A9').value = `мамандық/специальность: ${input.specialtyText}`;
  ws.getCell('A9').font = { name: 'Times New Roman', size: 10 };

  ws.mergeCells('A10:L10');
  ws.getCell('A10').value = `біліктілік/квалификация: ${input.qualificationText}`;
  ws.getCell('A10').font = { name: 'Times New Roman', size: 10 };

  ws.mergeCells('A11:L11');
  ws.getCell('A11').value = `емтихан алушы/экзаменатор: ${input.examinerName}`;
  ws.getCell('A11').font = { name: 'Times New Roman', size: 10 };

  ws.mergeCells('A12:L12');
  ws.getCell('A12').value =
    '(тегі, аты, әкесінің аты болған жағдайда/фамилия, имя, отчество (при его наличии))';
  ws.getCell('A12').alignment = { horizontal: 'center' };
  ws.getCell('A12').font = { name: 'Times New Roman', italic: true, size: 8.5 };

  // Exact template multi-row header on rows 13..15
  ws.mergeCells('A13:A15');
  ws.getCell('A13').value = '№ р/с\nп/п';
  ws.mergeCells('B13:C14');
  ws.getCell('B13').value = 'Емтиханға жіберу рейтингі/\nРейтинг допуска к экзамену';
  ws.mergeCells('D13:D15');
  ws.getCell('D13').value = 'Емтихан билетінің нөмірі/\nНомер экзаменационного билета';
  ws.mergeCells('E13:E15');
  ws.getCell('E13').value =
    'Емтихан алушының Т.А.Ә. (болған жағдайда)/\nФамилия, имя, отчество (при его наличии) экзаменующегося';
  ws.mergeCells('F13:K13');
  ws.getCell('F13').value = 'Емтихандар бойынша бағалар/\nОценки по экзаменам';
  ws.mergeCells('L13:L15');
  ws.getCell('L13').value = 'Емтихан алушының қолы/\nПодпись экзаменатора';

  ws.mergeCells('F14:G14');
  ws.getCell('F14').value = 'Жазбаша/\nПисьменно';
  ws.mergeCells('H14:I14');
  ws.getCell('H14').value = 'Ауызша/\nУстно';
  ws.mergeCells('J14:K14');
  ws.getCell('J14').value = 'Жалпы/\nОбщая';

  ws.getCell('B15').value = 'Әріптік/\nБуквенная';
  ws.getCell('C15').value = 'Сандық эквивалент/\nЦифровая';
  ws.getCell('F15').value = 'Әріптік/\nБуквенная';
  ws.getCell('G15').value = 'Сандық эквивалент/\nЦифровая';
  ws.getCell('H15').value = 'Әріптік/\nБуквенная';
  ws.getCell('I15').value = 'Сандық эквивалент/\nЦифровая';
  ws.getCell('J15').value = 'Әріптік/\nБуквенная';
  ws.getCell('K15').value = 'Сандық эквивалент/\nЦифровая';

  ws.getRow(13).height = 28;
  ws.getRow(14).height = 24;
  ws.getRow(15).height = 30;

  for (let r = 13; r <= 15; r++) {
    for (let c = 1; c <= 12; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.font = { name: 'Times New Roman', bold: true, size: 8.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      cell.border = thinBorders();
    }
  }

  // Data rows starting at Row 16 (min 25 rows matching template 16..40)
  const totalSlots = Math.max(25, input.rows.length);
  let currentRow = 16;
  for (let idx = 0; idx < totalSlots; idx++) {
    const r = input.rows[idx];
    const row = ws.getRow(currentRow);
    row.height = 19;

    if (r) {
      const rdMeta = r.admissionRating !== null ? scoreToGradeMeta(r.admissionRating) : null;
      const wMeta = r.writtenScore !== null ? scoreToGradeMeta(r.writtenScore) : null;
      const oMeta = r.oralScore !== null ? scoreToGradeMeta(r.oralScore) : null;
      const totalMeta = r.finalScore !== null ? scoreToGradeMeta(r.finalScore) : null;

      row.values = [
        idx + 1,
        rdMeta?.letter ?? '',
        rdMeta ? rdMeta.gpa.toFixed(2) : '',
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
    } else {
      row.values = [idx + 1, '', '', '', '', '', '', '', '', '', '', ''];
    }

    for (let c = 1; c <= 12; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorders();
      cell.font = { name: 'Times New Roman', size: 9.5 };
      cell.alignment = { horizontal: c === 5 ? 'left' : 'center', vertical: 'middle' };
    }
    currentRow++;
  }

  // Footer matching rows 41..48 of template
  const counts = countLetterGroups(input.rows.map((r) => r.letter));
  const dateStr = input.examDate
    ? `"${String(new Date(input.examDate).getDate()).padStart(2, '0')}" ${new Date(
        input.examDate
      ).toLocaleDateString('ru-RU', { month: 'long' })} ${new Date(
        input.examDate
      ).getFullYear()} ж./г.`
    : '"____" ______________ 20___ ж./г.';

  ws.mergeCells(`A${currentRow}:L${currentRow}`);
  ws.getCell(`A${currentRow}`).value = dateStr;
  ws.getCell(`A${currentRow}`).font = { name: 'Times New Roman', size: 9.5 };
  currentRow++;

  ws.getCell(`A${currentRow}`).value = 'Емтиханды өткізу уақыты/Время проведения экзаменов:';
  ws.getCell(`I${currentRow}`).value = 'Бағалардың саны:/';
  ws.getCell(`I${currentRow}`).font = { name: 'Times New Roman', bold: true, size: 9.5 };

  ws.getCell(`A${currentRow + 1}`).value = `жазбаша/письменного   басталуы/начало ${input.writtenStart || '___'}   аяқталуы/окончание ${input.writtenEnd || '___'}`;
  ws.getCell(`I${currentRow + 1}`).value = 'Количество оценок:';
  ws.getCell(`I${currentRow + 1}`).font = { name: 'Times New Roman', bold: true, size: 9.5 };

  ws.getCell(`A${currentRow + 2}`).value = `ауызша/устного   басталуы/начало ${input.oralStart || '___'}   аяқталуы/окончание ${input.oralEnd || '___'}`;
  ws.getCell(`I${currentRow + 2}`).value = `А, А- ____________ ${counts.a};`;

  const hrs = input.totalDurationMinutes ? Math.floor(input.totalDurationMinutes / 60) : '___';
  const mins = input.totalDurationMinutes ? input.totalDurationMinutes % 60 : '___';
  ws.getCell(`A${currentRow + 3}`).value = `Емтихан өткізуге арналған барлық сағат ${hrs} сағат ${mins} мин`;
  ws.getCell(`I${currentRow + 3}`).value = `В+, В, В-, С+ ______ ${counts.bPlusToCPlus};`;

  ws.getCell(`A${currentRow + 4}`).value = `Всего часов на проведение экзаменов ${hrs} час ${mins} мин`;
  ws.getCell(`I${currentRow + 4}`).value = `С, С-, D+, D _______ ${counts.cToD};`;

  ws.getCell(`A${currentRow + 5}`).value = `Емтихан алушының қолы/Подпись экзаменатора ____________ / ${input.examinerName} (қолы /подпись)`;
  ws.getCell(`I${currentRow + 5}`).value = `F ________________ ${counts.f}.`;

  ws.getCell(`A${currentRow + 6}`).value = 'Офис-тіркеуші/Офис Регистратора ______________ (қолы /подпись)';

  for (let rr = currentRow; rr <= currentRow + 6; rr++) {
    ws.getCell(`A${rr}`).font = { name: 'Times New Roman', size: 9.5 };
    if (rr >= currentRow + 2 && rr <= currentRow + 5) {
      ws.getCell(`I${rr}`).font = { name: 'Times New Roman', size: 9.5 };
    }
  }

  ws.columns = [
    { width: 6 },
    { width: 10 },
    { width: 10 },
    { width: 11 },
    { width: 34 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 17 },
  ];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export interface Order130CreditExportInput {
  number: string;
  academicYear: string;
  subjectCode: string;
  subjectName: string;
  formattedSubjectLine?: string;
  course: number;
  semester: number;
  groupName: string;
  specialtyText: string;
  teacherName: string;
  examDate: Date | null;
  linkedModuleLabel?: string | null;
  courseworkEnabled?: boolean;
  courseworkHours?: number | null;
  courseworkLabelRu?: string | null;
  courseworkLabelKk?: string | null;
  hoursTotal?: number | null;
  linkedOutcomes?: Array<{
    code: string;
    codeKk: string;
    titleRu: string;
    titleKk: string;
  }>;
  rows: Array<{
    index: number;
    fullName: string;
    ro1: number | null;
    ro2: number | null;
    ro3: number | null;
    ro4: number | null;
    ro5: number | null;
    courseworkScore?: number | null;
    roAvg: number | null;
    creditScore: number | null;
    finalScore: number | null;
    letter: string | null;
    gpa: number | null;
    traditional: string | null;
  }>;
}

/**
 * Generates bilingual KK/RU Credit/Intermediate Attestation Statement matching EXACTLY
 * ETEC "Образец зачетной ведомости.xlsx" (Приказ МОН РК №130, A..N, headers R14..R16, data R17..).
 * When `courseworkEnabled` is true, inserts the extra "Курстық жұмыс / Курсовая" column right before "Средний балл"
 * (A..O, 15 cols, fitToWidth=1 landscape). For subjects without coursework, Form 130 stays 100% unchanged (A..N).
 */
export async function generateOrder130CreditXlsx(
  input: Order130CreditExportInput
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  wb.title = buildDocumentTitle(
    buildPortalFileName({
      kind: 'CREDIT_STATEMENT',
      ext: 'xlsx',
      docNumber: input.number,
      groupName: input.groupName,
      subjectName: input.subjectName,
    })
  );
  const ws = wb.addWorksheet('Зачётная ведомость');
  const hasCw = Boolean(input.courseworkEnabled);
  const lastCol = hasCw ? 15 : 14;
  const lastColLetter = hasCw ? 'O' : 'N';
  const roGroupEndLetter = hasCw ? 'K' : 'J';
  const finalGroupStartLetter = hasCw ? 'L' : 'K';

  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  ws.mergeCells(`E1:${lastColLetter}1`);
  ws.getCell('E1').value =
    'ҚР БҒМ 06.04.2020 ж. № 130 бұйрығының нысаны/\nФорма к Приказу МОН РК от 06.04.2020 года № 130';
  ws.getCell('E1').alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
  ws.getCell('E1').font = { name: 'Times New Roman', size: 9, italic: true };
  ws.getRow(1).height = 26;

  ws.mergeCells(`A2:${lastColLetter}2`);
  ws.getCell('A2').value =
    'ҚАЗАҚСТАН РЕСПУБЛИКАСЫНЫҢ ОҚУ-АҒАРТУ МИНИСТРЛІГІ   /   МИНИСТЕРСТВО ПРОСВЕЩЕНИЯ РЕСПУБЛИКИ КАЗАХСТАН';
  ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('A2').font = { name: 'Times New Roman', bold: true, size: 10 };

  ws.mergeCells(`A3:${lastColLetter}3`);
  ws.getCell('A3').value = 'Алматы қалалық білім басқармасы\nУправление образования города Алматы';
  ws.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A3').font = { name: 'Times New Roman', size: 9.5 };
  ws.getRow(3).height = 26;

  ws.mergeCells(`A4:${lastColLetter}4`);
  ws.getCell('A4').value =
    '«Еуразия технико-экономикалық колледжі» мекемесі  /  Учреждение «Евразийский технико-экономический колледж»\n(техникалық және кәсіптік, орта білімнен кейінгі білім беру ұйымының атауы / наименование организации технического и профессионального, послесреднего образования)';
  ws.getCell('A4').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A4').font = { name: 'Times New Roman', bold: true, size: 9.5 };
  ws.getRow(4).height = 34;

  ws.mergeCells(`A5:${lastColLetter}5`);
  ws.getCell('A5').value = hasCw
    ? `Аралық бағалау ведомосы (Сынақ және курстық жұмыс)/\nВедомость промежуточной аттестации (Зачёт и курсовая работа)\n№ ${input.number}`
    : `Аралық бағалау ведомосы/\nВедомость промежуточной аттестации\n№ ${input.number}`;
  ws.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('A5').font = { name: 'Times New Roman', bold: true, size: 11 };
  ws.getRow(5).height = 38;

  ws.mergeCells(`A6:${lastColLetter}6`);
  ws.getCell('A6').value = `${input.academicYear} оқу жылы/учебный год`;
  ws.getCell('A6').alignment = { horizontal: 'center' };
  ws.getCell('A6').font = { name: 'Times New Roman', size: 10 };

  ws.mergeCells(`A7:${lastColLetter}7`);
  const cwHoursSuffix =
    hasCw && input.courseworkHours
      ? ` (${input.hoursTotal ? `${input.hoursTotal} ч, из них курсовая ` : 'курсовая '}${input.courseworkHours} ч)`
      : '';
  const creditSubjectText = `${(input.formattedSubjectLine || input.subjectName || '').trim()}${cwHoursSuffix}`;
  ws.getCell('A7').value = {
    richText: [
      { text: 'Пән/ предмет: ', font: { name: 'Times New Roman', size: 10 } },
      { text: creditSubjectText, font: { name: 'Times New Roman', bold: true, size: 10 } },
    ],
  };
  ws.getCell('A7').alignment = { vertical: 'middle', wrapText: true };
  if (creditSubjectText.length > 70) ws.getRow(7).height = 28;
  ws.mergeCells(`A8:${lastColLetter}8`);
  ws.getCell('A8').value = `Курс: ${input.course}`;
  ws.mergeCells(`A9:${lastColLetter}9`);
  ws.getCell('A9').value = `Семестр: ${input.semester}`;
  ws.mergeCells(`A10:${lastColLetter}10`);
  ws.getCell('A10').value = `Топ/ группа: ${input.groupName}`;
  ws.mergeCells(`A11:${lastColLetter}11`);
  ws.getCell('A11').value = `Мамандық/ специальность: ${input.specialtyText}`;
  ws.mergeCells(`A12:${lastColLetter}12`);
  ws.getCell('A12').value = `Пән мұғалімі/ Преподаватель: ${input.teacherName}`;
  ws.mergeCells(`A13:${lastColLetter}13`);
  ws.getCell('A13').value =
    '(тегі, аты, әкесінің аты болған жағдайда/фамилия, имя, отчество (при его наличии))';
  ws.getCell('A13').alignment = { horizontal: 'center' };

  for (let rr = 8; rr <= 12; rr++) {
    ws.getCell(`A${rr}`).font = { name: 'Times New Roman', size: 10 };
  }
  ws.getCell('A13').font = { name: 'Times New Roman', italic: true, size: 8.5 };

  // Exact template headers R14..R16
  ws.mergeCells('A14:A16');
  ws.getCell('A14').value = '№ р/с\nп/п';
  ws.mergeCells('B14:C16');
  ws.getCell('B14').value =
    'Емтихан алушының Т.А.Ә.\n(болған жағдайда)/\nФамилия, имя, отчество\n(при его наличии) экзаменующегося';
  ws.mergeCells(`D14:${roGroupEndLetter}14`);
  ws.getCell('D14').value = 'Оқу нәтижесі/\nРезультат обучения';
  ws.mergeCells(`${finalGroupStartLetter}14:${lastColLetter}14`);
  ws.getCell(`${finalGroupStartLetter}14`).value = 'Қорытынды бағалау/\nИтоговая оценка';

  const roColHeaders = [0, 1, 2, 3, 4].map((idx) => {
    const lo = input.linkedOutcomes?.[idx];
    if (lo) return `${lo.codeKk}/\n${lo.code}`;
    return `ОН ${idx + 1}/\nРО ${idx + 1}`;
  });

  const cwHeader = `${input.courseworkLabelKk || 'Курстық жұмыс'}/\n${input.courseworkLabelRu || 'Курсовая'}`;

  const subHeaders = [
    ...roColHeaders,
    ...(hasCw ? [cwHeader] : []),
    'Орташа балл/\nСредний балл',
    'Аралық бағалау/\nПромежуточная аттестация\n(зачёт)',
    'Балл',
    'Әріптік/\nБуквенная',
    'Цифрлық/\nцифровая',
    'Дәстүрлі/\nТрадиционная',
  ];
  subHeaders.forEach((h, idx) => {
    const col = 4 + idx;
    ws.mergeCells(15, col, 16, col);
    ws.getCell(15, col).value = h;
  });

  ws.getRow(14).height = 26;
  ws.getRow(15).height = 26;
  ws.getRow(16).height = 26;

  for (let r = 14; r <= 16; r++) {
    for (let c = 1; c <= lastCol; c++) {
      const cell = ws.getRow(r).getCell(c);
      cell.font = { name: 'Times New Roman', bold: true, size: 8.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      cell.border = thinBorders();
    }
  }

  // Data rows starting at Row 17 (min 25 numbered rows matching template 17..41)
  const totalSlots = Math.max(25, input.rows.length);
  let cur = 17;
  for (let idx = 0; idx < totalSlots; idx++) {
    const r = input.rows[idx];
    ws.mergeCells(`B${cur}:C${cur}`);
    const row = ws.getRow(cur);
    row.height = 19;
    row.getCell(1).value = idx + 1;

    if (r) {
      row.getCell(2).value = r.fullName;
      row.getCell(4).value = r.ro1 ?? '';
      row.getCell(5).value = r.ro2 ?? '';
      row.getCell(6).value = r.ro3 ?? '';
      row.getCell(7).value = r.ro4 ?? '';
      row.getCell(8).value = r.ro5 ?? '';
      let colPtr = 9;
      if (hasCw) {
        row.getCell(colPtr++).value = r.courseworkScore ?? '';
      }
      row.getCell(colPtr++).value = r.roAvg !== null ? r.roAvg.toFixed(1) : '';
      row.getCell(colPtr++).value = r.creditScore ?? '';
      row.getCell(colPtr++).value = r.finalScore !== null ? r.finalScore.toFixed(1) : '';
      row.getCell(colPtr++).value = r.letter ?? '';
      row.getCell(colPtr++).value = r.gpa !== null ? r.gpa.toFixed(2) : '';
      row.getCell(colPtr++).value = r.traditional ?? '';
    }

    for (let c = 1; c <= lastCol; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorders();
      cell.font = { name: 'Times New Roman', size: 9.5 };
      cell.alignment = { horizontal: c === 2 ? 'left' : 'center', vertical: 'middle' };
    }
    cur++;
  }

  // Footer matching rows 43..50
  const counts = countLetterGroups(input.rows.map((r) => r.letter));
  cur++;
  ws.getCell(`B${cur}`).value = `Пән мұғалімі/ Преподаватель: _________________ ${input.teacherName}`;
  ws.getCell(`K${cur}`).value = 'Бағалардың саны:/';
  ws.getCell(`K${cur}`).font = { name: 'Times New Roman', bold: true, size: 9.5 };

  ws.mergeCells(`E${cur + 1}:G${cur + 1}`);
  ws.getCell(`E${cur + 1}`).value = '(подпись)';
  ws.getCell(`E${cur + 1}`).alignment = { horizontal: 'center' };
  ws.getCell(`K${cur + 1}`).value = 'Количество оценок:';
  ws.getCell(`K${cur + 1}`).font = { name: 'Times New Roman', bold: true, size: 9.5 };

  ws.getCell(`B${cur + 2}`).value = 'Оқу бөлімінің басшысы/';
  ws.getCell(`K${cur + 2}`).value = `А, А- ____________ ${counts.a};`;

  ws.getCell(`B${cur + 3}`).value = 'Зав. учебного отдела: ____________________';
  ws.getCell(`K${cur + 3}`).value = `В+, В, В-, С+ ______ ${counts.bPlusToCPlus};`;

  ws.getCell(`C${cur + 4}`).value = '(подпись)';
  ws.getCell(`K${cur + 4}`).value = `С, С-, D+, D _______ ${counts.cToD};`;

  ws.getCell(`K${cur + 5}`).value = `F ________________ ${counts.f}.`;

  const dateStr = input.examDate
    ? `"${String(new Date(input.examDate).getDate()).padStart(2, '0')}" "${new Date(
        input.examDate
      ).toLocaleDateString('ru-RU', { month: 'long' })}" ${new Date(
        input.examDate
      ).getFullYear()} ж./г.`
    : '"____"   "________________" 202___ж./г.';
  ws.getCell(`B${cur + 6}`).value = 'Бағалау уақыты/';
  ws.getCell(`B${cur + 7}`).value = `Время проведения зачета:  ${dateStr}`;

  for (let rr = cur; rr <= cur + 7; rr++) {
    if (ws.getCell(`B${rr}`).value) ws.getCell(`B${rr}`).font = { name: 'Times New Roman', size: 9.5 };
    if (rr >= cur + 2 && rr <= cur + 5) ws.getCell(`K${rr}`).font = { name: 'Times New Roman', size: 9.5 };
  }

  // Optional linked RUP Learning Outcomes legend below signatures
  if (input.linkedOutcomes && input.linkedOutcomes.length > 0) {
    let roRow = cur + 9;
    ws.mergeCells(`A${roRow}:N${roRow}`);
    ws.getCell(`A${roRow}`).value = input.linkedModuleLabel
      ? `Оқу нәтижелерінің тізбесі / Расшифровка результатов обучения (РУП: ${input.linkedModuleLabel}):`
      : 'Оқу нәтижелерінің тізбесі / Расшифровка результатов обучения (РУП):';
    ws.getCell(`A${roRow}`).font = { name: 'Times New Roman', bold: true, size: 9 };
    roRow++;

    for (const lo of input.linkedOutcomes.slice(0, 5)) {
      ws.mergeCells(`A${roRow}:N${roRow}`);
      ws.getCell(`A${roRow}`).value = `${lo.codeKk} / ${lo.code}: ${lo.titleRu}`;
      ws.getCell(`A${roRow}`).font = { name: 'Times New Roman', size: 8.5 };
      ws.getCell(`A${roRow}`).alignment = { wrapText: true, vertical: 'top' };
      ws.getRow(roRow).height = 18;
      roRow++;
    }
  }

  ws.columns = hasCw
    ? [
        { width: 5.5 },
        { width: 17 },
        { width: 15 },
        { width: 8 },
        { width: 8 },
        { width: 8 },
        { width: 8 },
        { width: 8 },
        { width: 10 },
        { width: 10 },
        { width: 12 },
        { width: 8.5 },
        { width: 8.5 },
        { width: 8.5 },
        { width: 15 },
      ]
    : [
        { width: 6 },
        { width: 18 },
        { width: 16 },
        { width: 9 },
        { width: 9 },
        { width: 9 },
        { width: 9 },
        { width: 9 },
        { width: 11 },
        { width: 13 },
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
  isExam?: boolean;
  submissionStatus?: 'APPROVED' | 'SUBMITTED' | 'DRAFT' | 'NOT_CREATED';
  academicYear?: string;
  semester?: number;
}

export interface GroupSummaryStudentRow {
  index: number;
  studentId: string;
  fullName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  fundingSource: string;
  tuitionDebt: number;
  scoresByStream: Record<
    string,
    { score: number | null; letter: string | null; trad5: number | null }
  >;
  evaluation: ScholarshipEvaluation;
}

export interface GroupSummaryExportInput {
  academicYear: string;
  groupName: string;
  course: number;
  semester: number;
  periodLabel?: string;
  isPreliminary?: boolean;
  reconciliationSummary?: string;
  missingSubjectsText?: string;
  subjects: GroupSummarySubjectCol[];
  students: GroupSummaryStudentRow[];
}

/**
 * Generates bilingual KK/RU Group Summary Sheet matching EXACTLY ETEC "Образец сводной ведомости.xlsx":
 * - Paired 2 columns per subject (15 subject slots minimum -> C..AF / exact merges C6:D6, C7:D7, C9:D9)
 * - Right individual stats block: "5", "4", "3" (#FFFBE3D6) + % Үлгерімі, % Білім сапасы, Орта баллы (#FFDCEAF7) + Scholarship/Payment column
 * - Minimum 25 numbered student rows with ETEC scholarship & debt > 100,000 KZT color coding
 * - Bottom per-subject summary rows ("5","4","3" in #FFFBE3D6; %, %, avg in #FFDCEAF7) + signatures.
 */
export async function generateGroupSummaryXlsx(
  input: GroupSummaryExportInput
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  wb.title = buildDocumentTitle(
    buildPortalFileName({
      kind: 'SUMMARY_STATEMENT',
      ext: 'xlsx',
      groupName: input.groupName,
      period: formatSemesterPeriod(input.semester, input.academicYear) || input.periodLabel,
      statusTag: input.isPreliminary ? 'предварительная' : undefined,
    })
  );
  const ws = wb.addWorksheet('Сводная ведомость');

  const subjSlots = Math.max(1, input.subjects.length);
  const firstSubjCol = 3; // C
  const lastSubjCol = firstSubjCol + subjSlots * 2 - 1; // 2 cols per subject (e.g. 15 -> 3..32)
  const startStatsCol = lastSubjCol + 1; // "5", "4", "3", %Үлгер, %Сапа, Орта балл
  const scholarshipCol = startStatsCol + 6; // Extra status column
  const lastCol = scholarshipCol;

  // Row 1: Title
  ws.mergeCells(1, 1, 1, lastCol);
  ws.getCell(1, 1).value = input.isPreliminary
    ? 'СВОДНАЯ ВЕДОМОСТЬ (ПРЕДВАРИТЕЛЬНАЯ)'
    : 'СВОДНАЯ ВЕДОМОСТЬ';
  ws.getCell(1, 1).font = {
    name: 'Times New Roman',
    bold: true,
    size: 14,
    color: input.isPreliminary ? { argb: 'FF9A3412' } : { argb: 'FF000000' },
  };
  ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 24;

  // Rows 2..4: Meta
  ws.mergeCells(2, 1, 2, 7);
  ws.getCell(2, 1).value = `Оқу жылы/ Учебный год: ${input.academicYear}`;
  ws.getCell(2, 1).font = { name: 'Times New Roman', bold: true, size: 10 };
  if (input.reconciliationSummary) {
    ws.mergeCells(2, 8, 2, lastCol);
    ws.getCell(2, 8).value = input.reconciliationSummary;
    ws.getCell(2, 8).font = {
      name: 'Times New Roman',
      bold: true,
      italic: true,
      size: 9.5,
      color: { argb: 'FF9A3412' },
    };
    ws.getCell(2, 8).alignment = { horizontal: 'right', vertical: 'middle' };
  }

  ws.mergeCells(3, 1, 3, 5);
  ws.getCell(3, 1).value = `Топ/ Группа: ${input.groupName}`;
  ws.getCell(3, 1).font = { name: 'Times New Roman', bold: true, size: 10 };

  ws.mergeCells(4, 1, 4, 9);
  ws.getCell(4, 1).value = `Курс: ${input.course}      семестр / период: ${
    input.periodLabel || `${input.semester} семестр`
  }`;
  ws.getCell(4, 1).font = { name: 'Times New Roman', bold: true, size: 10 };

  // Rows 5..7: Multi-row header
  ws.mergeCells(5, 1, 7, 1);
  ws.getCell(5, 1).value = '№';
  ws.mergeCells(5, 2, 7, 2);
  ws.getCell(5, 2).value = 'Білім алушының Т.А.Ә.';

  ws.mergeCells(5, firstSubjCol, 5, lastSubjCol);
  ws.getCell(5, firstSubjCol).value = 'Пән атаулары/ Название предмета';

  ws.mergeCells(5, startStatsCol, 6, startStatsCol + 5);
  ws.getCell(5, startStatsCol).value =
    'Білім алушының жеке үлгерімі/\nИндивидуальная оценка обучающегося';

  ws.mergeCells(5, scholarshipCol, 7, scholarshipCol);
  ws.getCell(5, scholarshipCol).value = 'Стипендия /\nСтатус оплаты';

  for (let i = 0; i < subjSlots; i++) {
    const c1 = firstSubjCol + i * 2;
    const c2 = c1 + 1;
    const subj = input.subjects[i];
    ws.mergeCells(6, c1, 6, c2);
    ws.getCell(6, c1).value = i + 1;

    ws.mergeCells(7, c1, 7, c2);
    ws.getCell(7, c1).value = subj ? subj.subjectName : '';

    ws.mergeCells(8, c1, 8, c2);
    ws.getCell(8, c1).value = subj ? subj.hoursTotal : '';

    ws.mergeCells(9, c1, 9, c2);
    const isExamSubj = Boolean(subj?.isExam) || subj?.controlFormLabel === 'Э';
    ws.getCell(9, c1).value = subj ? (isExamSubj ? 'Э' : '') : '';
  }

  ws.getCell(7, startStatsCol).value = '"5"';
  ws.getCell(7, startStatsCol + 1).value = '"4"';
  ws.getCell(7, startStatsCol + 2).value = '"3"';
  ws.getCell(7, startStatsCol + 3).value = '% Үлгерімі';
  ws.getCell(7, startStatsCol + 4).value = '% Білім сапасы';
  ws.getCell(7, startStatsCol + 5).value = 'Орта баллы';

  ws.getCell(8, 2).value = 'Кол-во часов:';
  ws.getCell(9, 2).value = 'Форма контроля:';

  ws.getRow(5).height = 24;
  ws.getRow(6).height = 18;
  ws.getRow(7).height = 54;
  ws.getRow(8).height = 18;
  ws.getRow(9).height = 20;

  for (let r = 5; r <= 9; r++) {
    for (let c = 1; c <= lastCol; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { name: 'Times New Roman', bold: true, size: r === 7 && c >= firstSubjCol && c <= lastSubjCol ? 8 : 8.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = thinBorders();

      if (r === 7 && c >= startStatsCol && c <= startStatsCol + 2) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBE3D6' } };
      } else if (r === 7 && c >= startStatsCol + 3 && c <= startStatsCol + 5) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEAF7' } };
      } else if (r === 9 && c >= firstSubjCol && c <= lastSubjCol) {
        const subjIdx = Math.floor((c - firstSubjCol) / 2);
        const subj = input.subjects[subjIdx];
        const isExamSubj = Boolean(subj?.isExam) || subj?.controlFormLabel === 'Э';
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isExamSubj ? 'FFFDE047' : 'FFFFFFFF' },
        };
      } else {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      }
    }
  }
  ws.getCell(8, 2).alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getCell(9, 2).alignment = { horizontal: 'right', vertical: 'middle' };

  // Data rows starting at Row 10:
  // Two blocks: Budget (STATE_GRANT, A-Z, 1..N) -> optional Divider ("Платное отделение" / "Без стипендии") -> Paid (PAID, A-Z, 1..M)
  const budgetStudents = input.students
    .filter((s) => s.fundingType !== 'PAID')
    .sort((a, b) => compareKzRu(a.fullName, b.fullName));
  const paidStudents = input.students
    .filter((s) => s.fundingType === 'PAID')
    .sort((a, b) => compareKzRu(a.fullName, b.fullName));

  type ExportSlot =
    | { kind: 'STUDENT'; st: GroupSummaryStudentRow; num: number }
    | { kind: 'DIVIDER' }
    | { kind: 'EMPTY'; num: number };

  const exportSlots: ExportSlot[] = [];
  budgetStudents.forEach((st, i) => exportSlots.push({ kind: 'STUDENT', st, num: i + 1 }));
  if (paidStudents.length > 0) {
    exportSlots.push({ kind: 'DIVIDER' });
    paidStudents.forEach((st, i) => exportSlots.push({ kind: 'STUDENT', st, num: i + 1 }));
  }
  const minStudentSlots = Math.max(25, budgetStudents.length + paidStudents.length);
  let padNum = (paidStudents.length > 0 ? paidStudents.length : budgetStudents.length) + 1;
  while (
    exportSlots.filter((x) => x.kind !== 'DIVIDER').length < minStudentSlots
  ) {
    exportSlots.push({ kind: 'EMPTY', num: padNum++ });
  }

  let rowNum = 10;
  for (const slot of exportSlots) {
    const row = ws.getRow(rowNum);
    row.height = slot.kind === 'DIVIDER' ? 22 : 19;

    if (slot.kind === 'DIVIDER') {
      row.getCell(2).value = 'Платное отделение';
      row.getCell(scholarshipCol).value = 'Без стипендии';
      for (let c = 1; c <= lastCol; c++) {
        const cell = row.getCell(c);
        cell.border = {
          top: { style: 'medium', color: { argb: 'FF1B2A41' } },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
        cell.font = { name: 'Times New Roman', size: 9.5, bold: true, color: { argb: 'FF1B2A41' } };
        cell.alignment = { horizontal: c === 2 || c === scholarshipCol ? 'left' : 'center', vertical: 'middle' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD3DAE5' } };
      }
      rowNum++;
      continue;
    }

    row.getCell(1).value = slot.num;
    const st = slot.kind === 'STUDENT' ? slot.st : null;

    if (st) {
      row.getCell(2).value = st.fullName;
      for (let i = 0; i < subjSlots; i++) {
        const subj = input.subjects[i];
        const c1 = firstSubjCol + i * 2;
        const c2 = c1 + 1;
        if (subj) {
          const val = st.scoresByStream[subj.streamId];
          if (val && val.score !== null) {
            row.getCell(c1).value = Math.round(val.score);
            row.getCell(c2).value = val.trad5 !== null ? val.trad5 : '';
          } else if (subj.submissionStatus === 'DRAFT') {
            row.getCell(c1).value = 'Не сдана';
            row.getCell(c2).value = '';
          } else if (subj.submissionStatus === 'NOT_CREATED') {
            row.getCell(c1).value = 'Не созд.';
            row.getCell(c2).value = '';
          } else {
            row.getCell(c1).value = '';
            row.getCell(c2).value = '';
          }
        }
      }
      row.getCell(startStatsCol).value = st.evaluation.count5;
      row.getCell(startStatsCol + 1).value = st.evaluation.count4;
      row.getCell(startStatsCol + 2).value = st.evaluation.count3;
      row.getCell(startStatsCol + 3).value = `${st.evaluation.passPercent}%`;
      row.getCell(startStatsCol + 4).value = `${st.evaluation.qualityPercent}%`;
      row.getCell(startStatsCol + 5).value = st.evaluation.avgScore ?? '';
      row.getCell(scholarshipCol).value = st.evaluation.labelRu;
    }

    const bgArgb = st ? st.evaluation.excelBgArgb : 'FFFFFFFF';
    for (let c = 1; c <= lastCol; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorders();
      cell.font = {
        name: 'Times New Roman',
        size: 9,
        bold: Boolean(st && (c === 2 || c === scholarshipCol)),
      };
      cell.alignment = {
        horizontal: c === 2 || c === scholarshipCol ? 'left' : 'center',
        vertical: 'middle',
      };
      // Highlight grades <= 3 in orange (#FFC999 / text #6B2503)
      let cellBg = bgArgb;
      if (st && c >= firstSubjCol && c <= lastSubjCol) {
        const sIdx = Math.floor((c - firstSubjCol) / 2);
        const subj = input.subjects[sIdx];
        const val = subj ? st.scoresByStream[subj.streamId] : null;
        if (val && val.trad5 !== null && val.trad5 <= 3) {
          cellBg = 'FFFFC999';
          cell.font = { name: 'Times New Roman', size: 9, bold: true, color: { argb: 'FF6B2503' } };
        }
      }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cellBg } };
    }
    rowNum++;
  }

  // Footer section matching template R35..R41
  const summaryTitleRow = rowNum;
  ws.mergeCells(summaryTitleRow, 1, summaryTitleRow, lastSubjCol);
  ws.getCell(summaryTitleRow, 1).value =
    'Әр пән бойынша топтың оқу үлгерімі/Успеваемость группы по каждому предмету';
  ws.getCell(summaryTitleRow, 1).font = { name: 'Times New Roman', bold: true, size: 9.5 };
  ws.getCell(summaryTitleRow, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell(summaryTitleRow, 1).border = thinBorders();

  ws.mergeCells(summaryTitleRow, startStatsCol, summaryTitleRow + 3, lastCol);
  ws.getCell(summaryTitleRow, startStatsCol).value = 'Жалпы топ бойынша / Итого по группе';
  ws.getCell(summaryTitleRow, startStatsCol).font = { name: 'Times New Roman', bold: true, size: 9 };
  ws.getCell(summaryTitleRow, startStatsCol).alignment = { horizontal: 'center', vertical: 'middle' };
  for (let rr = summaryTitleRow; rr <= summaryTitleRow + 3; rr++) {
    for (let cc = startStatsCol; cc <= lastCol; cc++) {
      ws.getCell(rr, cc).border = thinBorders();
    }
  }

  rowNum++;

  // Compute group-wide averages for right block
  const allScores = input.students.flatMap((st) =>
    input.subjects
      .map((s) => st.scoresByStream[s.streamId]?.score ?? null)
      .filter((v): v is number => v !== null)
  );
  const g5 = allScores.filter((s) => s >= 90).length;
  const g4 = allScores.filter((s) => s >= 70 && s < 90).length;
  const g3 = allScores.filter((s) => s >= 50 && s < 70).length;
  const gTot = allScores.length;
  const groupPassPct = gTot > 0 ? Math.round(((g5 + g4 + g3) / gTot) * 1000) / 10 : 0;
  const groupQualPct = gTot > 0 ? Math.round(((g5 + g4) / gTot) * 1000) / 10 : 0;
  const groupAvg =
    gTot > 0 ? Math.round((allScores.reduce((a, b) => a + b, 0) / gTot) * 10) / 10 : null;

  const footerLabels = ['"5"', '"4"', '"3"', '% Үлгерімі', '% Білім сапасы', 'Орта баллы'];
  footerLabels.forEach((lbl, fIdx) => {
    const r = rowNum + fIdx;
    const isPeach = fIdx < 3;
    const fillArgb = isPeach ? 'FFFBE3D6' : 'FFDCEAF7';

    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).value = lbl;
    ws.getCell(r, 1).font = { name: 'Times New Roman', bold: true, size: 9 };
    ws.getCell(r, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell(r, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    ws.getCell(r, 1).border = thinBorders();
    ws.getCell(r, 2).border = thinBorders();

    for (let i = 0; i < subjSlots; i++) {
      const c1 = firstSubjCol + i * 2;
      const c2 = c1 + 1;
      ws.mergeCells(r, c1, r, c2);
      const subj = input.subjects[i];
      const cell = ws.getCell(r, c1);

      if (subj) {
        const scores = input.students
          .map((st) => st.scoresByStream[subj.streamId]?.score ?? null)
          .filter((v): v is number => v !== null);
        const c5 = scores.filter((s) => s >= 90).length;
        const c4 = scores.filter((s) => s >= 70 && s < 90).length;
        const c3 = scores.filter((s) => s >= 50 && s < 70).length;
        const tot = scores.length;

        if (fIdx === 0) cell.value = c5;
        else if (fIdx === 1) cell.value = c4;
        else if (fIdx === 2) cell.value = c3;
        else if (fIdx === 3) cell.value = tot > 0 ? `${Math.round(((c5 + c4 + c3) / tot) * 1000) / 10}%` : '';
        else if (fIdx === 4) cell.value = tot > 0 ? `${Math.round(((c5 + c4) / tot) * 1000) / 10}%` : '';
        else cell.value = tot > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / tot) * 10) / 10 : '';
      }

      cell.font = { name: 'Times New Roman', size: 9, bold: !isPeach };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
      cell.border = thinBorders();
      ws.getCell(r, c2).border = thinBorders();
    }

    if (fIdx >= 3) {
      ws.mergeCells(r, startStatsCol, r, lastCol);
      const rc = ws.getCell(r, startStatsCol);
      if (fIdx === 3) rc.value = `${groupPassPct}%`;
      else if (fIdx === 4) rc.value = `${groupQualPct}%`;
      else rc.value = groupAvg ?? '';
      rc.font = { name: 'Times New Roman', bold: true, size: 9.5 };
      rc.alignment = { horizontal: 'center', vertical: 'middle' };
      rc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEAF7' } };
      for (let cc = startStatsCol; cc <= lastCol; cc++) {
        ws.getCell(r, cc).border = thinBorders();
      }
    }
  });

  let sigRow = rowNum + footerLabels.length + 1;
  if (input.isPreliminary && input.missingSubjectsText) {
    ws.mergeCells(sigRow, 1, sigRow, lastCol);
    ws.getCell(sigRow, 1).value = input.missingSubjectsText;
    ws.getCell(sigRow, 1).font = {
      name: 'Times New Roman',
      italic: true,
      bold: true,
      size: 9,
      color: { argb: 'FF9A3412' },
    };
    ws.getCell(sigRow, 1).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    ws.getRow(sigRow).height = 24;
    sigRow += 2;
  }
  ws.getCell(sigRow, 2).value = 'Зав. отделением:';
  ws.getCell(sigRow, 2).font = { name: 'Times New Roman', bold: true, size: 10 };
  ws.mergeCells(sigRow, 3, sigRow, 8);
  ws.getCell(sigRow, 3).value = '___________________________';

  ws.getCell(sigRow + 1, 2).value = 'Офис-регистратор:';
  ws.getCell(sigRow + 1, 2).font = { name: 'Times New Roman', bold: true, size: 10 };
  ws.mergeCells(sigRow + 1, 3, sigRow + 1, 8);
  ws.getCell(sigRow + 1, 3).value = '___________________________';

  // Column widths
  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 30;
  for (let i = 0; i < subjSlots * 2; i++) {
    ws.getColumn(firstSubjCol + i).width = 5.5;
  }
  ws.getColumn(startStatsCol).width = 6;
  ws.getColumn(startStatsCol + 1).width = 6;
  ws.getColumn(startStatsCol + 2).width = 6;
  ws.getColumn(startStatsCol + 3).width = 10;
  ws.getColumn(startStatsCol + 4).width = 11;
  ws.getColumn(startStatsCol + 5).width = 10;
  ws.getColumn(scholarshipCol).width = 26;

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}
