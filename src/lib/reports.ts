import ExcelJS from 'exceljs';
import { buildDocumentTitle, buildPortalFileName, formatSemesterPeriod, shortPersonName } from '@/lib/file-name';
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
  const stmtTitle = buildDocumentTitle(
    buildPortalFileName({
      kind: 'JOURNAL',
      ext: 'pdf',
      groupName: data.groupName,
      subjectName: data.subjectName,
      period: formatSemesterPeriod(data.semester, data.academicYear),
    })
  );
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 32,
    info: { Title: stmtTitle, Author: 'etecSpace (ЕТЭК)' },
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
  const trTitle = buildDocumentTitle(
    buildPortalFileName({
      kind: 'TRANSCRIPT',
      ext: 'pdf',
      personName: shortPersonName(data.studentName),
      groupName: data.groupName,
    })
  );
  const doc = new PDFDocument({
    size: 'A4',
    margin: 36,
    info: { Title: trTitle, Author: 'etecSpace (ЕТЭК)' },
  });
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

const PURPOSE_MAP_KK: Record<EnrollmentCertData['purpose'], string> = {
  PSC: '«Азаматтарға арналған үкімет» мемлекеттік корпорациясы» КЕАҚ (ХҚКО) ұсыну үшін',
  MILITARY: 'әскери комиссариатқа ұсыну үшін',
  SOCIAL: 'әлеуметтік қорғау органдарына ұсыну үшін',
  GENERAL: 'талап етілген орынға ұсыну үшін',
};

/**
 * Reusable Block Б-47 (part 1): OfficialLetterhead (PDF)
 * Draws the official 3-column ETEC letterhead from blank-spravki-etec.docx
 * (ЕУРАЗИЯ ТЕХНИКА-ЭКОНОМИКАЛЫҚ КОЛЛЕДЖІ | emblem | ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ, #0E2841).
 */
export function drawOfficialLetterhead(
  doc: PDFKit.PDFDocument,
  fontBold: string,
  fontRegular: string
) {
  const leftM = doc.page.margins.left;
  const rightM = doc.page.margins.right;
  const contentW = doc.page.width - leftM - rightM;
  const topY = doc.page.margins.top;

  const emblemPath = path.join(process.cwd(), 'public', 'assets', 'etec-official-emblem.png');
  const colW = (contentW - 76) / 2;

  doc
    .font(fontBold)
    .fontSize(9)
    .fillColor('#0E2841')
    .text('ЕУРАЗИЯ\nТЕХНИКА-\nЭКОНОМИКАЛЫҚ\nКОЛЛЕДЖІ', leftM, topY + 6, {
      width: colW,
      align: 'center',
      lineGap: 1.5,
    });

  if (fs.existsSync(emblemPath)) {
    try {
      doc.image(emblemPath, leftM + colW + 10, topY, {
        fit: [56, 56],
        align: 'center',
        valign: 'center',
      });
    } catch {
      // Fallback if emblem image fails to decode
    }
  }
  doc
    .font(fontRegular)
    .fontSize(5.5)
    .fillColor('#0E2841')
    .text('ЕВРАЗИЙСКИЙ\nТЕХНИКО-ЭКОНОМИЧЕСКИЙ\nКОЛЛЕДЖ', leftM + colW + 2, topY + 58, {
      width: 72,
      align: 'center',
    });

  doc
    .font(fontBold)
    .fontSize(9)
    .fillColor('#0E2841')
    .text('ЕВРАЗИЙСКИЙ\nТЕХНИКО-\nЭКОНОМИЧЕСКИЙ\nКОЛЛЕДЖ', leftM + colW + 76, topY + 6, {
      width: colW,
      align: 'center',
      lineGap: 1.5,
    });

  const lineY = topY + 86;
  doc
    .moveTo(leftM, lineY)
    .lineTo(doc.page.width - rightM, lineY)
    .strokeColor('#0E2841')
    .lineWidth(1.4)
    .stroke();

  doc.y = lineY + 14;
}

/**
 * Reusable Block Б-47 (part 2): DocumentSignature (PDF)
 * Clean registrar signature block with "М. П." and QR verification code (zero false ЭЦП claims).
 */
export function drawOfficialDocumentSignature(params: {
  doc: PDFKit.PDFDocument;
  fontRegular: string;
  fontBold: string;
  signerRole: string;
  signerName: string;
  qrBuffer: Buffer;
  locale?: 'ru' | 'kk' | 'en';
}) {
  const { doc, fontRegular, fontBold, signerRole, signerName, qrBuffer, locale = 'ru' } = params;
  const leftM = doc.page.margins.left;
  const rightM = doc.page.margins.right;
  const pageW = doc.page.width;
  const sigY = Math.max(doc.y + 24, doc.page.height - doc.page.margins.bottom - 140);

  doc
    .font(fontRegular)
    .fontSize(10.5)
    .fillColor('#0F172A')
    .text(signerRole, leftM, sigY);

  doc
    .moveTo(leftM, sigY + 42)
    .lineTo(leftM + 135, sigY + 42)
    .strokeColor('#0F172A')
    .lineWidth(0.8)
    .stroke();

  doc
    .font(fontBold)
    .fontSize(10.5)
    .fillColor('#0F172A')
    .text(signerName, leftM + 145, sigY + 32, { width: 205 });

  doc
    .font(fontRegular)
    .fontSize(10)
    .fillColor('#0F172A')
    .text(locale === 'kk' ? 'М. О.' : 'М. П.', leftM, sigY + 64);

  const qrSize = 84;
  const qrX = pageW - rightM - qrSize;
  doc.image(qrBuffer, qrX, sigY - 8, { width: qrSize, height: qrSize });
  doc
    .font(fontRegular)
    .fontSize(7)
    .fillColor('#475569')
    .text(
      locale === 'kk'
        ? 'Анықтаманы тексеру:\nportal.etecedu.kz/verify'
        : 'Проверить справку:\nportal.etecedu.kz/verify',
      qrX - 10,
      sigY + qrSize - 4,
      { width: qrSize + 20, align: 'center' }
    );
}

export async function generateEnrollmentCertPdf(
  data: EnrollmentCertData & { locale?: 'ru' | 'kk' | 'en' }
): Promise<Buffer> {
  // Exact A4 official margins: left 30mm (85pt), right 15mm (42.5pt), top 15mm (42.5pt), bottom 20mm (56.7pt)
  const certTitle = buildDocumentTitle(
    buildPortalFileName({
      kind: 'CERTIFICATE',
      ext: 'pdf',
      customTypeLabel:
        data.purpose === 'MILITARY'
          ? 'Справка для военкомата'
          : data.purpose === 'SOCIAL'
            ? 'Справка для соцзащиты'
            : 'Справка с места учёбы',
      personName: shortPersonName(data.studentName),
      docNumber: data.requestNumber || undefined,
      date: data.issuedAt,
    })
  );
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 43, bottom: 57, left: 85, right: 43 },
    info: { Title: certTitle, Author: 'etecSpace (ЕТЭК)' },
  });
  const fonts = getFontPaths();
  if (fonts.regular) doc.registerFont('Noto', fonts.regular);
  if (fonts.bold) doc.registerFont('NotoBold', fonts.bold);

  const fontRegular = fonts.regular ? 'Noto' : 'Helvetica';
  const fontBold = fonts.bold ? 'NotoBold' : 'Helvetica-Bold';
  const lang = data.locale === 'kk' ? 'kk' : 'ru';

  const qrBuffer = await QRCode.toBuffer(data.verifyUrl, { width: 170, margin: 1 });

  // 1. Official College Letterhead (blank-spravki-etec.docx)
  drawOfficialLetterhead(doc, fontBold, fontRegular);

  // 2. Short Number (left) & Date (right)
  const leftM = doc.page.margins.left;
  const contentW = doc.page.width - leftM - doc.page.margins.right;
  const shortNumber = data.requestNumber || data.verificationCode;
  const dateStr = `${data.issuedAt.toLocaleDateString('ru-RU')} ${lang === 'kk' ? 'ж.' : 'г.'}`;
  const metaY = doc.y;

  doc.font(fontRegular).fontSize(10).fillColor('#0F172A').text(`№ ${shortNumber}`, leftM, metaY);
  doc.text(dateStr, leftM, metaY, { width: contentW, align: 'right' });
  doc.moveDown(2.2);

  // 3. Title
  doc
    .font(fontBold)
    .fontSize(13.5)
    .fillColor('#0E2841')
    .text(lang === 'kk' ? 'ОҚУ ОРНЫНАН АНЫҚТАМА' : 'СПРАВКА С МЕСТА УЧЁБЫ', {
      align: 'center',
    });
  doc.moveDown(1.5);

  // 4. Body text (Nominative case, zero "он(а)", clean KK & RU)
  if (lang === 'kk') {
    const fundingKk =
      data.fundingType === 'STATE_GRANT'
        ? 'мемлекеттік білім беру тапсырысы (грант) бойынша'
        : 'ақылы негізде';
    doc
      .font(fontRegular)
      .fontSize(11)
      .fillColor('#0F172A')
      .text(
        `Осы анықтама ${data.studentName} (ЖСН ${data.iin}) «Еуразия техника-экономикалық колледжі» білім беру мекемесінде күндізгі оқу нысаны бойынша ${data.course}-курста, ${data.groupName} тобында, ${data.specialtyCode} «${data.specialtyName}» мамандығы бойынша ${fundingKk} оқитынын растайды.`,
        { align: 'justify', indent: 28, lineGap: 4 }
      );
    doc.moveDown(0.9);
    doc.text(`Оқуға түскен жылы: ${data.admissionYear} ж.`, { indent: 28, lineGap: 4 });
    doc.moveDown(0.8);
    doc.text(`Анықтама ${PURPOSE_MAP_KK[data.purpose]} берілді.`, { indent: 28, lineGap: 4 });
  } else {
    const fundingRu =
      data.fundingType === 'STATE_GRANT'
        ? 'по государственному образовательному заказу (грант)'
        : 'на платной основе';
    doc
      .font(fontRegular)
      .fontSize(11)
      .fillColor('#0F172A')
      .text(
        `Настоящая справка подтверждает, что ${data.studentName} (ИИН ${data.iin}) обучается на ${data.course} курсе очной формы обучения в Учреждении образования «Евразийский технико-экономический колледж», группа ${data.groupName}, специальность ${data.specialtyCode} «${data.specialtyName}», ${fundingRu}.`,
        { align: 'justify', indent: 28, lineGap: 4 }
      );
    doc.moveDown(0.9);
    doc.text(`Год поступления: ${data.admissionYear} г.`, { indent: 28, lineGap: 4 });
    doc.moveDown(0.8);
    doc.text(`Справка выдана ${PURPOSE_MAP[data.purpose]}.`, { indent: 28, lineGap: 4 });
  }

  // 5. Registrar Signature & QR Verification Block
  const signerName = data.signature?.signerName || 'Офис-регистратор ЕТЭК';
  const signerRole = lang === 'kk' ? 'Офис-тіркеуші' : 'Офис-регистратор';

  drawOfficialDocumentSignature({
    doc,
    fontRegular,
    fontBold,
    signerRole,
    signerName,
    qrBuffer,
    locale: lang,
  });

  return pdfToBuffer(doc);
}
