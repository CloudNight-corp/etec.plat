import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { NOTIFICATION_ELIGIBLE_ROLES } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

const subSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!NOTIFICATION_ELIGIBLE_ROLES.includes(user.role)) {
    return NextResponse.json(
      { error: 'Web Push доступен исключительно ролям TEACHER, CURATOR, DEPT_HEAD и REGISTRAR' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = subSchema.parse(body);

    await prisma.pushSubscription.upsert({
      where: { endpoint: parsed.endpoint },
      update: {
        userId: user.id,
        p256dh: parsed.keys.p256dh,
        auth: parsed.keys.auth,
        userAgent: req.headers.get('user-agent') || null,
      },
      create: {
        userId: user.id,
        endpoint: parsed.endpoint,
        p256dh: parsed.keys.p256dh,
        auth: parsed.keys.auth,
        userAgent: req.headers.get('user-agent') || null,
      },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 });
  }
}
