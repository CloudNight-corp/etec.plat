import { NextResponse } from 'next/server';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import {
  generateContingentTemplateXlsx,
  parseContingentExcel,
} from '@/lib/excel-import';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const buffer = await generateContingentTemplateXlsx();
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition':
        'attachment; filename="etec_contingent_template.xlsx"',
    },
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const commit = formData.get('commit') === 'true';

    if (!file) {
      return NextResponse.json({ error: 'Файл не прикреплен' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const rows = await parseContingentExcel(buffer);

    if (!commit) {
      return NextResponse.json({ preview: rows });
    }

    const validRows = rows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      return NextResponse.json(
        { error: 'Нет корректных строк для импорта' },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword('Etec2026!');
    let importedCount = 0;
    const skipped: Array<{ iin: string; reason: string }> = [];

    for (const row of validRows) {
      const existing = await prisma.user.findFirst({
        where: {
          OR: [{ iin: row.iin }, { login: row.login }, { email: row.email.toLowerCase() }],
        },
      });
      if (existing) {
        skipped.push({ iin: row.iin, reason: 'ИИН/логин/Email уже существует' });
        continue;
      }

      const specialty = await prisma.specialty.findUnique({
        where: { code: row.specialtyCode },
      });
      if (!specialty) {
        skipped.push({
          iin: row.iin,
          reason: `Специальность ${row.specialtyCode} не найдена`,
        });
        continue;
      }

      let group = await prisma.group.findUnique({ where: { name: row.groupName } });
      if (!group) {
        group = await prisma.group.create({
          data: {
            name: row.groupName,
            specialtyId: specialty.id,
            course: row.course,
            admissionYear: row.admissionYear,
            language: 'ru',
          },
        });
      }

      await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            iin: row.iin,
            login: row.login,
            email: row.email.toLowerCase(),
            passwordHash,
            role: 'STUDENT',
            fullName: row.fullName,
          },
        });
        await tx.student.create({
          data: {
            userId: u.id,
            groupId: group.id,
            specialtyId: specialty.id,
            course: row.course,
            subgroup: row.subgroup,
            fundingType: row.fundingType,
            admissionYear: row.admissionYear,
            status: 'ACTIVE',
          },
        });
      });
      importedCount++;
    }

    return NextResponse.json({
      ok: true,
      importedCount,
      skipped,
    });
  } catch (err) {
    console.error('[Excel Import]', err);
    return NextResponse.json({ error: 'Ошибка разбора XLSX файла' }, { status: 400 });
  }
}
