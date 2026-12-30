import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { formatAuditActorLabel, getDisplayPosition } from '@/lib/person-identity';
import { prisma } from '@/lib/prisma';
import {
  parseSigningRights,
  SIGNING_RIGHTS_SETTING_KEY,
  type SignableDocCategory,
  type SigningRightRecord,
} from '@/lib/signing-rights';

const rightItemSchema = z.object({
  id: z.string().optional(),
  userId: z.string().min(1),
  positionRu: z.string().trim().min(2),
  positionKk: z.string().trim().optional(),
  documentTypes: z.array(
    z.enum([
      'CERTIFICATE_STUDY',
      'CERTIFICATE_MILITARY',
      'CERTIFICATE_SOCIAL',
      'PROFILE_FIO',
      'DUPLICATE_CARD',
    ])
  ),
  orderNumber: z.string().trim().default(''),
  orderDate: z.string().trim().default(''),
  validUntil: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['ADMIN', 'DIRECTOR', 'REGISTRAR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [setting, staff] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: SIGNING_RIGHTS_SETTING_KEY } }),
    prisma.user.findMany({
      where: {
        role: { in: ['ADMIN', 'DIRECTOR', 'REGISTRAR', 'DEPT_HEAD', 'ACCOUNTANT', 'DISPATCHER'] },
        isActive: true,
      },
      select: {
        id: true,
        fullName: true,
        login: true,
        role: true,
        widgetConfigJson: true,
      },
      orderBy: { fullName: 'asc' },
    }),
  ]);

  const rights = parseSigningRights(setting?.value);

  return NextResponse.json({
    rights,
    canEdit: user.role === 'ADMIN' || user.role === 'DIRECTOR',
    staff: staff.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      login: s.login,
      role: s.role,
      positionRu: getDisplayPosition(s.widgetConfigJson, 'ru', true) || '',
      positionKk: getDisplayPosition(s.widgetConfigJson, 'kk', true) || '',
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['ADMIN', 'DIRECTOR'].includes(user.role)) {
    return NextResponse.json({ error: 'Изменять права подписи может только администратор или директор.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const items = z.array(rightItemSchema).parse(body.rights || []);

    const userIds = Array.from(new Set(items.map((i) => i.userId)));
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, fullName: true, role: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    const normalized: SigningRightRecord[] = items
      .filter((i) => userMap.has(i.userId))
      .map((i) => {
        const u = userMap.get(i.userId)!;
        return {
          id: i.id || `sr_${crypto.randomBytes(4).toString('hex')}`,
          userId: u.id,
          fullName: u.fullName,
          positionRu: i.positionRu,
          positionKk: i.positionKk || undefined,
          role: u.role,
          documentTypes: Array.from(new Set(i.documentTypes)) as SignableDocCategory[],
          orderNumber: i.orderNumber,
          orderDate: i.orderDate,
          validUntil: i.validUntil || null,
          isActive: i.isActive,
        };
      });

    await prisma.systemSetting.upsert({
      where: { key: SIGNING_RIGHTS_SETTING_KEY },
      update: { value: JSON.stringify(normalized) },
      create: { key: SIGNING_RIGHTS_SETTING_KEY, value: JSON.stringify(normalized) },
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: `Обновлены права подписи документов (${formatAuditActorLabel(user)}): записей ${normalized.length}`,
        entityType: 'SystemSetting',
        entityId: SIGNING_RIGHTS_SETTING_KEY,
        newValueJson: { count: normalized.length },
      },
    });

    return NextResponse.json({ ok: true, rights: normalized });
  } catch (err) {
    console.error('[SigningRights POST]', err);
    return NextResponse.json({ error: 'Ошибка сохранения прав подписи' }, { status: 400 });
  }
}
