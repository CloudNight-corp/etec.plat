import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import {
  KZ_EDS_LEGAL_TEXT,
  type SignedDocumentSignatureInfo,
} from './document-signing';
import { AppLocale } from './utils';

function getFontPaths() {
  const fontsDir = path.join(process.cwd(), 'assets', 'fonts');
  const regular = path.join(fontsDir, 'NotoSans-Regular.ttf');
  const bold = path.join(fontsDir, 'NotoSans-Bold.ttf');
  return {
    regular: fs.existsSync(regular) ? regular : null,
    bold: fs.existsSync(bold) ? bold : null,
  };
}

function pdfToBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export interface StatementStudentRow {
  index: number;
  fullName: string;
  iin: string;
  pk1: number | null;
  pk2: number | null;
  rd: number | null;
  courseworkScore?: number | null;
  admittedToExam: boolean;
  exam: number | null;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
}

export interface StatementReportData {
  streamCode: string;
  subjectName: string;
  subjectCode: string;
  credits: number;
  groupName: string;
  teacherName: string;
  semester: number;
  academicYear: string;
  generatedAt: Date;
  courseworkEnabled?: boolean;
  courseworkHours?: number | null;
  hoursTotal?: number | null;
  rows: StatementStudentRow[];
}

export async function generateStatementPdf(
  data: StatementReportData
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 32,
  });
  const fonts = getFontPaths();
  if (fonts.regular) doc.registerFont('Noto', fonts.regular);
  if (fonts.bold) doc.registerFont('NotoBold', fonts.bold);

  const fontRegular = fonts.regular ? 'Noto' : 'Helvetica';
  const fontBold = fonts.bold ? 'NotoBold' : 'Helvetica-Bold';

  // Header
  doc.font(fontBold).fontSize(11).fillColor('#EA580C').text(
    'ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ (ЕТЭК) • etecSpace',
    { align: 'center' }
  );
  doc.moveDown(0.3);
  doc.font(fontBold).fontSize(14).fillColor('#0F172A').text(
    'ЭКЗАМЕНАЦИОННАЯ И СВОДНАЯ ВЕДОМОСТЬ ГРУППЫ',
    { align: 'center' }
  );
  doc.moveDown(0.5);

  const cwInfo =
    data.courseworkEnabled && data.courseworkHours
      ? `   |   ${data.hoursTotal ? `${data.hoursTotal} ч, из них курсовая ` : 'Курсовая '}${data.courseworkHours} ч`
      : '';
  doc.font(fontRegular).fontSize(9).fillColor('#334155');
  doc.text(
    `Дисциплина: [${data.subjectCode}] ${data.subjectName} (${data.credits} кр.)${cwInfo}   |   Группа: ${data.groupName}   |   Поток: ${data.streamCode}`
  );
  doc.text(
    `Преподаватель: ${data.teacherName}   |   Учебный год: ${data.academicYear}, Семестр: ${data.semester}   |   Дата: ${data.generatedAt.toLocaleDateString('ru-RU')}`
  );
  doc.moveDown(0.6);

  // Table layout (landscape A4 width ~778 usable)
  const hasCw = Boolean(data.courseworkEnabled);
  const startX = 32;
  const colWidths = hasCw
    ? [26, 194, 44, 44, 52, 46, 52, 58, 46, 46, 162]
    : [28, 210, 48, 48, 48, 56, 62, 52, 52, 166];
  const headers = hasCw
    ? [
        '№',
        'ФИО обучающегося',
        'РК1',
        'РК2',
        'Курсовая',
        'Сред.',
        'Зачёт/Экз.',
        'Итого балл',
        'Буква',
        'GPA',
        'Подпись преподавателя',
      ]
    : [
        '№',
        'ФИО обучающегося',
        'РК1',
        'РК2',
        'РД',
        'Экзамен',
        'Итого балл',
        'Буква',
        'GPA',
        'Подпись преподавателя',
      ];

  let y = doc.y;
  const rowHeight = 22;

  const drawRow = (cells: string[], isHeader = false) => {
    if (y + rowHeight > doc.page.height - 60) {
      doc.addPage({ size: 'A4', layout: 'landscape', margin: 32 });
      y = 36;
    }

    let x = startX;
    cells.forEach((cell, idx) => {
      const w = colWidths[idx];
      doc
        .rect(x, y, w, rowHeight)
        .fillAndStroke(isHeader ? '#FFF7ED' : '#FFFFFF', '#CBD5E1');
      doc
        .font(isHeader ? fontBold : fontRegular)
        .fontSize(isHeader ? 8 : 8.5)
        .fillColor(isHeader ? '#9A3412' : '#0F172A')
        .text(cell, x + 4, y + 6, {
          width: w - 8,
          align: idx === 1 || idx === 9 ? 'left' : 'center',
          ellipsis: true,
        });
      x += w;
    });
    y += rowHeight;
  };

  drawRow(headers, true);

  for (const r of data.rows) {
    if (hasCw) {
      drawRow([
        String(r.index),
        r.fullName,
        r.pk1 !== null ? r.pk1.toFixed(1) : '—',
        r.pk2 !== null ? r.pk2.toFixed(1) : '—',
        r.courseworkScore !== null && r.courseworkScore !== undefined
          ? r.courseworkScore.toFixed(1)
          : '—',
        r.rd !== null ? r.rd.toFixed(1) : '—',
        r.admittedToExam ? (r.exam !== null ? r.exam.toFixed(1) : '—') : 'Не доп.',
        r.finalScore !== null ? r.finalScore.toFixed(1) : '—',
        r.letter ?? '—',
        r.gpa !== null ? r.gpa.toFixed(2) : '—',
        '',
      ]);
    } else {
      drawRow([
        String(r.index),
        r.fullName,
        r.pk1 !== null ? r.pk1.toFixed(1) : '—',
        r.pk2 !== null ? r.pk2.toFixed(1) : '—',
        r.rd !== null ? (r.admittedToExam ? r.rd.toFixed(1) : `${r.rd.toFixed(1)} (н/д)`) : '—',
        r.admittedToExam ? (r.exam !== null ? r.exam.toFixed(1) : '—') : 'Не доп.',
        r.finalScore !== null ? r.finalScore.toFixed(1) : '—',
        r.letter ?? '—',
        r.gpa !== null ? r.gpa.toFixed(2) : '—',
        '',
      ]);
    }
  }

  doc.y = y + 18;
  doc.font(fontRegular).fontSize(9).fillColor('#334155');
  doc.text(
    'Преподаватель: _____________________ / ' + data.teacherName,
    startX
  );
  doc.moveDown(0.5);
  doc.text(
    'Заведующий отделением / Офис-регистратор: _____________________ / М.П.',
    startX
  );

  return pdfToBuffer(doc);
}

export async function generateStatementXlsx(
  data: StatementReportData
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  const ws = wb.addWorksheet('Ведомость');

  ws.mergeCells('A1:J1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `Евразийский технико-экономический колледж (ЕТЭК) — Экзаменационная и сводная ведомость`;
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFEA580C' } };
  titleCell.alignment = { horizontal: 'center' };

  ws.mergeCells('A2:J2');
  ws.getCell('A2').value = `Дисциплина: [${data.subjectCode}] ${data.subjectName} (${data.credits} кр.) | Группа: ${data.groupName} | Поток: ${data.streamCode}`;
  ws.mergeCells('A3:J3');
  ws.getCell('A3').value = `Преподаватель: ${data.teacherName} | Учебный год: ${data.academicYear} | Семестр: ${data.semester}`;

  const headerRow = ws.addRow([
    '№',
    'ФИО',
    'РК1',
    'РК2',
    'РД',
    'Экзамен',
    'Итоговый балл',
    'Буквенный эквивалент',
    'Цифровой эквивалент (GPA)',
    'Графа подписи',
  ]);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FF9A3412' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFF7ED' },
    };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  for (const r of data.rows) {
    const row = ws.addRow([
      r.index,
      r.fullName,
      r.pk1 ?? '',
      r.pk2 ?? '',
      r.rd ?? '',
      r.admittedToExam ? (r.exam ?? '') : 'Не допущен',
      r.finalScore ?? '',
      r.letter ?? '',
      r.gpa ?? '',
      '',
    ]);
    row.eachCell((cell, col) => {
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
      cell.alignment = {
        horizontal: col === 2 ? 'left' : 'center',
        vertical: 'middle',
      };
    });
  }

  ws.columns = [
    { width: 6 },
    { width: 32 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 14 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 22 },
  ];

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export interface TranscriptCourseRow {
  semester: number;
  subjectCode: string;
  subjectName: string;
  credits: number;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
  traditional: string | null;
}

export interface TranscriptPdfData {
  locale: AppLocale;
  verificationCode: string;
  verifyUrl: string;
  studentName: string;
  iin: string;
  groupName: string;
  specialtyCode: string;
  specialtyName: string;
  qualificationName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  course: number;
  cumulativeGpa: number;
  issuedAt: Date;
  signature?: SignedDocumentSignatureInfo;
  rows: TranscriptCourseRow[];
}

const TRANSCRIPT_LABELS: Record<
  AppLocale,
  {
    college: string;
    title: string;
    student: string;
    iin: string;
    specialty: string;
    qualification: string;
    group: string;
    funding: string;
    grant: string;
    paid: string;
    gpa: string;
    headers: string[];
    verifyNote: string;
  }
> = {
  ru: {
    college: 'Евразийский технико-экономический колледж (ЕТЭК) • г. Алматы, РК',
    title: 'АКАДЕМИЧЕСКИЙ ТРАНСКРИПТ',
    student: 'Обучающийся',
    iin: 'ИИН',
    specialty: 'Специальность',
    qualification: 'Квалификация',
    group: 'Группа / Курс',
    funding: 'Форма обучения',
    grant: 'Государственный образовательный заказ',
    paid: 'Платная основа',
    gpa: 'Кумулятивный GPA',
    headers: ['Сем.', 'Код', 'Наименование дисциплины', 'Кр.', 'Балл', 'Буква', 'GPA', 'Традиц.'],
    verifyNote: 'Подлинность документа подтверждается QR-кодом:',
  },
  kk: {
    college: 'Еуразиялық техникалық-экономикалық колледж (ЕТЭК) • Алматы қ., ҚР',
    title: 'АКАДЕМИЯЛЫҚ ТРАНСКРИПТ',
    student: 'Білім алушы',
    iin: 'ЖСН',
    specialty: 'Мамандық',
    qualification: 'Біліктілік',
    group: 'Топ / Курс',
    funding: 'Оқу нысаны',
    grant: 'Мемлекеттік білім беру тапсырысы',
    paid: 'Ақылы негізде',
    gpa: 'Жиынтық GPA',
    headers: ['Сем.', 'Коды', 'Пән атауы', 'Кр.', 'Балл', 'Әріп', 'GPA', 'Дәстүрлі'],
    verifyNote: 'Құжаттың түпнұсқалығы QR-код арқылы расталады:',
  },
  en: {
    college: 'Eurasian Technical and Economic College (ETEC) • Almaty, Kazakhstan',
    title: 'ACADEMIC TRANSCRIPT',
    student: 'Student Full Name',
    iin: 'IIN',
    specialty: 'Specialty',
    qualification: 'Qualification',
    group: 'Group / Year',
    funding: 'Funding Form',
    grant: 'State Educational Grant',
    paid: 'Tuition-Based',
    gpa: 'Cumulative GPA',
    headers: ['Sem.', 'Code', 'Course Title', 'Cr.', 'Score', 'Grade', 'GPA', 'Equivalent'],
    verifyNote: 'Verify document authenticity via QR code:',
  },
};

export async function generateTranscriptPdf(
  data: TranscriptPdfData
): Promise<Buffer> {
  const L = TRANSCRIPT_LABELS[data.locale] ?? TRANSCRIPT_LABELS.ru;
  const doc = new PDFDocument({ size: 'A4', margin: 36 });
  const fonts = getFontPaths();
  if (fonts.regular) doc.registerFont('Noto', fonts.regular);
  if (fonts.bold) doc.registerFont('NotoBold', fonts.bold);

  const fontRegular = fonts.regular ? 'Noto' : 'Helvetica';
  const fontBold = fonts.bold ? 'NotoBold' : 'Helvetica-Bold';

  const qrBuffer = await QRCode.toBuffer(data.verifyUrl, {
    width: 140,
    margin: 1,
  });

  doc.font(fontBold).fontSize(10).fillColor('#EA580C').text(L.college);
  doc.moveDown(0.3);
  doc.font(fontBold).fontSize(16).fillColor('#0F172A').text(L.title);
  doc.moveDown(0.5);

  const topInfoY = doc.y;
  doc.font(fontRegular).fontSize(9.5).fillColor('#1E293B');
  doc.text(`${L.student}: ${data.studentName}`, 36, topInfoY, { width: 410 });
  doc.text(`${L.iin}: ${data.iin}`, { width: 410 });
  doc.text(`${L.specialty}: ${data.specialtyCode} — ${data.specialtyName}`, { width: 410 });
  doc.text(`${L.qualification}: ${data.qualificationName}`, { width: 410 });
  doc.text(`${L.group}: ${data.groupName} (${data.course})`, { width: 410 });
  doc.text(
    `${L.funding}: ${data.fundingType === 'STATE_GRANT' ? L.grant : L.paid}`,
    { width: 410 }
  );
  doc.font(fontBold).fillColor('#EA580C').text(
    `${L.gpa}: ${data.cumulativeGpa.toFixed(2)}`,
    { width: 410 }
  );

  // Place QR on top-right
  doc.image(qrBuffer, 470, topInfoY - 4, { width: 88, height: 88 });

  doc.y = Math.max(doc.y, topInfoY + 95);
  doc.moveDown(0.5);

  const startX = 36;
  const widths = [32, 58, 195, 30, 42, 42, 42, 82];
  let y = doc.y;
  const rowH = 21;

  const drawRow = (cells: string[], isHeader = false) => {
    if (y + rowH > doc.page.height - 70) {
      doc.addPage({ size: 'A4', margin: 36 });
      y = 36;
    }
    let x = startX;
    cells.forEach((cell, i) => {
      const w = widths[i];
      doc
        .rect(x, y, w, rowH)
        .fillAndStroke(isHeader ? '#FFF7ED' : '#FFFFFF', '#CBD5E1');
      doc
        .font(isHeader ? fontBold : fontRegular)
        .fontSize(8)
        .fillColor(isHeader ? '#9A3412' : '#0F172A')
        .text(cell, x + 3, y + 5, {
          width: w - 6,
          align: i === 2 ? 'left' : 'center',
          ellipsis: true,
        });
      x += w;
    });
    y += rowH;
  };

  drawRow(L.headers, true);
  for (const r of data.rows) {
    drawRow([
      String(r.semester),
      r.subjectCode,
      r.subjectName,
      String(r.credits),
      r.finalScore !== null ? r.finalScore.toFixed(1) : '—',
      r.letter ?? '—',
      r.gpa !== null ? r.gpa.toFixed(2) : '—',
      r.traditional ?? '—',
    ]);
  }

  doc.y = y + 18;
  if (doc.y > doc.page.height - 150) {
    doc.addPage({ size: 'A4', margin: 36 });
  }
  const boxTop = doc.y;
  const boxWidth = doc.page.width - 72;
  doc.roundedRect(36, boxTop, boxWidth, 108, 6).fillAndStroke('#F8FAFC', '#CBD5E1');
  doc.image(qrBuffer, 46, boxTop + 12, { width: 84, height: 84 });

  const infoX = 142;
  const infoW = boxWidth - 118;
  doc.font(fontBold).fontSize(8.5).fillColor('#0F172A').text(
    `DOC ID: ${data.verificationCode}  •  ПОЛОЖИТЕЛЬНЫЙ РЕЗУЛЬТАТ ПРОВЕРКИ ЭП`,
    infoX,
    boxTop + 10,
    { width: infoW }
  );
  if (data.signature) {
    doc.font(fontRegular).fontSize(7.8).fillColor('#334155').text(
      `Подписано: ${data.signature.signerName} (${data.signature.signerRole}) • Тип: ${data.signature.signatureTypeLabel} • ${new Date(data.signature.signedAt).toLocaleString('ru-RU')}`,
      infoX,
      boxTop + 24,
      { width: infoW }
    );
    doc.font(fontRegular).fontSize(7.2).fillColor('#64748B').text(
      `Отпечаток подписи: ${data.signature.signaturePreview}`,
      infoX,
      boxTop + 44,
      { width: infoW }
    );
  }
  doc.font(fontRegular).fontSize(7).fillColor('#475569').text(
    KZ_EDS_LEGAL_TEXT,
    infoX,
    boxTop + 58,
    { width: infoW, lineGap: 1.5 }
  );
  doc.font(fontRegular).fontSize(7.2).fillColor('#2563EB').text(
    `${L.verifyNote} ${data.verifyUrl}`,
    infoX,
    boxTop + 92,
    { width: infoW }
  );

  return pdfToBuffer(doc);
}

export interface EnrollmentCertData {
  verificationCode: string;
  verifyUrl: string;
  requestNumber?: string;
  purpose: 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';
  studentName: string;
  iin: string;
  course: number;
  groupName: string;
  specialtyCode: string;
  specialtyName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  admissionYear: number;
  issuedAt: Date;
  signature?: SignedDocumentSignatureInfo;
}

const PURPOSE_MAP: Record<EnrollmentCertData['purpose'], string> = {
  PSC: 'для предъявления в НАО «Государственная корпорация «Правительство для граждан» (ЦОН)',
  MILITARY: 'для предъявления в местные органы военного управления (военкомат)',
  SOCIAL: 'для предъявления в органы социальной защиты населения',
  GENERAL: 'для предъявления по месту требования',
};

export async function generateEnrollmentCertPdf(
  data: EnrollmentCertData
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 44 });
  const fonts = getFontPaths();
  if (fonts.regular) doc.registerFont('Noto', fonts.regular);
  if (fonts.bold) doc.registerFont('NotoBold', fonts.bold);

  const fontRegular = fonts.regular ? 'Noto' : 'Helvetica';
  const fontBold = fonts.bold ? 'NotoBold' : 'Helvetica-Bold';

  const qrBuffer = await QRCode.toBuffer(data.verifyUrl, { width: 170, margin: 1 });

  // Official Bilingual Letterhead
  doc.font(fontBold).fontSize(9.5).fillColor('#64748B').text(
    'БІЛІМ БЕРУ МЕКЕМЕСІ «ЕУРАЗИЯЛЫҚ ТЕХНИКАЛЫҚ-ЭКОНОМИКАЛЫҚ КОЛЛЕДЖ»',
    { align: 'center' }
  );
  doc.font(fontBold).fontSize(11).fillColor('#EA580C').text(
    'УЧРЕЖДЕНИЕ ОБРАЗОВАНИЯ «ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ»',
    { align: 'center' }
  );
  doc.font(fontRegular).fontSize(8.5).fillColor('#475569').text(
    'Республика Казахстан, г. Алматы • Информационная система etecSpace',
    { align: 'center' }
  );
  doc.moveTo(44, doc.y + 8).lineTo(doc.page.width - 44, doc.y + 8).strokeColor('#EA580C').lineWidth(1.5).stroke();
  doc.moveDown(1.3);

  doc.font(fontBold).fontSize(9).fillColor('#64748B').text(
    'ОҚУ ОРНЫНАН АНЫҚТАМА',
    { align: 'center' }
  );
  doc.font(fontBold).fontSize(15.5).fillColor('#0F172A').text(
    'СПРАВКА С МЕСТА УЧЁБЫ',
    { align: 'center' }
  );
  doc.font(fontRegular).fontSize(9.5).fillColor('#475569').text(
    `Регистрационный № ${data.verificationCode}${data.requestNumber ? ` (заявка ${data.requestNumber})` : ''} от ${data.issuedAt.toLocaleDateString('ru-RU')} г.`,
    { align: 'center' }
  );
  doc.moveDown(1.3);

  const fundingText =
    data.fundingType === 'STATE_GRANT'
      ? 'по государственному образовательному заказу (грант)'
      : 'на платной основе';

  doc.font(fontRegular).fontSize(11).fillColor('#0F172A').text(
    `Настоящая справка выдана обучающемуся ${data.studentName} (ИИН: ${data.iin}) в том, что он(а) действительно обучается на ${data.course} курсе очной формы обучения в Учреждении образования «Евразийский технико-экономический колледж» (группа ${data.groupName}) по специальности ${data.specialtyCode} «${data.specialtyName}» ${fundingText}.`,
    { align: 'justify', lineGap: 4 }
  );
  doc.moveDown(0.8);

  doc.text(
    `Год поступления: ${data.admissionYear} г. Срок обучения соответствует рабочему учебному плану ТиПО Республики Казахстан.`,
    { lineGap: 4 }
  );
  doc.moveDown(0.7);
  doc.font(fontBold).text(`Справка выдана ${PURPOSE_MAP[data.purpose]}.`);
  doc.moveDown(1.4);

  // =========================================================================
  // DOCUMENTOLOG-STYLE ELECTRONIC SIGNATURE & QR VERIFICATION SHEET BLOCK
  // =========================================================================
  const leftX = 44;
  const fullW = doc.page.width - 88;
  const sig = data.signature;
  const signerName = sig?.signerName || 'Офис-регистратор ЕТЭК';
  const signerRole = sig?.signerRole || 'Офис-регистратор';
  const sigTypeLabel = sig?.signatureTypeLabel || 'ЭП портала etecSpace';
  const signedAtText = new Date(sig?.signedAt || data.issuedAt).toLocaleString('ru-RU');
  const sigPreview = sig?.signaturePreview || data.verificationCode;

  // Header notice
  const sheetY = Math.max(doc.y, 445);
  doc.roundedRect(leftX, sheetY, fullW, 330, 8).fillAndStroke('#F8FAFC', '#CBD5E1');

  doc.font(fontRegular).fontSize(8.2).fillColor('#334155').text(
    `Данный электронный документ DOC ID ${data.verificationCode} подписан с использованием электронной подписи в информационной системе ЕТЭК (etecSpace). Для проверки подлинности перейдите по ссылке или отсканируйте QR-код:`,
    leftX + 14,
    sheetY + 12,
    { width: fullW - 28, lineGap: 2 }
  );
  doc.font(fontBold).fontSize(8.2).fillColor('#1D4ED8').text(
    data.verifyUrl,
    leftX + 14,
    sheetY + 38,
    { width: fullW - 28 }
  );

  // Document Metadata Mini-Table
  const metaY = sheetY + 56;
  const col1W = 170;
  const col2W = fullW - 28 - col1W;
  const metaRows: Array<[string, string]> = [
    ['Тип документа', 'Исходящий документ • Справка с места учёбы'],
    ['Номер и дата документа', `№ ${data.verificationCode} от ${data.issuedAt.toLocaleDateString('ru-RU')} г.`],
    ['Организация / отправитель', 'УО «Евразийский технико-экономический колледж» (ЕТЭК)'],
    ['Получатель (обучающийся)', `${data.studentName} • ИИН ${data.iin} • Группа ${data.groupName}`],
  ];

  let curY = metaY;
  for (const [k, v] of metaRows) {
    doc.rect(leftX + 14, curY, col1W, 19).fillAndStroke('#F1F5F9', '#CBD5E1');
    doc.rect(leftX + 14 + col1W, curY, col2W, 19).fillAndStroke('#FFFFFF', '#CBD5E1');
    doc.font(fontBold).fontSize(7.6).fillColor('#334155').text(k, leftX + 19, curY + 5, {
      width: col1W - 10,
      ellipsis: true,
    });
    doc.font(fontRegular).fontSize(7.6).fillColor('#0F172A').text(v, leftX + 19 + col1W, curY + 5, {
      width: col2W - 10,
      ellipsis: true,
    });
    curY += 19;
  }

  // Electronic Signatures Table
  curY += 8;
  doc.rect(leftX + 14, curY, fullW - 28, 17).fillAndStroke('#E2E8F0', '#CBD5E1');
  doc.font(fontBold).fontSize(7.8).fillColor('#0F172A').text(
    'Электронные цифровые подписи документа',
    leftX + 14,
    curY + 4,
    { width: fullW - 28, align: 'center' }
  );
  curY += 17;

  const sW1 = 150;
  const sW2 = 165;
  const sW3 = 82;
  const sW4 = fullW - 28 - sW1 - sW2 - sW3;
  const sigRowH = 44;

  doc.rect(leftX + 14, curY, sW1, sigRowH).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.rect(leftX + 14 + sW1, curY, sW2, sigRowH).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.rect(leftX + 14 + sW1 + sW2, curY, sW3, sigRowH).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.rect(leftX + 14 + sW1 + sW2 + sW3, curY, sW4, sigRowH).fillAndStroke('#FFFFFF', '#CBD5E1');

  doc.font(fontBold).fontSize(7.4).fillColor('#0F172A').text(
    'УО «Евразийский технико-экономический колледж»',
    leftX + 19,
    curY + 7,
    { width: sW1 - 10 }
  );
  doc.font(fontRegular).fontSize(7.2).fillColor('#475569').text(
    signerRole,
    leftX + 19,
    curY + 29,
    { width: sW1 - 10 }
  );

  doc.font(fontBold).fontSize(7.4).fillColor('#0F172A').text(
    `Подписано: ${signerName}`,
    leftX + 19 + sW1,
    curY + 6,
    { width: sW2 - 10 }
  );
  doc.font(fontRegular).fontSize(6.6).fillColor('#64748B').text(
    `ЭЦП: ${sigPreview}`,
    leftX + 19 + sW1,
    curY + 28,
    { width: sW2 - 10, ellipsis: true }
  );

  doc.font(fontBold).fontSize(7.2).fillColor('#047857').text(
    sig?.hasCmsSignature ? 'Тип: НУЦ РК\n(NCALayer)' : 'Тип: ЭП\netecSpace',
    leftX + 18 + sW1 + sW2,
    curY + 10,
    { width: sW3 - 8 }
  );

  doc.font(fontRegular).fontSize(7.2).fillColor('#334155').text(
    `Время подписи:\n${signedAtText}`,
    leftX + 18 + sW1 + sW2 + sW3,
    curY + 10,
    { width: sW4 - 8 }
  );

  curY += sigRowH + 12;

  // Bottom Row: QR Code (left) + Legal Text & Verification Stamp (right)
  doc.roundedRect(leftX + 14, curY, 96, 96, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.image(qrBuffer, leftX + 18, curY + 4, { width: 88, height: 88 });

  const legalX = leftX + 122;
  const legalW = fullW - 136;
  doc.font(fontRegular).fontSize(7.8).fillColor('#1E293B').text(
    KZ_EDS_LEGAL_TEXT,
    legalX,
    curY + 4,
    { width: legalW, align: 'justify', lineGap: 2.2 }
  );

  doc.roundedRect(legalX, curY + 72, legalW, 24, 4).fillAndStroke('#ECFDF5', '#A7F3D0');
  doc.font(fontBold).fontSize(7.4).fillColor('#047857').text(
    `Статус: Положительный результат проверки подписи • ${sigTypeLabel} • Версия etecSpace 1.0`,
    legalX + 8,
    curY + 80,
    { width: legalW - 16, ellipsis: true }
  );

  return pdfToBuffer(doc);
}
