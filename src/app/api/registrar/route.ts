import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ADMIN', 'CURATOR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [departments, specialties, groups, students, curators] = await Promise.all([
    prisma.department.findMany({ orderBy: { code: 'asc' } }),
    prisma.specialty.findMany({
      include: { department: true },
      orderBy: { code: 'asc' },
    }),
    prisma.group.findMany({
      include: {
        specialty: true,
        curator: { select: { id: true, fullName: true } },
        _count: { select: { students: true } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.student.findMany({
      include: {
        user: { select: { id: true, fullName: true, iin: true, email: true, login: true, phone: true } },
        group: true,
        specialty: true,
      },
      orderBy: { user: { fullName: 'asc' } },
    }),
    prisma.user.findMany({
      where: { role: { in: ['CURATOR', 'TEACHER'] }, isActive: true },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
    }),
  ]);

  return NextResponse.json({
    canEdit: ['REGISTRAR', 'ADMIN'].includes(user.role),
    departments,
    specialties,
    groups,
    students,
    curators,
  });
}

const actionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('CREATE_DEPARTMENT'),
    code: z.string().min(2),
    nameRu: z.string().min(2),
    nameKk: z.string().min(2),
    nameEn: z.string().min(2),
  }),
  z.object({
    kind: z.literal('CREATE_SPECIALTY'),
    departmentId: z.string().min(1),
    code: z.string().min(4),
    nameRu: z.string().min(2),
    nameKk: z.string().min(2),
    nameEn: z.string().min(2),
    qualificationRu: z.string().min(2),
    qualificationKk: z.string().min(2),
    qualificationEn: z.string().min(2),
  }),
  z.object({
    kind: z.literal('CREATE_GROUP'),
    specialtyId: z.string().min(1),
    name: z.string().min(2),
    course: z.number().int().min(1).max(4),
    admissionYear: z.number().int().min(2020).max(2030),
    language: z.enum(['ru', 'kk', 'en']),
    curatorId: z.string().optional(),
  }),
  z.object({
    kind: z.literal('CREATE_STUDENT'),
    iin: z.string().regex(/^\d{12}$/),
    fullName: z.string().min(3),
    email: z.string().email(),
    login: z.string().min(3),
    groupId: z.string().min(1),
    subgroup: z.number().int().min(1).max(2).default(1),
    fundingType: z.enum(['STATE_GRANT', 'PAID']).default('STATE_GRANT'),
  }),
  z.object({
    kind: z.literal('SET_SUBGROUP'),
    studentId: z.string().min(1),
    subgroup: z.number().int().min(1).max(2),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = actionSchema.parse(await req.json());

    if (parsed.kind === 'CREATE_DEPARTMENT') {
      const dept = await prisma.department.create({ data: parsed });
      return NextResponse.json({ department: dept }, { status: 201 });
    }

    if (parsed.kind === 'CREATE_SPECIALTY') {
      const { kind: _k, ...data } = parsed;
      const spec = await prisma.specialty.create({ data });
      return NextResponse.json({ specialty: spec }, { status: 201 });
    }

    if (parsed.kind === 'CREATE_GROUP') {
      const { kind: _k, curatorId, ...rest } = parsed;
      const group = await prisma.group.create({
        data: { ...rest, curatorId: curatorId || null },
      });
      return NextResponse.json({ group }, { status: 201 });
    }

    if (parsed.kind === 'SET_SUBGROUP') {
      const updated = await prisma.student.update({
        where: { id: parsed.studentId },
        data: { subgroup: parsed.subgroup },
      });
      return NextResponse.json({ student: updated });
    }

    // CREATE_STUDENT
    const group = await prisma.group.findUnique({ where: { id: parsed.groupId } });
    if (!group) {
      return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
    }

    const passwordHash = await hashPassword('Etec2026!');
    const created = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          iin: parsed.iin,
          login: parsed.login,
          email: parsed.email.toLowerCase(),
          passwordHash,
          role: 'STUDENT',
          fullName: parsed.fullName,
          preferredLocale: group.language,
        },
      });

      const st = await tx.student.create({
        data: {
          userId: u.id,
          groupId: group.id,
          specialtyId: group.specialtyId,
          course: group.course,
          subgroup: parsed.subgroup,
          fundingType: parsed.fundingType,
          admissionYear: group.admissionYear,
          status: 'ACTIVE',
        },
      });
      return st;
    });

    return NextResponse.json({ student: created }, { status: 201 });
  } catch (err) {
    console.error('[Registrar POST]', err);
    return NextResponse.json(
      { error: 'Ошибка создания записи (проверьте уникальность ИИН/логина/кода)' },
      { status: 400 }
    );
  }
}
