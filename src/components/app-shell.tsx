'use client';

import { UserRole } from '@prisma/client';
import {
  Award,
  BookOpen,
  Calculator,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  FileCheck,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Inbox,
  KeyRound,
  Layers,
  LayoutDashboard,
  Library,
  LockOpen,
  LogOut,
  Mail,
  Map as MapIcon,
  Menu,
  RefreshCw,
  ScrollText,
  Settings,
  Shield,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { NotificationBell } from '@/components/notification-bell';
import { Badge } from '@/components/ui/badge';
import { Dictionary } from '@/lib/i18n';
import { getGroupedNavForRole, NavIconKey } from '@/lib/navigation';
import { AppLocale, cn } from '@/lib/utils';

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  FileSpreadsheet,
  Award,
  BookOpen,
  FileText,
  LockOpen,
  Users,
  UserPlus,
  ScrollText,
  Layers,
  Wallet,
  Inbox,
  Mail,
  Library,
  Calculator,
  Map: MapIcon,
  FileCheck,
  Settings,
  KeyRound,
};

export function AppShell({
  user,
  unreadMailCount = 0,
  locale,
  dict,
  children,
}: {
  user: {
    id: string;
    fullName: string;
    role: UserRole;
    availableRoles: UserRole[];
    iin: string;
    login: string;
  };
  unreadMailCount?: number;
  locale: AppLocale;
  dict: Dictionary;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [switchingRole, setSwitchingRole] = React.useState(false);

  const staffNotificationRoles: UserRole[] = [
    'TEACHER',
    'CURATOR',
    'DEPT_HEAD',
    'REGISTRAR',
    'DISPATCHER',
    'DIRECTOR',
  ];
  const showNotifications = staffNotificationRoles.includes(user.role);

  const groupedNav = React.useMemo(
    () => getGroupedNavForRole(user.role, dict, locale),
    [user.role, dict, locale]
  );

  const flatNav = React.useMemo(
    () => groupedNav.flatMap((g) => g.items),
    [groupedNav]
  );

  async function handleRoleSwitch(nextRole: UserRole) {
    if (nextRole === user.role || switchingRole) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Переключить активную роль на «${dict.roles[nextRole]}»? Система переведёт вас на главную страницу.`
      )
    ) {
      return;
    }
    setSwitchingRole(true);
    try {
      const res = await fetch('/api/auth/switch-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      if (res.ok) {
        router.push('/dashboard');
        router.refresh();
      }
    } finally {
      setSwitchingRole(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDFB]">
      {/* Top Academic Header */}
      <header className="sticky top-0 z-30 border-b border-etec-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-etec-50"
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-etec-600 text-white shadow-sm">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div className="hidden sm:block truncate">
                <p className="text-sm font-extrabold text-slate-900 leading-tight truncate">
                  {dict.brand.systemName}
                </p>
                <p className="text-[11px] font-medium text-etec-700 truncate">
                  {dict.brand.collegeShort} • {dict.brand.city}
                </p>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Platonus-style Role Switcher when user has multiple roles */}
            {user.availableRoles.length > 1 && (
              <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-etec-200 bg-etec-50/70 px-2.5 py-1">
                <RefreshCw
                  className={cn(
                    'h-3.5 w-3.5 text-etec-600 shrink-0',
                    switchingRole && 'animate-spin'
                  )}
                />
                <select
                  aria-label="Переключить роль"
                  value={user.role}
                  disabled={switchingRole}
                  onChange={(e) => handleRoleSwitch(e.target.value as UserRole)}
                  className="bg-transparent text-xs font-bold text-etec-900 focus:outline-none cursor-pointer pr-1"
                >
                  {user.availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {dict.roles[r]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Quick Sitemap shortcut */}
            <Link
              href="/sitemap"
              title={dict.nav.sitemap}
              className={cn(
                'hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition',
                pathname === '/sitemap'
                  ? 'border-etec-500 bg-etec-50 text-etec-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-etec-50'
              )}
            >
              <MapIcon className="h-4 w-4" />
              <span className="hidden xl:inline">{dict.nav.sitemap}</span>
            </Link>

            {/* Quick Internal Mail shortcut */}
            <Link
              href="/mail"
              title={dict.nav.mail}
              className={cn(
                'relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition',
                pathname === '/mail'
                  ? 'border-etec-500 bg-etec-50 text-etec-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-etec-50'
              )}
            >
              <Mail className="h-4 w-4" />
              {unreadMailCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-etec-600 px-1 text-[10px] font-bold text-white">
                  {unreadMailCount > 99 ? '99+' : unreadMailCount}
                </span>
              )}
            </Link>

            <LanguageSwitcher currentLocale={locale} compact className="hidden sm:inline-flex" />

            {showNotifications && <NotificationBell dict={dict} />}

            <div className="hidden lg:flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5">
              <Shield className="h-4 w-4 text-etec-600" />
              <div className="text-right leading-tight">
                <p className="text-xs font-bold text-slate-900 max-w-[160px] truncate">
                  {user.fullName}
                </p>
                <p className="text-[11px] text-etec-700 font-semibold">
                  {dict.roles[user.role]}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              title={dict.nav.logout}
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{dict.nav.logout}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 pb-24 lg:pb-8">
        {/* Desktop Grouped Sidebar (Platonus structure, strictly scoped per role) */}
        <aside className="hidden lg:block w-64 shrink-0">
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-sm space-y-4">
            <div className="px-2.5 py-2 border-b border-slate-100">
              <Badge variant="secondary" className="text-[11px]">
                {dict.roles[user.role]}
              </Badge>
              <p className="mt-1.5 text-xs text-slate-500">ИИН: {user.iin}</p>
            </div>

            {groupedNav.map((group) => (
              <div key={group.key} className="space-y-1">
                <p className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {group.title}
                </p>
                {group.items.map((item) => {
                  const Icon = ICON_MAP[item.icon];
                  const active =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-semibold transition-all',
                        active
                          ? 'bg-etec-600 text-white shadow-sm'
                          : 'text-slate-700 hover:bg-etec-50 hover:text-etec-800'
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </aside>

        {/* Mobile Drawer Overlay */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-72 bg-white p-4 shadow-xl overflow-y-auto space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">{user.fullName}</p>
                  <p className="text-xs text-etec-700 font-semibold">
                    {dict.roles[user.role]}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {user.availableRoles.length > 1 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Переключить роль
                  </p>
                  <select
                    value={user.role}
                    onChange={(e) => {
                      setMobileMenuOpen(false);
                      handleRoleSwitch(e.target.value as UserRole);
                    }}
                    className="w-full rounded-xl border border-etec-200 bg-etec-50 px-3 py-2 text-xs font-bold text-etec-900"
                  >
                    {user.availableRoles.map((r) => (
                      <option key={r} value={r}>
                        {dict.roles[r]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <LanguageSwitcher currentLocale={locale} compact />
              </div>

              <nav className="space-y-4">
                {groupedNav.map((group) => (
                  <div key={group.key} className="space-y-1">
                    <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {group.title}
                    </p>
                    {group.items.map((item) => {
                      const Icon = ICON_MAP[item.icon];
                      const active =
                        pathname === item.href || pathname.startsWith(`${item.href}/`);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold',
                            active
                              ? 'bg-etec-600 text-white'
                              : 'text-slate-700 hover:bg-etec-50'
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Mobile Bottom Quick Nav */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-sm lg:hidden">
        <div className="grid grid-cols-5 h-16 px-1">
          {flatNav
            .filter((i) => i.href !== '/sitemap')
            .slice(0, 5)
            .map((item) => {
              const Icon = ICON_MAP[item.icon];
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 text-[10px] font-semibold',
                    active ? 'text-etec-600' : 'text-slate-500'
                  )}
                >
                  <Icon className="h-5 w-5" />
                  <span className="truncate max-w-[64px]">{item.mobileLabel}</span>
                </Link>
              );
            })}
        </div>
      </nav>
    </div>
  );
}
