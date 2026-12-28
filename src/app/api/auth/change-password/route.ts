import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getCurrentUser,
  getSessionVersion,
  hashPassword,
  patchWidgetConfigJson,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';
import { validateNewPassword } from '@/lib/password-policy';
import { prisma } from '@/lib/prisma';

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, 'Пароль должен содержать не менее 8 символов').max(72),
  confirmPassword: z.string().min(8),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Необходима авторизация' }, { status: 401 });
  }

  try {
    const parsed = changePasswordSchema.parse(await req.json());
    if (parsed.newPassword !== parsed.confirmPassword) {
      return NextResponse.json(
        { error: 'Пароли не совпадают. Проверьте ввод.' },
        { status: 400 }
      );
    }

    // Stage 3.2 #3: Strong password policy (8+ chars, letters+digits, no IIN/surname/login/etec, not weak)
    const policy = validateNewPassword(parsed.newPassword, {
      iin: user.iin,
      fullName: user.fullName,
      login: user.login,
    });
    if (!policy.valid) {
      return NextResponse.json({ error: policy.error || 'Пароль не соответствует требованиям.' }, { status: 400 });
    }

    const sameAsCurrent = await verifyPassword(parsed.newPassword, user.passwordHash);
    if (sameAsCurrent) {
      return NextResponse.json(
        { error: 'Новый пароль не должен совпадать с временным (текущим) паролем.' },
        { status: 400 }
      );
    }

    if (!user.mustChangePassword) {
      if (!parsed.currentPassword) {
        return NextResponse.json({ error: 'Укажите текущий пароль.' }, { status: 400 });
      }
      const validCurrent = await verifyPassword(parsed.currentPassword, user.passwordHash);
      if (!validCurrent) {
        return NextResponse.json({ error: 'Текущий пароль указан неверно.' }, { status: 400 });
      }
    }

    const newHash = await hashPassword(parsed.newPassword);
    // Stage 3.2 #5: Bump sessionVersion to immediately invalidate all other active sessions
    const nextSv = getSessionVersion(user.widgetConfigJson) + 1;
    const nextWidgetConfig = patchWidgetConfigJson(user.widgetConfigJson, {
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
      passwordChangedAt: new Date().toISOString(),
      sessionVersion: nextSv,
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        widgetConfigJson: nextWidgetConfig,
      },
    });

    // Issue fresh session cookie with mcp: false and new sessionVersion
    await setSessionCookie({
      userId: user.id,
      role: user.role,
      iin: user.iin,
      login: user.login,
      mcp: false,
      sv: nextSv,
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: user.mustChangePassword ? 'FIRST_LOGIN_PASSWORD_CHANGED' : 'PASSWORD_CHANGED',
        entityType: 'User',
        entityId: user.id,
        newValueJson: { login: user.login, sessionsRevoked: true },
      },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message || 'Некорректные данные' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: 'Ошибка смены пароля' }, { status: 500 });
  }
}
