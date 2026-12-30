import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AppShell, type ParentChildOption } from '@/components/app-shell';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { getDisplayPosition } from '@/lib/person-identity';
import { isPathAllowedForRole, type NavVisibilityContext } from '@/lib/navigation';
import { prisma } from '@/lib/prisma';
import { getSidebarAlertsForUser } from '@/lib/sidebar-alerts';

const ACTIVE_CHILD_COOKIE = 'etec_active_child';

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }
  if (user.mustChangePassword) {
    redirect('/change-password');
  }

  const [locale, hdrs, cookieStore] = await Promise.all([
    getRequestLocale(user.preferredLocale),
    headers(),
    cookies(),
  ]);
  const dict = getDictionary(locale);

  // Determine active child for PARENT (multi-child support per TZ 5.7)
  const parentChildren: ParentChildOption[] =
    user.role === 'PARENT'
      ? user.parentLinks.map((l) => ({
          studentId: l.studentId,
          fullName: l.student.user.fullName,
          groupName: l.student.group.name,
          fundingType: l.student.fundingType,
        }))
      : [];

  const cookieChildId = cookieStore.get(ACTIVE_CHILD_COOKIE)?.value || '';
  const activeChild =
    parentChildren.find((c) => c.studentId === cookieChildId) ?? parentChildren[0] ?? null;

  // Determine dynamic nav visibility (Curator status & Paid funding)
  const curatedGroupsCount = ['TEACHER', 'CURATOR', 'DISPATCHER', 'DEPT_HEAD'].includes(user.role)
    ? await prisma.group.count({ where: { curatorId: user.id } })
    : 0;

  const isPaidStudent =
    user.role === 'STUDENT'
      ? user.studentProfile?.fundingType === 'PAID'
      : user.role === 'PARENT'
      ? activeChild?.fundingType === 'PAID'
      : true;

  const navContext: NavVisibilityContext = {
    hasCuratedGroups: curatedGroupsCount > 0,
    isPaidStudent,
  };

  // Strict server-side route protection (TZ 2.2: hidden menu items cannot open by direct URL)
  const pathname = hdrs.get('x-etec-pathname') || '/dashboard';
  if (!isPathAllowedForRole(pathname, user.role, navContext)) {
    redirect('/dashboard');
  }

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
    getSidebarAlertsForUser(user, navContext),
  ]);

  return (
    <AppShell
      user={{
        id: user.id,
        fullName: user.fullName,
        role: user.role,
        login: user.login,
        positionLabel: getDisplayPosition(user.widgetConfigJson, locale, true),
        isCurator: curatedGroupsCount > 0,
        mustChangePassword: user.mustChangePassword,
      }}
      navContext={navContext}
      parentChildren={parentChildren}
      activeChildId={activeChild?.studentId || null}
      unreadMailCount={unreadMailCount}
      sidebarAlerts={sidebarAlerts}
      locale={locale}
      dict={dict}
    >
      {children}
    </AppShell>
  );
}
