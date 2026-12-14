import { redirect } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { prisma } from '@/lib/prisma';
import { getSidebarAlertsForUser } from '@/lib/sidebar-alerts';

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

  const [unreadMailCount, sidebarAlerts] = await Promise.all([
    prisma.mailMessage.count({
      where: {
        status: 'SENT',
        isRead: false,
        OR: [
          { recipientId: user.id },
          { recipientRole: user.role },
          ...(user.studentProfile
            ? [{ recipientGroupId: user.studentProfile.groupId }]
            : []),
        ],
      },
    }),
    getSidebarAlertsForUser(user),
  ]);

  return (
    <AppShell
      user={{
        id: user.id,
        fullName: user.fullName,
        role: user.role,
        availableRoles: user.availableRoles,
        iin: user.iin,
        login: user.login,
      }}
      unreadMailCount={unreadMailCount}
      sidebarAlerts={sidebarAlerts}
      locale={locale}
      dict={dict}
    >
      {children}
    </AppShell>
  );
}
