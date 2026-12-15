import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ADMIN', 'TEACHER', 'CURATOR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [subjects, specialties, groups, teachers, rupItems, streams] =
    await Promise.all([
      prisma.subject.findMany({ orderBy: { code: 'asc' } }),
      prisma.specialty.findMany({ orderBy: { code: 'asc' } }),
      prisma.group.findMany({ orderBy: { name: 'asc' } }),
      prisma.user.findMany({
        where: { role: 'TEACHER', isActive: true },
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' },
      }),
      prisma.rupItem.findMany({
        include: { specialty: true, subject: true },
        orderBy: [{ specialty: { code: 'asc' } }, { semester: 'asc' }],
      }),
      prisma.stream.findMany({
        include: {
          subject: true,
          group: true,
          teacher: { select: { id: true, fullName: true } },
        },
        orderBy: [{ academicYear: 'desc' }, { semester: 'asc' }, { code: 'asc' }],
      }),
    ]);

  return NextResponse.json({
    subjects,
    specialties,
    groups,
    teachers,
    rupItems,
    streams,
  });
}

const schema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('CREATE_SUBJECT'),
    code: z.string().min(2),
    nameRu: z.string().min(2),
    nameKk: z.string().min(2),
    nameEn: z.string().min(2),
    credits: z.number().int().min(1).max(20),
    hoursTheory: z.number().int().min(0).default(30),
    hoursLab: z.number().int().min(0).default(30),
    hoursSro: z.number().int().min(0).default(20),
    hoursPractice: z.number().int().min(0).default(0),
    hoursCoursework: z.number().int().min(0).default(0),
    hoursAttestation: z.number().int().min(0).default(10),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).default('EXAM'),
  }),
  z.object({
    kind: z.literal('BIND_RUP'),
    specialtyId: z.string().min(1),
    subjectId: z.string().min(1),
    semester: z.number().int().min(1).max(8),
  }),
  z.object({
    kind: z.literal('CREATE_STREAM'),
    code: z.string().min(3),
    subjectId: z.string().min(1),
    groupId: z.string().min(1),
    subgroup: z.number().int().min(0).max(2).default(0),
    teacherId: z.string().min(1),
    semester: z.number().int().min(1).max(2),
    academicYear: z.string().min(4),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = schema.parse(await req.json());

    if (parsed.kind === 'CREATE_SUBJECT') {
      const { kind: _k, ...data } = parsed;
      const hoursTotal =
        data.hoursTheory +
        data.hoursLab +
        data.hoursSro +
        data.hoursPractice +
        data.hoursCoursework +
        data.hoursAttestation;
      const subject = await prisma.subject.create({
        data: { ...data, hoursTotal },
      });
      return NextResponse.json({ subject }, { status: 201 });
    }

    if (parsed.kind === 'BIND_RUP') {
      const rup = await prisma.rupItem.create({
        data: {
          specialtyId: parsed.specialtyId,
          subjectId: parsed.subjectId,
          semester: parsed.semester,
        },
      });
      return NextResponse.json({ rup }, { status: 201 });
    }

    const { kind: _k, ...streamData } = parsed;
    const stream = await prisma.stream.create({ data: streamData });
    return NextResponse.json({ stream }, { status: 201 });
  } catch (err) {
    console.error('[RUP POST]', err);
    return NextResponse.json(
      { error: 'Ошибка сохранения РУП/нагрузки (проверьте уникальность кода)' },
      { status: 400 }
    );
  }
}
