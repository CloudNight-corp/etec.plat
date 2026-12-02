import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, LOCALE_COOKIE_NAME } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const schema = z.object({
  locale: z.enum(['ru', 'kk', 'en']),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { locale } = schema.parse(body);

    const cookieStore = await cookies();
    cookieStore.set(LOCALE_COOKIE_NAME, locale, {
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      sameSite: 'lax',
    });

    const user = await getCurrentUser().catch(() => null);
    if (user) {
      await prisma.user.update({
        where: { id: user.id },
        data: { preferredLocale: locale },
      });
    }

    return NextResponse.json({ ok: true, locale });
  } catch {
    return NextResponse.json({ error: 'Invalid locale' }, { status: 400 });
  }
}
