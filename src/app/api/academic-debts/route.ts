import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { getAcademicDebtsReport } from '@/lib/academic-debts';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildDocumentTitle, buildPortalFileName } from '@/lib/file-name';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { groupAcademicDebtsByStudent } from '@/lib/metrics';
import { prisma } from '@/lib/prisma';

const ALLOWED_ROLES = ['DIRECTOR', 'DEPT_HEAD', 'REGISTRAR', 'DISPATCHER', 'TEACHER', 'CURATOR', 'ADMIN'];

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

  // Clean subject display names (strip auto-codes & fix typos)
  let items = report.items.map((it) => ({
    ...it,
    subjectName: cleanSubjectDisplayName(it.subjectName),
  }));

  let curatedGroups: Array<{ id: string; name: string }> = [];
  if (user.role === 'TEACHER' || user.role === 'CURATOR' || user.role === 'DISPATCHER') {
    const [curGroups, taughtStreams] = await Promise.all([
      prisma.group.findMany({
        where: { curatorId: user.id },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.stream.findMany({
        where: { teacherId: user.id },
        select: { id: true },
      }),
    ]);
    curatedGroups = curGroups;
    const curatedIds = new Set(curGroups.map((g) => g.id));
    const taughtStreamIds = new Set(taughtStreams.map((s) => s.id));
    items = items.filter(
      (it) => curatedIds.has(it.groupId) || taughtStreamIds.has(it.streamId)
    );
  }

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'etecSpace';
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

    items.forEach((item, idx) => {
      const row = ws.addRow([
        idx + 1,
        item.studentName,
        item.iin,
        item.groupName,
        item.subjectName,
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
      { width: 14 },
      { width: 34 },
      { width: 24 },
      { width: 14 },
      { width: 30 },
      { width: 26 },
    ];

    const fileName = buildPortalFileName({
      kind: 'ACADEMIC_DEBTS',
      ext: 'xlsx',
      date: new Date(),
    });
    wb.title = buildDocumentTitle(fileName);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
      },
    });
  }

  const groupedStudents = groupAcademicDebtsByStudent(items);

  return NextResponse.json({
    role: user.role,
    canCreateIndividual: ['DEPT_HEAD', 'ADMIN'].includes(user.role),
    curatedGroups,
    items,
    groupedStudents,
    stats: {
      totalDebtItems: items.length,
      uniqueStudentsCount: groupedStudents.length,
      failedExamsCount: items.filter(
        (i) => i.debtType === 'FAILED_EXAM' || i.debtType === 'MISSING_EXAM'
      ).length,
      failedMidtermsCount: items.filter(
        (i) =>
          i.debtType === 'FAILED_PK1' ||
          i.debtType === 'FAILED_PK2' ||
          i.debtType === 'NOT_ADMITTED'
      ).length,
      failedCreditsCount: items.filter((i) => i.debtType === 'FAILED_CREDIT').length,
    },
    groups: report.groups,
  });
}
