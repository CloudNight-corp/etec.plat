import nodemailer from 'nodemailer';
import type { AppLocale } from './utils';

/**
 * Block Б-49: «Почтовый сервис SMTP (service@etecedu.kz)» (Stage 5)
 * Reads credentials strictly from process.env (never hardcoded in code or git):
 *   SMTP_HOST=pkz57.hoster.kz
 *   SMTP_PORT=465
 *   SMTP_SECURE=true
 *   SMTP_USER=service@etecedu.kz
 *   SMTP_PASS=...
 *   MAIL_FROM="etecSpace <service@etecedu.kz>"
 * Supports automatic fallback from port 465 (SSL) to 587 (STARTTLS) with strict TLS cert validation.
 */

const AUTO_FOOTER: Record<AppLocale, string> = {
  ru: 'Это письмо отправлено автоматически, отвечать на него не нужно.',
  kk: 'Бұл хат автоматты түрде жіберілді, оған жауап берудің қажеті жоқ.',
  en: 'This email was sent automatically, please do not reply.',
};

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  locale?: AppLocale;
}

export interface SendMailResult {
  ok: boolean;
  error?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

async function trySendWithPort(params: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  const transporter = nodemailer.createTransport({
    host: params.host,
    port: params.port,
    secure: params.secure,
    auth: { user: params.user, pass: params.pass },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  await transporter.sendMail({
    from: params.from,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
}

export async function sendPortalEmail(input: SendMailInput): Promise<SendMailResult> {
  if (!isSmtpConfigured()) {
    return { ok: false, error: 'Почтовый сервер не настроен на сервере.' };
  }

  const host = process.env.SMTP_HOST!.trim();
  const primaryPort = Number(process.env.SMTP_PORT || 465);
  const primarySecure = process.env.SMTP_SECURE !== 'false' && primaryPort === 465;
  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!;
  const from = process.env.MAIL_FROM?.trim() || `etecSpace <${user}>`;
  const locale = input.locale || 'ru';
  const footer = AUTO_FOOTER[locale] || AUTO_FOOTER.ru;

  const fullText = `${input.text}\n\n---\n${footer}`;
  const fullHtml = input.html
    ? `${input.html}<hr style="margin-top:20px;border:none;border-top:1px solid #e2e8f0"/><p style="font-size:11px;color:#64748b">${footer}</p>`
    : undefined;

  try {
    await trySendWithPort({
      host,
      port: primaryPort,
      secure: primarySecure,
      user,
      pass,
      from,
      to: input.to,
      subject: input.subject,
      text: fullText,
      html: fullHtml,
    });
    return { ok: true };
  } catch (err1) {
    // Fallback to port 587 STARTTLS if primary port 465 failed (Stage 5.1 #1)
    if (primaryPort === 465) {
      try {
        await trySendWithPort({
          host,
          port: 587,
          secure: false,
          user,
          pass,
          from,
          to: input.to,
          subject: input.subject,
          text: fullText,
          html: fullHtml,
        });
        return { ok: true };
      } catch (err2) {
        const msg = err2 instanceof Error ? err2.message : 'SMTP error';
        console.error('[SMTP fallback 587 failed]', msg);
        return { ok: false, error: 'Письмо не отправлено, попробуйте позже.' };
      }
    }
    const msg = err1 instanceof Error ? err1.message : 'SMTP error';
    console.error('[SMTP send failed]', msg);
    return { ok: false, error: 'Письмо не отправлено, попробуйте позже.' };
  }
}

export async function sendPasswordResetEmail(
  to: string | null | undefined,
  fullName: string,
  resetUrl: string
): Promise<{ ok: boolean; devPreviewUrl?: string }> {
  if (!to) return { ok: false };
  const res = await sendPortalEmail({
    to,
    subject: 'Сброс пароля — etecSpace (ЕТЭК)',
    text: `Здравствуйте, ${fullName}!\n\nДля сброса пароля в etecSpace перейдите по ссылке (действует 30 минут):\n${resetUrl}\n\nЕсли вы не запрашивали сброс пароля, просто проигнорируйте это письмо.`,
    locale: 'ru',
  });
  return {
    ok: res.ok,
    ...(process.env.NODE_ENV !== 'production' ? { devPreviewUrl: resetUrl } : {}),
  };
}
