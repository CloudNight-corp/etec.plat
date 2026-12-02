import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { sendPasswordResetEmail } from '@/lib/mailer';
import { prisma } from '@/lib/prisma';

const schema = z.object({
  email: z.string().trim().email(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email } = schema.parse(body);

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    // Always respond consistently for security, but include devPreviewUrl in non-SMTP local mode
    if (!user || !user.isActive) {
      return NextResponse.json({
        ok: true,
        message: 'Если Email зарегистрирован, инструкция отправлена (срок действия 15 минут).',
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes per TZ 4.1

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;
    const mailResult = await sendPasswordResetEmail(
      user.email,
      user.fullName,
      resetUrl
    );

    return NextResponse.json({
      ok: true,
      message: 'Одноразовый токен сброса пароля действует 15 минут.',
      devPreviewUrl: mailResult.devPreviewUrl,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Введите корректный Email' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Ошибка сброса пароля' }, { status: 500 });
  }
}
