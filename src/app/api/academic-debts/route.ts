import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { getAcademicDebtsReport } from '@/lib/academic-debts';
import { getCurrentUser } from '@/lib/auth';

const ALLOWED_ROLES = ['DIRECTOR', 'DEPT_HEAD', 'REGISTRAR', 'TEACHER', 'CURATOR', 'ADMIN'];

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!ALLOWED_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const groupId = searchParams.get('groupId') || undefined;
  const debtType = searchParams.get('debtType') || undefined;
  const search = searchParams.get('search') || undefined;
  const format = searchParams.get('format') || 'json';

  const report = await getAcademicDebtsReport({ groupId, debtType, search });

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'АИС ETEC Platonus';
    const ws = wb.addWorksheet('Академ. задолженности');

    ws.mergeCells('A1:I1');
    ws.getCell('A1').value =
      'Евразийский технико-экономический колледж (ЕТЭК) — Реестр академических задолженностей';
    ws.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FFEA580C' } };
    ws.getCell('A1').alignment = { horizontal: 'center' };

    const header = ws.addRow([
      '№',
      'ФИО обучающегося',
      'ИИН',
      'Группа',
      'Дисциплина',
      'Вид задолженности',
      'Балл / Порог',
      'Детализация',
      'Преподаватель',
    ]);
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FF0F172A' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
    });

    report.items.forEach((item, idx) => {
      const row = ws.addRow([
        idx + 1,
        item.studentName,
        item.iin,
        item.groupName,
        `[${item.subjectCode}] ${item.subjectName}`,
        item.debtLabel,
        item.score !== null ? `${item.score} / ${item.threshold}` : `— / ${item.threshold}`,
        item.details,
        item.teacherName,
      ]);
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });
    });

    ws.columns = [
      { width: 5 },
      { width: 30 },
      { width: 15 },
      { width: 12 },
      { width: 34 },
      { width: 26 },
      { width: 14 },
      { width: 30 },
      { width: 26 },
    ];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(
          'Akademicheskie_zadolzhennosti_ETEC.xlsx'
        )}`,
      },
    });
  }

  return NextResponse.json(report);
}
