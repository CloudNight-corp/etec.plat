import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import zlib from 'zlib';
import type { StipendRulesConfig, StudentStipendDecision } from './stipend-calc';

/**
 * Block Б-42: «Проверить, зафиксировать, выгрузить» (+ Б-10 «Было и стало» post-freeze diff)
 * Reusable snapshot freeze, post-freeze change detector, and synchronized Excel / PDF / Word (.docx)
 * official export engine.
 */

export interface FrozenStipendStudentRecord {
  studentId: string;
  fullName: string;
  groupId: string;
  groupName: string;
  specialtyCode: string;
  specialtyName: string;
  decision: StudentStipendDecision['decision'];
  decisionLabelRu: string;
  why: string;
  legalRef: string;
  categoryLabel: string;
  baseAmountKzt: number;
  markupPercent: number;
  finalAmountKzt: number;
  previousDisplay: string;
  count5: number;
  count4: number;
  count3: number;
  count2: number;
  subjects: Array<{
    subjectName: string;
    score: number | null;
    statementNumbers: string[];
  }>;
}

export interface FrozenStipendSnapshotPayload {
  academicYear: string;
  semester: number;
  groupId: string | null;
  groupName: string | null;
  version: number;
  frozenAt: string;
  frozenByName: string;
  rules: StipendRulesConfig;
  students: FrozenStipendStudentRecord[];
}

export interface PostFreezeChangeAlert {
  studentId: string;
  fullName: string;
  groupName: string;
  subjectName: string;
  wasScore: number | null;
  nowScore: number | null;
  wasStatus: string;
  nowStatus: string;
  wasAmount: number;
  nowAmount: number;
  message: string;
}

/**
 * Compares an immutable frozen StipendSnapshot against live student scores (section 2.5, check #10).
 * NEVER mutates the frozen snapshot — only surfaces red warnings ("После фиксации изменилось: ...").
 */
export function detectPostFreezeChanges(
  frozen: FrozenStipendSnapshotPayload,
  liveStudents: FrozenStipendStudentRecord[]
): PostFreezeChangeAlert[] {
  const liveById = new Map(liveStudents.map((s) => [s.studentId, s]));
  const alerts: PostFreezeChangeAlert[] = [];

  for (const prev of frozen.students) {
    const cur = liveById.get(prev.studentId);
    if (!cur) continue;

    const prevSubjMap = new Map(prev.subjects.map((x) => [x.subjectName, x.score]));
    let anySubjAlert = false;

    for (const cs of cur.subjects) {
      const oldScore = prevSubjMap.get(cs.subjectName) ?? null;
      const newScore = cs.score ?? null;
      if (oldScore !== newScore) {
        anySubjAlert = true;
        alerts.push({
          studentId: prev.studentId,
          fullName: prev.fullName,
          groupName: prev.groupName,
          subjectName: cs.subjectName,
          wasScore: oldScore,
          nowScore: newScore,
          wasStatus: prev.decisionLabelRu,
          nowStatus: cur.decisionLabelRu,
          wasAmount: prev.finalAmountKzt,
          nowAmount: cur.finalAmountKzt,
          message: `После фиксации изменилось: ${prev.fullName} (${cs.subjectName}) — было ${oldScore ?? '—'}, стало ${newScore ?? '—'}, статус был «${prev.decisionLabelRu}», стал «${cur.decisionLabelRu}»`,
        });
      }
    }

    if (!anySubjAlert && (prev.decisionLabelRu !== cur.decisionLabelRu || prev.finalAmountKzt !== cur.finalAmountKzt)) {
      alerts.push({
        studentId: prev.studentId,
        fullName: prev.fullName,
        groupName: prev.groupName,
        subjectName: 'Общий статус',
        wasScore: null,
        nowScore: null,
        wasStatus: prev.decisionLabelRu,
        nowStatus: cur.decisionLabelRu,
        wasAmount: prev.finalAmountKzt,
        nowAmount: cur.finalAmountKzt,
        message: `После фиксации изменилось: ${prev.fullName} — статус был «${prev.decisionLabelRu}» (${prev.finalAmountKzt} ₸), стал «${cur.decisionLabelRu}» (${cur.finalAmountKzt} ₸)`,
      });
    }
  }

  return alerts;
}

/**
 * Generates official multi-sheet Excel workbook (.xlsx) for Stipend Printing & Accounting (section 2.5 #3).
 * Identical numbers to UI & PDF: summary by groups + separate sheets Enhanced / Standard / Denied + signature lines.
 */
export async function generateStipendExcelBuffer(
  payload: FrozenStipendSnapshotPayload
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'etecSpace';
  wb.created = new Date();

  const titlePrefix = payload.groupName
    ? `Стипендиальная ведомость — группа ${payload.groupName}`
    : 'Сводная стипендиальная ведомость колледжа ЕТЭК';
  const subtitle = `Учебный год: ${payload.academicYear}, ${payload.semester} семестр · Версия снимка: v${payload.version} · Сформировано: ${new Date(payload.frozenAt).toLocaleString('ru-RU')} (${payload.frozenByName}) · Основание: ПП РК от 07.02.2008 № 116`;

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  function buildStudentSheet(
    name: string,
    heading: string,
    rows: FrozenStipendStudentRecord[]
  ) {
    const ws = wb.addWorksheet(name);
    ws.addRow([heading]);
    ws.getRow(1).font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1B2A41' } };
    ws.addRow([subtitle]);
    ws.getRow(2).font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
    ws.addRow([]);

    const headers = [
      '№',
      'Группа',
      'ФИО обучающегося',
      'Специальность',
      '«5»',
      '«4»',
      '«3»',
      '«2»',
      'Решение',
      'Почему (основание / ведомость)',
      'Категория / надбавка',
      'Сумма (₸)',
      'Было в прошлом сем.',
    ];
    const hRow = ws.addRow(headers);
    hRow.height = 24;
    hRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2A41' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = thinBorder;
    });

    const widths = [5, 15, 32, 24, 6, 6, 6, 6, 20, 38, 22, 13, 20];
    widths.forEach((w, idx) => {
      ws.getColumn(idx + 1).width = w;
    });

    let sumAmt = 0;
    rows.forEach((st, idx) => {
      sumAmt += st.finalAmountKzt;
      const r = ws.addRow([
        idx + 1,
        st.groupName,
        st.fullName,
        `${st.specialtyCode} ${st.specialtyName}`,
        st.count5,
        st.count4,
        st.count3,
        st.count2,
        st.decisionLabelRu,
        st.why,
        st.categoryLabel || (st.markupPercent > 0 ? `+${st.markupPercent}%` : '—'),
        st.finalAmountKzt,
        st.previousDisplay,
      ]);
      r.eachCell((cell, col) => {
        cell.font = { name: 'Calibri', size: 10, bold: col === 12 };
        cell.alignment = { vertical: 'top', wrapText: true, horizontal: [1, 5, 6, 7, 8].includes(col) ? 'center' : col === 12 ? 'right' : 'left' };
        cell.border = thinBorder;
        if (col === 12) cell.numFmt = '#,##0';
      });
    });

    const totRow = ws.addRow(['', 'ИТОГО', `${rows.length} чел.`, '', '', '', '', '', '', '', '', sumAmt, '']);
    totRow.eachCell((cell, col) => {
      cell.font = { name: 'Calibri', size: 10, bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = thinBorder;
      if (col === 12) cell.numFmt = '#,##0';
    });

    // Signature block
    ws.addRow([]);
    ws.addRow(['', 'Директор колледжа:', '_________________________', '', '', '', '', '', 'Главный бухгалтер:', '_________________________']);
    ws.addRow(['', 'Руководитель Офис-регистратора:', '_________________________', '', '', '', '', '', 'Зав. отделением:', '_________________________']);
  }

  // Sheet 1: По группам (summary)
  const wsGrp = wb.addWorksheet('По группам');
  wsGrp.addRow([titlePrefix]);
  wsGrp.getRow(1).font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1B2A41' } };
  wsGrp.addRow([subtitle]);
  wsGrp.getRow(2).font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  wsGrp.addRow([]);

  const grpHeaders = ['Группа', 'Всего на гранте', 'Повышенная / соц.', 'Обычная', 'Не назначена', 'Проверить / пересдача', 'Сумма в месяц (₸)'];
  const gh = wsGrp.addRow(grpHeaders);
  gh.height = 24;
  gh.eachCell((c) => {
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2A41' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = thinBorder;
  });
  [18, 16, 18, 13, 15, 22, 18].forEach((w, i) => (wsGrp.getColumn(i + 1).width = w));

  const byGroup = new Map<string, FrozenStipendStudentRecord[]>();
  for (const st of payload.students) {
    if (!byGroup.has(st.groupName)) byGroup.set(st.groupName, []);
    byGroup.get(st.groupName)!.push(st);
  }
  let grandTotal = 0;
  for (const [gName, list] of [...byGroup.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'))) {
    const enh = list.filter((s) => s.decision === 'ENHANCED').length;
    const std = list.filter((s) => s.decision === 'STANDARD').length;
    const none = list.filter((s) => s.decision === 'NONE').length;
    const rev = list.filter((s) => !['ENHANCED', 'STANDARD', 'NONE'].includes(s.decision)).length;
    const sum = list.reduce((a, s) => a + s.finalAmountKzt, 0);
    grandTotal += sum;
    const r = wsGrp.addRow([gName, list.length, enh, std, none, rev, sum]);
    r.eachCell((c, col) => {
      c.font = { name: 'Calibri', size: 10, bold: col === 1 || col === 7 };
      c.border = thinBorder;
      if (col === 7) c.numFmt = '#,##0';
    });
  }
  const gTot = wsGrp.addRow([
    'ИТОГО',
    payload.students.length,
    payload.students.filter((s) => s.decision === 'ENHANCED').length,
    payload.students.filter((s) => s.decision === 'STANDARD').length,
    payload.students.filter((s) => s.decision === 'NONE').length,
    payload.students.filter((s) => !['ENHANCED', 'STANDARD', 'NONE'].includes(s.decision)).length,
    grandTotal,
  ]);
  gTot.eachCell((c, col) => {
    c.font = { name: 'Calibri', size: 10, bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    c.border = thinBorder;
    if (col === 7) c.numFmt = '#,##0';
  });
  wsGrp.addRow([]);
  wsGrp.addRow(['Директор колледжа:', '______________________', '', 'Главный бухгалтер:', '______________________']);
  wsGrp.addRow(['Офис-регистратор:', '______________________', '', 'Зав. отделением:', '______________________']);

  buildStudentSheet(
    'Повышенная',
    `${titlePrefix} — Повышенная и соц. надбавки`,
    payload.students.filter((s) => s.decision === 'ENHANCED')
  );
  buildStudentSheet(
    'Обычная',
    `${titlePrefix} — Обычная стипендия`,
    payload.students.filter((s) => s.decision === 'STANDARD')
  );
  buildStudentSheet(
    'Не назначена',
    `${titlePrefix} — Не назначена (лишение / прочее)`,
    payload.students.filter((s) => s.decision !== 'ENHANCED' && s.decision !== 'STANDARD')
  );

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * Generates printable PDF (.pdf) with Cyrillic font & signature block matching UI & Excel 1-to-1.
 */
export async function generateStipendPdfBuffer(
  payload: FrozenStipendSnapshotPayload
): Promise<Buffer> {
  const fontsDir = path.join(process.cwd(), 'assets', 'fonts');
  const regPath = path.join(fontsDir, 'NotoSans-Regular.ttf');
  const boldPath = path.join(fontsDir, 'NotoSans-Bold.ttf');
  const hasFonts = fs.existsSync(regPath) && fs.existsSync(boldPath);

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 28,
  });

  if (hasFonts) {
    doc.registerFont('Regular', regPath);
    doc.registerFont('Bold', boldPath);
  }
  const fReg = hasFonts ? 'Regular' : 'Helvetica';
  const fBold = hasFonts ? 'Bold' : 'Helvetica-Bold';

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const heading = payload.groupName
    ? `Стипендиальная ведомость — ${payload.groupName}`
    : 'Сводная стипендиальная ведомость — ЕТЭК';

  doc.font(fBold).fontSize(13).fillColor('#1B2A41').text(heading);
  doc
    .font(fReg)
    .fontSize(8.5)
    .fillColor('#475569')
    .text(
      `Уч. год: ${payload.academicYear}, ${payload.semester} сем. · Версия: v${payload.version} · Дата: ${new Date(payload.frozenAt).toLocaleString('ru-RU')} · Основание: ПП РК № 116`
    );
  doc.moveDown(0.6);

  const enh = payload.students.filter((s) => s.decision === 'ENHANCED');
  const std = payload.students.filter((s) => s.decision === 'STANDARD');
  const none = payload.students.filter((s) => s.decision !== 'ENHANCED' && s.decision !== 'STANDARD');
  const totalAmt = payload.students.reduce((a, s) => a + s.finalAmountKzt, 0);

  doc
    .font(fBold)
    .fontSize(9.5)
    .fillColor('#0F172A')
    .text(
      `Всего на гранте: ${payload.students.length}  |  Повышенная/соц.: ${enh.length}  |  Обычная: ${std.length}  |  Не назначена: ${none.length}  |  Итого в месяц: ${totalAmt.toLocaleString('ru-RU')} ₸`
    );
  doc.moveDown(0.5);

  function renderSection(title: string, list: FrozenStipendStudentRecord[]) {
    if (list.length === 0) return;
    if (doc.y > 490) doc.addPage();
    doc.font(fBold).fontSize(10).fillColor('#1B2A41').text(`${title} (${list.length} чел.)`);
    doc.moveDown(0.2);

    const cols = [24, 78, 175, 48, 95, 225, 70, 70];
    const headers = ['№', 'Группа', 'ФИО', '5/4/3/2', 'Решение', 'Почему / основание', 'Категория', 'Сумма (₸)'];
    let x = doc.page.margins.left;
    const y0 = doc.y;
    doc.rect(x, y0, cols.reduce((a, b) => a + b, 0), 16).fill('#1B2A41');
    doc.font(fBold).fontSize(7.5).fillColor('#FFFFFF');
    headers.forEach((h, i) => {
      doc.text(h, x + 3, y0 + 4, { width: cols[i] - 6, ellipsis: true });
      x += cols[i];
    });
    doc.y = y0 + 17;

    doc.font(fReg).fontSize(7.5).fillColor('#0F172A');
    list.forEach((st, idx) => {
      if (doc.y > 530) doc.addPage();
      const ry = doc.y;
      let cx = doc.page.margins.left;
      if (idx % 2 === 1) {
        doc.rect(cx, ry, cols.reduce((a, b) => a + b, 0), 14).fill('#F8FAFC');
      }
      doc.fillColor('#0F172A');
      const vals = [
        String(idx + 1),
        st.groupName,
        st.fullName,
        `${st.count5}/${st.count4}/${st.count3}/${st.count2}`,
        st.decisionLabelRu,
        st.why,
        st.categoryLabel || (st.markupPercent > 0 ? `+${st.markupPercent}%` : '—'),
        st.finalAmountKzt > 0 ? st.finalAmountKzt.toLocaleString('ru-RU') : '0',
      ];
      vals.forEach((v, i) => {
        doc.text(v, cx + 3, ry + 3, { width: cols[i] - 6, height: 11, ellipsis: true });
        cx += cols[i];
      });
      doc.y = ry + 14;
    });
    doc.moveDown(0.5);
  }

  renderSection('1. Повышенная стипендия и социальные надбавки', enh);
  renderSection('2. Обычная стипендия', std);
  renderSection('3. Стипендия не назначена / требует проверки', none);

  if (doc.y > 495) doc.addPage();
  doc.moveDown(0.8);
  doc.font(fBold).fontSize(9).fillColor('#1B2A41').text('Подписи должностных лиц:');
  doc.moveDown(0.3);
  doc
    .font(fReg)
    .fontSize(8.5)
    .fillColor('#0F172A')
    .text('Директор колледжа: ________________________          Главный бухгалтер: ________________________')
    .moveDown(0.4)
    .text('Офис-регистратор:   ________________________          Зав. отделением:   ________________________');

  doc.end();
  return done;
}

// Minimal pure-Node ZIP builder (zero external deps) for valid OOXML .docx Word export
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildMinimalZip(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.content);
    const crc = crc32(entry.content);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.content.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function xmlEsc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a valid Microsoft Word (.docx) draft stipend order («Проект приказа», section 2.5 #4).
 */
export function generateStipendOrderDocxBuffer(
  payload: FrozenStipendSnapshotPayload
): Buffer {
  const assigned = payload.students.filter(
    (s) => (s.decision === 'ENHANCED' || s.decision === 'STANDARD') && s.finalAmountKzt > 0
  );
  const denied = payload.students.filter((s) => s.decision === 'NONE');
  const totalAmt = assigned.reduce((a, s) => a + s.finalAmountKzt, 0);

  const p = (text: string, bold = false, center = false, sizeHalfPt = 22) =>
    `<w:p><w:pPr>${center ? '<w:jc w:val="center"/>' : ''}</w:pPr><w:r><w:rPr>${
      bold ? '<w:b/>' : ''
    }<w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;

  const makeRow = (cells: string[], header = false) =>
    `<w:tr>${cells
      .map(
        (c) =>
          `<w:tc><w:tcPr>${header ? '<w:shd w:val="clear" w:fill="1B2A41"/>' : ''}</w:tcPr><w:p><w:r><w:rPr>${
            header ? '<w:b/><w:color w:val="FFFFFF"/>' : ''
          }<w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${xmlEsc(c)}</w:t></w:r></w:p></w:tc>`
      )
      .join('')}</w:tr>`;

  const tblPr =
    '<w:tblPr><w:tblW w:w="9500" w:type="dxa"/><w:tblBorders>' +
    '<w:top w:val="single" w:sz="4" w:color="94A3B8"/><w:bottom w:val="single" w:sz="4" w:color="94A3B8"/>' +
    '<w:left w:val="single" w:sz="4" w:color="94A3B8"/><w:right w:val="single" w:sz="4" w:color="94A3B8"/>' +
    '<w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/>' +
    '</w:tblBorders></w:tblPr>';

  const assignedTable = `<w:tbl>${tblPr}${makeRow(
    ['№', 'Группа', 'ФИО обучающегося', 'Решение', 'Категория / надбавка', 'Сумма (₸)'],
    true
  )}${assigned
    .map((s, i) =>
      makeRow([
        String(i + 1),
        s.groupName,
        s.fullName,
        s.decisionLabelRu,
        s.categoryLabel || (s.markupPercent > 0 ? `+${s.markupPercent}%` : 'Базовая'),
        s.finalAmountKzt.toLocaleString('ru-RU'),
      ])
    )
    .join('')}</w:tbl>`;

  const deniedTable =
    denied.length > 0
      ? p(`2. Не назначать государственную стипендию (${denied.length} чел.):`, true) +
        `<w:tbl>${tblPr}${makeRow(['№', 'Группа', 'ФИО обучающегося', 'Причина (ведомость)'], true)}${denied
          .map((s, i) => makeRow([String(i + 1), s.groupName, s.fullName, s.why]))
          .join('')}</w:tbl>`
      : '';

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${p('УЧРЕЖДЕНИЕ «ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ»', true, true, 24)}
    ${p('ПРОЕКТ ПРИКАЗА О НАЗНАЧЕНИИ ГОСУДАРСТВЕННОЙ СТИПЕНДИИ', true, true, 26)}
    ${p(`г. Алматы   •   Учебный год: ${payload.academicYear}, ${payload.semester} семестр   •   Снимок v${payload.version}`, false, true, 20)}
    ${p('На основании Постановления Правительства РК от 07.02.2008 № 116 и утверждённых экзаменационных/зачётных ведомостей ПРИКАЗЫВАЮ:', false, false, 20)}
    ${p(`1. Назначить государственную стипендию обучающимся по государственному образовательному заказу (${assigned.length} чел., итого в месяц: ${totalAmt.toLocaleString('ru-RU')} ₸):`, true, false, 20)}
    ${assignedTable}
    ${p('', false, false, 16)}
    ${deniedTable}
    ${p('', false, false, 20)}
    ${p('Директор колледжа: _________________________        Главный бухгалтер: _________________________', false, false, 20)}
    ${p('Руководитель Офис-регистратора: _________________________        Зав. отделением: _________________________', false, false, 20)}
  </w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildMinimalZip([
    { name: '[Content_Types].xml', content: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(rels, 'utf8') },
    { name: 'word/document.xml', content: Buffer.from(docXml, 'utf8') },
  ]);
}
