import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getCurrentUser,
  hashPassword,
  patchWidgetConfigJson,
  verifyPassword,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(6, 'Пароль должен содержать минимум 6 символов').max(72),
  confirmPassword: z.string().min(6),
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

    // Check against current password
    const sameAsCurrent = await verifyPassword(parsed.newPassword, user.passwordHash);
    if (sameAsCurrent) {
      return NextResponse.json(
        { error: 'Новый пароль не должен совпадать со стартовым (текущим) паролем.' },
        { status: 400 }
      );
    }

    // If changing password voluntarily (not forced first login), require currentPassword
    if (!user.mustChangePassword) {
      if (!parsed.currentPassword) {
        return NextResponse.json(
          { error: 'Укажите текущий пароль.' },
          { status: 400 }
        );
      }
      const validCurrent = await verifyPassword(parsed.currentPassword, user.passwordHash);
      if (!validCurrent) {
        return NextResponse.json(
          { error: 'Текущий пароль указан неверно.' },
          { status: 400 }
        );
      }
    }

    const newHash = await hashPassword(parsed.newPassword);
    const nextWidgetConfig = patchWidgetConfigJson(user.widgetConfigJson, {
      mustChangePassword: false,
      passwordChangedAt: new Date().toISOString(),
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        widgetConfigJson: nextWidgetConfig,
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: user.mustChangePassword ? 'FIRST_LOGIN_PASSWORD_CHANGED' : 'PASSWORD_CHANGED',
        entityType: 'User',
        entityId: user.id,
        newValueJson: { login: user.login },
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
