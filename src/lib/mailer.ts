import nodemailer from 'nodemailer';

export interface EmailSendResult {
  deliveredViaSmtp: boolean;
  devPreviewUrl?: string;
}

export async function sendPasswordResetEmail(
  toEmail: string,
  fullName: string,
  resetUrl: string
): Promise<EmailSendResult> {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = process.env.SMTP_FROM || 'ETEC Platonus <noreply@etec.edu.kz>';

  if (!host || !user || !pass) {
    console.info(`[MAILER DEV] Password reset link for ${toEmail}: ${resetUrl}`);
    return {
      deliveredViaSmtp: false,
      devPreviewUrl: resetUrl,
    };
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from,
    to: toEmail,
    subject: 'Сброс пароля — АИС «ETEC Platonus»',
    html: `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #fed7aa; border-radius: 12px; padding: 24px;">
        <h2 style="color: #ea580c; margin-top: 0;">АИС «ETEC Platonus»</h2>
        <p>Здравствуйте, <strong>${fullName}</strong>!</p>
        <p>Вы запросили восстановление пароля. Одноразовая ссылка действительна в течение <strong>15 минут</strong>:</p>
        <p style="margin: 24px 0;">
          <a href="${resetUrl}" style="background: #ea580c; color: #fff; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-weight: 600;">
            Установить новый пароль
          </a>
        </p>
        <p style="color: #64748b; font-size: 13px;">Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо.</p>
      </div>
    `,
  });

  return { deliveredViaSmtp: true };
}
