import { ApplicantStatus, FundingType, Locale } from '@prisma/client';
import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { buildContentDisposition, buildDocumentTitle, buildPortalFileName } from '@/lib/file-name';
import { prisma } from '@/lib/prisma';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DIRECTOR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const format = searchParams.get('format') || 'json';

  const [applicants, specialties, groups] = await Promise.all([
    prisma.applicant.findMany({
      include: { specialty: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.specialty.findMany({ orderBy: { code: 'asc' } }),
    prisma.group.findMany({ orderBy: { name: 'asc' } }),
  ]);

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Абитуриенты');
    ws.addRow([
      '№',
      'Полное имя',
      'ИИН',
      'Дата рождения',
      'Телефон',
      'Специальность',
      'Тип заявления',
      'Способ подачи',
      'Финансирование',
      'Статус',
      'Документы приняты',
    ]);
    applicants.forEach((a, idx) => {
      ws.addRow([
        idx + 1,
        a.fullName,
        a.iin,
        a.birthDate ? new Date(a.birthDate).toLocaleDateString('ru-RU') : '',
        a.phone || '',
        `${a.specialty.code} ${a.specialty.nameRu}`,
        a.applicationType,
        a.submissionMethod,
        a.fundingType === 'STATE_GRANT' ? 'Грант' : 'Платно',
        a.status,
        a.docsAcceptedAt ? new Date(a.docsAcceptedAt).toLocaleDateString('ru-RU') : 'Нет',
      ]);
    });
    const fileName = buildPortalFileName({
      kind: 'APPLICANTS',
      ext: 'xlsx',
      date: new Date(),
    });
    wb.title = buildDocumentTitle(fileName);
    const arr = await wb.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(Buffer.from(arr)), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
      },
    });
  }

  return NextResponse.json({
    canEdit: ['REGISTRAR', 'ADMIN'].includes(user.role),
    applicants,
    specialties,
    groups,
  });
}

const createApplicantSchema = z.object({
  fullName: z.string().trim().min(3),
  iin: z.string().regex(/^\d{12}$/),
  birthDate: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  applicationType: z.string().default('Очная форма на базе 9 кл.'),
  submissionMethod: z.string().default('etecSpace'),
  specialtyId: z.string().min(1),
  studyLanguage: z.enum(['ru', 'kk', 'en']).default('ru'),
  fundingType: z.enum(['STATE_GRANT', 'PAID']).default('STATE_GRANT'),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = createApplicantSchema.parse(await req.json());
    const created = await prisma.applicant.create({
      data: {
        fullName: parsed.fullName,
        iin: parsed.iin,
        birthDate: parsed.birthDate ? new Date(parsed.birthDate) : null,
        phone: parsed.phone || null,
        email: parsed.email || null,
        applicationType: parsed.applicationType,
        submissionMethod: parsed.submissionMethod,
        specialtyId: parsed.specialtyId,
        studyLanguage: parsed.studyLanguage as Locale,
        fundingType: parsed.fundingType as FundingType,
        notes: parsed.notes || null,
      },
    });
    return NextResponse.json({ applicant: created }, { status: 201 });
  } catch (err) {
    console.error('[Applicants POST]', err);
    return NextResponse.json(
      { error: 'Ошибка регистрации абитуриента (проверьте уникальность ИИН)' },
      { status: 400 }
    );
  }
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const id = String(body.id || '');
    const action = String(body.action || '');
    const app = await prisma.applicant.findUnique({ where: { id } });
    if (!app) return NextResponse.json({ error: 'Заявление не найдено' }, { status: 404 });

    if (action === 'ACCEPT_DOCS') {
      await prisma.applicant.update({
        where: { id },
        data: { status: 'DOCS_ACCEPTED', docsAcceptedAt: new Date() },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'RETURN_DOCS') {
      await prisma.applicant.update({
        where: { id },
        data: { status: 'RETURNED', docsReturnedAt: new Date() },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'ENROLL') {
      const groupId = String(body.groupId || '');
      const group = await prisma.group.findUnique({ where: { id: groupId } });
      if (!group) return NextResponse.json({ error: 'Выберите группу' }, { status: 400 });

      const passwordHash = await hashPassword('Etec2026!');
      const login = `st_${app.iin}`;
      const email = app.email?.includes('@') ? app.email.toLowerCase() : `${login}@etec.edu.kz`;

      await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            iin: app.iin,
            login,
            email,
            phone: app.phone,
            passwordHash,
            role: 'STUDENT',
            fullName: app.fullName,
            preferredLocale: app.studyLanguage,
          },
        });
        const st = await tx.student.create({
          data: {
            userId: u.id,
            groupId: group.id,
            specialtyId: group.specialtyId,
            course: group.course,
            fundingType: app.fundingType,
            fundingSource: app.fundingType === 'PAID' ? 'PAID' : 'MB',
            studyLanguage: app.studyLanguage,
            admissionYear: new Date().getFullYear(),
            tuitionFee: app.fundingType === 'PAID' ? 500000 : 0,
            tuitionDebt: app.fundingType === 'PAID' ? 500000 : 0,
            scholarshipAssigned: app.fundingType === 'STATE_GRANT',
            scholarshipAmount: app.fundingType === 'STATE_GRANT' ? 41898 : 0,
          },
        });
        await tx.applicant.update({
          where: { id: app.id },
          data: {
            status: 'ENROLLED' as ApplicantStatus,
            enrolledStudentId: st.id,
            docsAcceptedAt: app.docsAcceptedAt ?? new Date(),
          },
        });
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    console.error('[Applicants PATCH]', err);
    return NextResponse.json(
      { error: 'Ошибка обработки заявления (возможно ИИН уже в контингенте)' },
      { status: 400 }
    );
  }
}
