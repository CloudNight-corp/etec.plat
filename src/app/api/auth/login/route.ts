import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const loginSchema = z.object({
  identifier: z.string().trim().min(2),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { identifier, password } = loginSchema.parse(body);

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ iin: identifier }, { login: identifier }],
      },
      include: {
        webauthnCredentials: { select: { id: true } },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Неверный ИИН/логин или пароль' },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { error: 'Учетная запись деактивирована' },
        { status: 403 }
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: 'Неверный ИИН/логин или пароль' },
        { status: 401 }
      );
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
        preferredLocale: user.preferredLocale,
        hasPin: Boolean(user.pinHash),
        hasBiometrics: user.webauthnCredentials.length > 0,
      },
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Заполните ИИН/логин и пароль' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Ошибка авторизации' }, { status: 500 });
  }
}
