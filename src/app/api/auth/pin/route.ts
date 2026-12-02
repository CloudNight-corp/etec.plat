import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getCurrentUser,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const setPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN должен состоять из 4 цифр'),
});

const loginPinSchema = z.object({
  identifier: z.string().trim().min(2),
  pin: z.string().regex(/^\d{4}$/),
});

// Set 4-digit PIN for logged-in PWA user
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json();
    const { pin } = setPinSchema.parse(body);

    const pinHash = await hashPassword(pin);
    await prisma.user.update({
      where: { id: user.id },
      data: { pinHash },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'PIN-код должен состоять ровно из 4 цифр' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: 'Ошибка сохранения PIN' }, { status: 500 });
  }
}

// Quick sign-in using 4-digit PIN in PWA
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { identifier, pin } = loginPinSchema.parse(body);

    const user = await prisma.user.findFirst({
      where: { OR: [{ iin: identifier }, { login: identifier }] },
    });

    if (!user || !user.isActive || !user.pinHash) {
      return NextResponse.json(
        { error: 'Быстрый PIN не настроен или неверные данные' },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(pin, user.pinHash);
    if (!valid) {
      return NextResponse.json({ error: 'Неверный PIN-код' }, { status: 401 });
    }

    await setSessionCookie({
      userId: user.id,
      role: user.role,
      iin: user.iin,
      login: user.login,
    });

    return NextResponse.json({
      user: {
        id: user.id,
        iin: user.iin,
        login: user.login,
        fullName: user.fullName,
        role: user.role,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Некорректный PIN-код' }, { status: 400 });
  }
}
