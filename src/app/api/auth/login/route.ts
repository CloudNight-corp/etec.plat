import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getMustChangePassword,
  getSessionVersion,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  recordFailedLogin,
} from '@/lib/password-policy';
import { prisma } from '@/lib/prisma';

const loginSchema = z.object({
  identifier: z.string().trim().min(2),
  password: z.string().min(1),
});

const UNIFORM_LOGIN_ERROR = 'Неверный логин или пароль';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { identifier, password } = loginSchema.parse(body);

    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'unknown-ip';
    const rateKeys = [`login:${identifier.toLowerCase()}`, `ip:${ip}`];

    // Stage 3.1 #7: 5 failed attempts -> 15 min block per login & per IP
    const rl = checkLoginRateLimit(rateKeys);
    if (rl.blocked) {
      const mins = Math.max(1, Math.ceil(rl.retryAfterSec / 60));
      return NextResponse.json(
        {
          error: `Слишком много неверных попыток входа. Попробуйте снова через ${mins} мин.`,
        },
        { status: 429 }
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ iin: identifier }, { login: { equals: identifier, mode: 'insensitive' } }],
      },
      include: {
        webauthnCredentials: { select: { id: true } },
      },
    });

    if (!user || !user.isActive) {
      recordFailedLogin(rateKeys);
      return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      recordFailedLogin(rateKeys);
      return NextResponse.json({ error: UNIFORM_LOGIN_ERROR }, { status: 401 });
    }

    // Stage 3.1 #4: Temporary password 14-day expiry check
    const mustChangePassword = getMustChangePassword(user.widgetConfigJson);
    if (mustChangePassword && user.widgetConfigJson && typeof user.widgetConfigJson === 'object' && !Array.isArray(user.widgetConfigJson)) {
      const expRaw = (user.widgetConfigJson as Record<string, unknown>).tempPasswordExpiresAt;
      if (typeof expRaw === 'string') {
        const expDate = new Date(expRaw);
        if (!Number.isNaN(expDate.getTime()) && expDate.getTime() < Date.now()) {
          return NextResponse.json(
            { error: 'Срок действия временного пароля (14 дней) истёк. Обратитесь к администратору колледжа.' },
            { status: 403 }
          );
        }
      }
    }

    clearLoginRateLimit(rateKeys);
    const sv = getSessionVersion(user.widgetConfigJson);

    await setSessionCookie({
      userId: user.id,
      role: user.role,
      iin: user.iin,
      login: user.login,
      mcp: mustChangePassword,
      sv,
    });

    return NextResponse.json({
      mustChangePassword,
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
      return NextResponse.json({ error: 'Заполните логин и пароль' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Ошибка авторизации' }, { status: 500 });
  }
}
