'use client';

import { UserRole } from '@prisma/client';
import {
  AlertTriangle,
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
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Dictionary } from '@/lib/i18n';
import { getGroupedNavForRole, NavIconKey } from '@/lib/navigation';
import { SidebarAlertsMap } from '@/lib/sidebar-alerts';
import { AppLocale, cn } from '@/lib/utils';

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  AlertTriangle,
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
  sidebarAlerts = {},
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
  sidebarAlerts?: SidebarAlertsMap;
  locale: AppLocale;
  dict: Dictionary;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [switchingRole, setSwitchingRole] = React.useState(false);

  const groupedNav = React.useMemo(
    () => getGroupedNavForRole(user.role, dict, locale),
    [user.role, dict, locale]
  );

  const flatNav = React.useMemo(
    () => groupedNav.flatMap((g) => g.items),
    [groupedNav]
  );

  const initials = React.useMemo(() => {
    const parts = user.fullName.trim().split(/\s+/);
    return parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
  }, [user.fullName]);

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
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      {/* Minimalist Translucent Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between px-4 lg:px-6 gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 transition"
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link href="/dashboard" className="group flex items-center gap-3 min-w-0">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm transition-transform group-hover:scale-[1.03]">
                <GraduationCap className="h-5 w-5" />
                <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-etec-500 ring-2 ring-white" />
              </div>
              <div className="hidden sm:block truncate">
                <p className="font-display text-sm font-extrabold tracking-tight text-slate-900 leading-tight truncate">
                  ETEC <span className="text-etec-600">Platonus</span>
                </p>
                <p className="text-[11px] font-medium text-slate-400 truncate">
                  {dict.brand.collegeShort} • {dict.brand.city}
                </p>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Restrained Minimalist Role Switcher */}
            {user.availableRoles.length > 1 && (
              <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 py-1.5 transition hover:border-slate-300">
                <span className="h-2 w-2 rounded-full bg-etec-500 shrink-0" />
                <RefreshCw
                  className={cn(
                    'h-3 w-3 text-slate-400 shrink-0',
                    switchingRole && 'animate-spin text-etec-600'
                  )}
                />
                <select
                  aria-label="Переключить роль"
                  value={user.role}
                  disabled={switchingRole}
                  onChange={(e) => handleRoleSwitch(e.target.value as UserRole)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer pr-1"
                >
                  {user.availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {dict.roles[r]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <Link
              href="/sitemap"
              title={dict.nav.sitemap}
              className={cn(
                'hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition',
                pathname === '/sitemap'
                  ? 'border-slate-300 bg-slate-100 text-slate-900 font-semibold'
                  : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              )}
            >
              <MapIcon className="h-4 w-4" />
              <span className="hidden xl:inline">{dict.nav.sitemap}</span>
            </Link>

            <Link
              href="/mail"
              title={dict.nav.mail}
              className={cn(
                'relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition',
                pathname === '/mail'
                  ? 'border-slate-300 bg-slate-100 text-slate-900'
                  : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              )}
            >
              <Mail className="h-4 w-4" />
              {unreadMailCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-etec-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                  {unreadMailCount > 99 ? '99+' : unreadMailCount}
                </span>
              )}
            </Link>

            <LanguageSwitcher currentLocale={locale} compact className="hidden sm:inline-flex" />

            <div className="hidden lg:flex items-center gap-2.5 pl-2 ml-1 border-l border-slate-200/80">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                {initials}
              </div>
              <div className="text-left leading-tight">
                <p className="text-xs font-semibold text-slate-900 max-w-[155px] truncate">
                  {user.fullName}
                </p>
                <p className="text-[11px] text-slate-500 font-medium">
                  {dict.roles[user.role]}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-red-200 hover:bg-red-50/80 hover:text-red-700"
              title={dict.nav.logout}
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{dict.nav.logout}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="mx-auto flex w-full max-w-[1400px] flex-1 gap-7 px-4 lg:px-6 py-6 pb-24 lg:pb-10">
        {/* Minimalist Grouped Sidebar (no heavy orange fills) */}
        <aside className="hidden lg:block w-60 shrink-0">
          <div className="sticky top-22 max-h-[calc(100vh-6.5rem)] overflow-y-auto pr-1 space-y-5">
            {groupedNav.map((group) => (
              <div key={group.key} className="space-y-1">
                <p className="px-3 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-400">
                  {group.title}
                </p>
                {group.items.map((item) => {
                  const Icon = ICON_MAP[item.icon];
                  const active =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const alert = sidebarAlerts[item.href];
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={alert ? `${item.label} — ${alert.label}` : item.label}
                      className={cn(
                        'relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] transition-all duration-150',
                        active
                          ? 'bg-white text-slate-900 font-semibold shadow-[0_1px_3px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/80'
                          : 'text-slate-600 font-medium hover:bg-slate-200/50 hover:text-slate-900'
                      )}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-r-full bg-etec-600" />
                      )}
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0 transition-colors',
                          active ? 'text-etec-600' : 'text-slate-400'
                        )}
                      />
                      <span className="truncate flex-1">{item.label}</span>
                      {alert && (
                        <span
                          title={alert.label}
                          aria-label={alert.label}
                          className={cn(
                            'ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black leading-none',
                            alert.urgent
                              ? 'bg-red-500/15 text-red-600 ring-1 ring-red-400/50'
                              : 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-400/50'
                          )}
                        >
                          !
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}

            <div className="px-3 pt-3 border-t border-slate-200/70">
              <p className="text-[11px] font-medium text-slate-400">ИИН: {user.iin}</p>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-72 bg-white p-4 shadow-2xl overflow-y-auto space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">
                    {initials}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900 leading-tight">
                      {user.fullName}
                    </p>
                    <p className="text-xs text-slate-500 font-medium">
                      {dict.roles[user.role]}
                    </p>
                  </div>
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
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Переключить роль
                  </p>
                  <select
                    value={user.role}
                    onChange={(e) => {
                      setMobileMenuOpen(false);
                      handleRoleSwitch(e.target.value as UserRole);
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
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
                      const alert = sidebarAlerts[item.href];
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          title={alert ? `${item.label} — ${alert.label}` : item.label}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm',
                            active
                              ? 'bg-slate-100 text-slate-900 font-semibold'
                              : 'text-slate-600 font-medium hover:bg-slate-50'
                          )}
                        >
                          {active && (
                            <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-r-full bg-etec-600" />
                          )}
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0',
                              active ? 'text-etec-600' : 'text-slate-400'
                            )}
                          />
                          <span className="truncate flex-1">{item.label}</span>
                          {alert && (
                            <span
                              title={alert.label}
                              className={cn(
                                'ml-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black leading-none',
                                alert.urgent
                                  ? 'bg-red-500/15 text-red-600 ring-1 ring-red-400/50'
                                  : 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-400/50'
                              )}
                            >
                              !
                            </span>
                          )}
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
        <main className="min-w-0 flex-1 animate-fade-up">{children}</main>
      </div>

      {/* Minimalist Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200/80 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-5 h-16 px-1">
          {flatNav
            .filter((i) => i.href !== '/sitemap')
            .slice(0, 5)
            .map((item) => {
              const Icon = ICON_MAP[item.icon];
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              const alert = sidebarAlerts[item.href];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'relative flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors',
                    active ? 'text-etec-600' : 'text-slate-400 hover:text-slate-700'
                  )}
                >
                  <div className="relative">
                    <Icon className="h-5 w-5" />
                    {alert && (
                      <span
                        className={cn(
                          'absolute -right-2 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-black text-white',
                          alert.urgent ? 'bg-red-500' : 'bg-amber-500'
                        )}
                      >
                        !
                      </span>
                    )}
                  </div>
                  <span className="truncate max-w-[64px]">{item.mobileLabel}</span>
                </Link>
              );
            })}
        </div>
      </nav>
    </div>
  );
}
