import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/login-form';
import { getRequestLocale, getSession } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { buildPageMetadata, DEFAULT_SEO_TITLE } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  path: '/login',
  title: DEFAULT_SEO_TITLE,
  useAbsoluteTitle: true,
});

export default async function LoginPage() {
  const session = await getSession();
  if (session) {
    redirect('/dashboard');
  }

  const locale = await getRequestLocale('ru');
  const dict = getDictionary(locale);

  return <LoginForm locale={locale} dict={dict} />;
}
