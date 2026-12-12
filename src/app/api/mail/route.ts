import { MailKind, MailStatus, UserRole } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const CAN_COMPOSE_ROLES: UserRole[] = [
  'ADMIN',
  'DIRECTOR',
  'REGISTRAR',
  'DEPT_HEAD',
  'DISPATCHER',
  'TEACHER',
  'CURATOR',
];

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const canCompose = CAN_COMPOSE_ROLES.includes(user.role);
  const studentGroupId = user.studentProfile?.groupId;

  const [inbox, announcements, sent, drafts, recipients, groups] = await Promise.all([
    prisma.mailMessage.findMany({
      where: {
        status: 'SENT',
        kind: 'MESSAGE',
        OR: [
          { recipientId: user.id },
          { recipientRole: user.role },
          ...(studentGroupId ? [{ recipientGroupId: studentGroupId }] : []),
        ],
      },
      include: {
        sender: { select: { id: true, fullName: true, role: true } },
        recipientGroup: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.mailMessage.findMany({
      where: {
        status: 'SENT',
        kind: 'ANNOUNCEMENT',
        OR: [
          { recipientId: null, recipientRole: null, recipientGroupId: null },
          { recipientRole: user.role },
          { recipientId: user.id },
          ...(studentGroupId ? [{ recipientGroupId: studentGroupId }] : []),
        ],
      },
      include: {
        sender: { select: { id: true, fullName: true, role: true } },
        recipientGroup: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    canCompose
      ? prisma.mailMessage.findMany({
          where: { senderId: user.id, status: 'SENT' },
          include: {
            recipient: { select: { id: true, fullName: true, role: true } },
            recipientGroup: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      : Promise.resolve([]),
    canCompose
      ? prisma.mailMessage.findMany({
          where: { senderId: user.id, status: 'DRAFT' },
          include: {
            recipient: { select: { id: true, fullName: true } },
            recipientGroup: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        })
      : Promise.resolve([]),
    canCompose
      ? prisma.user.findMany({
          where: { isActive: true, id: { not: user.id } },
          select: { id: true, fullName: true, role: true },
          orderBy: { fullName: 'asc' },
          take: 100,
        })
      : Promise.resolve([]),
    canCompose
      ? prisma.group.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    canCompose,
    inbox,
    announcements,
    sent,
    drafts,
    recipients,
    groups,
  });
}

const createMailSchema = z.object({
  kind: z.enum(['ANNOUNCEMENT', 'MESSAGE']).default('MESSAGE'),
  status: z.enum(['SENT', 'DRAFT']).default('SENT'),
  recipientId: z.string().optional(),
  recipientRole: z.nativeEnum(UserRole).optional(),
  recipientGroupId: z.string().optional(),
  subject: z.string().trim().min(2),
  body: z.string().trim().min(2),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!CAN_COMPOSE_ROLES.includes(user.role)) {
    return NextResponse.json(
      { error: 'Отправка писем доступна только сотрудникам (как в Platonus)' },
      { status: 403 }
    );
  }

  try {
    const parsed = createMailSchema.parse(await req.json());
    const msg = await prisma.mailMessage.create({
      data: {
        kind: parsed.kind as MailKind,
        status: parsed.status as MailStatus,
        senderId: user.id,
        recipientId: parsed.recipientId || null,
        recipientRole: parsed.recipientRole || null,
        recipientGroupId: parsed.recipientGroupId || null,
        subject: parsed.subject,
        body: parsed.body,
      },
    });
    return NextResponse.json({ message: msg }, { status: 201 });
  } catch (err) {
    console.error('[Mail POST]', err);
    return NextResponse.json({ error: 'Ошибка отправки сообщения' }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  if (body.action === 'MARK_READ' && body.id) {
    await prisma.mailMessage.update({
      where: { id: String(body.id) },
      data: { isRead: true, readAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  }
  if (body.action === 'SEND_DRAFT' && body.id) {
    await prisma.mailMessage.updateMany({
      where: { id: String(body.id), senderId: user.id, status: 'DRAFT' },
      data: { status: 'SENT' },
    });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!CAN_COMPOSE_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  await prisma.mailMessage.deleteMany({
    where: {
      id,
      OR: [{ senderId: user.id }, { recipientId: user.id }],
    },
  });
  return NextResponse.json({ ok: true });
}
