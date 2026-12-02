import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/login-form';
import { getRequestLocale, getSession } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';

export default async function LoginPage() {
  const session = await getSession();
  if (session) {
    redirect('/dashboard');
  }

  const locale = await getRequestLocale('ru');
  const dict = getDictionary(locale);

  return <LoginForm locale={locale} dict={dict} />;
}
