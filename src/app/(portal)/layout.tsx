import { redirect } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);

  return (
    <AppShell
      user={{
        id: user.id,
        fullName: user.fullName,
        role: user.role,
        iin: user.iin,
        login: user.login,
      }}
      locale={locale}
      dict={dict}
    >
      {children}
    </AppShell>
  );
}
