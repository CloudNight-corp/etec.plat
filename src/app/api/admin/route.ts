import { UserRole } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName } from '@/lib/file-name';
import { prisma } from '@/lib/prisma';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  if (searchParams.get('backup') === '1') {
    const [users, students, grades, schedules, orders] = await Promise.all([
      prisma.user.findMany({ select: { id: true, iin: true, login: true, role: true, fullName: true } }),
      prisma.student.findMany(),
      prisma.grade.findMany(),
      prisma.schedule.findMany(),
      prisma.order.findMany({ include: { items: true } }),
    ]);
    const backupFileName = buildPortalFileName({
      kind: 'PORTAL_BACKUP',
      ext: 'json',
      date: new Date(),
      includeTime: true,
    });
    return new NextResponse(
      JSON.stringify({ exportedAt: new Date().toISOString(), users, students, grades, schedules, orders }, null, 2),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': buildContentDisposition(backupFileName, 'attachment'),
        },
      }
    );
  }

  const [users, settings, auditLogs, students] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        iin: true,
        login: true,
        email: true,
        phone: true,
        role: true,
        fullName: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.systemSetting.findMany({ orderBy: { key: 'asc' } }),
    prisma.auditLog.findMany({
      include: {
        actor: { select: { fullName: true } },
        approver: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    }),
    prisma.student.findMany({
      include: { user: { select: { fullName: true, iin: true } } },
      orderBy: { user: { fullName: 'asc' } },
    }),
  ]);

  return NextResponse.json({ users, settings, auditLogs, students });
}

const adminActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('UPDATE_SETTING'),
    key: z.string().min(1),
    value: z.string(),
  }),
  z.object({
    kind: z.literal('TOGGLE_USER'),
    userId: z.string().min(1),
    isActive: z.boolean(),
  }),
  z.object({
    kind: z.literal('RESET_PASSWORD'),
    userId: z.string().min(1),
    newPassword: z.string().min(6).default('Etec2026!'),
  }),
  z.object({
    kind: z.literal('CREATE_USER'),
    iin: z.string().regex(/^\d{12}$/),
    login: z.string().min(3),
    email: z.string().email(),
    phone: z.string().optional(),
    fullName: z.string().min(3),
    role: z.enum([
      'ADMIN',
      'DIRECTOR',
      'REGISTRAR',
      'DEPT_HEAD',
      'DISPATCHER',
      'TEACHER',
      'CURATOR',
      'STUDENT',
      'PARENT',
    ]),
    password: z.string().min(6).default('Etec2026!'),
    linkedStudentIin: z.string().optional(),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = adminActionSchema.parse(await req.json());

    if (parsed.kind === 'UPDATE_SETTING') {
      const setting = await prisma.systemSetting.upsert({
        where: { key: parsed.key },
        update: { value: parsed.value },
        create: { key: parsed.key, value: parsed.value },
      });
      return NextResponse.json({ setting });
    }

    if (parsed.kind === 'TOGGLE_USER') {
      const updated = await prisma.user.update({
        where: { id: parsed.userId },
        data: { isActive: parsed.isActive },
        select: { id: true, login: true, fullName: true, isActive: true },
      });
      return NextResponse.json({ user: updated });
    }

    if (parsed.kind === 'RESET_PASSWORD') {
      const target = await prisma.user.findUnique({
        where: { id: parsed.userId },
        select: { id: true, login: true, fullName: true, widgetConfigJson: true },
      });
      if (!target) {
        return NextResponse.json({ error: 'Пользователь не найден' }, { status: 404 });
      }
      const passwordHash = await hashPassword(parsed.newPassword);
      const prevCfg =
        target.widgetConfigJson &&
        typeof target.widgetConfigJson === 'object' &&
        !Array.isArray(target.widgetConfigJson)
          ? (target.widgetConfigJson as Record<string, unknown>)
          : {};
      await prisma.user.update({
        where: { id: target.id },
        data: {
          passwordHash,
          pinHash: null,
          isActive: true,
          widgetConfigJson: { ...prevCfg, mustChangePassword: true },
        },
      });
      return NextResponse.json({
        ok: true,
        login: target.login,
        fullName: target.fullName,
      });
    }

    const passwordHash = await hashPassword(parsed.password);
    const newUser = await prisma.user.create({
      data: {
        iin: parsed.iin,
        login: parsed.login,
        email: parsed.email.toLowerCase(),
        phone: parsed.phone || null,
        fullName: parsed.fullName,
        role: parsed.role as UserRole,
        passwordHash,
      },
    });

    if (parsed.role === 'PARENT' && parsed.linkedStudentIin) {
      const stUser = await prisma.user.findUnique({
        where: { iin: parsed.linkedStudentIin.trim() },
        include: { studentProfile: true },
      });
      if (stUser?.studentProfile) {
        await prisma.parentStudentLink.create({
          data: {
            parentUserId: newUser.id,
            studentId: stUser.studentProfile.id,
            relation: 'Родитель / Законный представитель',
          },
        });
      }
    }

    return NextResponse.json({ user: newUser }, { status: 201 });
  } catch (err) {
    console.error('[Admin POST]', err);
    return NextResponse.json(
      { error: 'Ошибка выполнения административного действия' },
      { status: 400 }
    );
  }
}
