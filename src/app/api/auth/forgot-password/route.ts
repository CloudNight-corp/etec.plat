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

    const smtpConfigured = Boolean(
      process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
    );
    const isProd = process.env.NODE_ENV === 'production';

    if (isProd && !smtpConfigured) {
      return NextResponse.json({
        ok: true,
        smtpConfigured: false,
        message:
          'Автоматическая отправка писем (SMTP) на портале не подключена. Для сброса пароля обратитесь к администратору (суперадминка → «Сбросить пароль») или в офис-регистратор.',
      });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    const genericMessage =
      'Если указанный Email зарегистрирован в системе, ссылка для сброса пароля отправлена (действует 15 минут).';

    if (!user || !user.isActive) {
      return NextResponse.json({
        ok: true,
        smtpConfigured,
        message: genericMessage,
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    const siteUrl = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.APP_URL ||
      'https://portal.etecedu.kz'
    ).replace(/\/+$/, '');
    const resetUrl = `${siteUrl}/reset-password?token=${rawToken}`;
    const mailResult = await sendPasswordResetEmail(
      user.email,
      user.fullName,
      resetUrl
    );

    return NextResponse.json({
      ok: true,
      smtpConfigured,
      message: genericMessage,
      ...(isProd ? {} : { devPreviewUrl: mailResult.devPreviewUrl }),
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Введите корректный Email' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Ошибка сброса пароля' }, { status: 500 });
  }
}
