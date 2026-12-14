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
  Inbox,
  KeyRound,
  Layers,
  LayoutDashboard,
  Library,
  LockOpen,
  Mail,
  Map as MapIcon,
  Menu,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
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

function formatShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  const [last, first, patronymic] = parts;
  const f = first ? `${first[0].toUpperCase()}.` : '';
  const p = patronymic ? ` ${patronymic[0].toUpperCase()}.` : '';
  return `${last} ${f}${p}`.trim();
}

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
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchOpen, setSearchOpen] = React.useState(false);
  const searchRef = React.useRef<HTMLDivElement>(null);

  const groupedNav = React.useMemo(
    () => getGroupedNavForRole(user.role, dict, locale),
    [user.role, dict, locale]
  );

  const flatNav = React.useMemo(
    () => groupedNav.flatMap((g) => g.items),
    [groupedNav]
  );

  const searchResults = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return flatNav.slice(0, 6);
    return flatNav.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q)
    );
  }, [flatNav, searchQuery]);

  React.useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const initials = React.useMemo(() => {
    const parts = user.fullName.trim().split(/\s+/);
    return parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
  }, [user.fullName]);

  const shortName = React.useMemo(() => formatShortName(user.fullName), [user.fullName]);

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
    <div className="min-h-screen flex flex-col bg-[#F3F5F8]">
      {/* etecSpace Institutional Dark Navy Top Header (#182840) */}
      <header className="sticky top-0 z-30 h-14 bg-[#182840] text-white border-b border-white/10">
        <div className="flex h-full items-center justify-between px-4 lg:px-5 gap-3">
          {/* Left: Mobile Menu + etecSpace Brand */}
          <div className="flex items-center gap-3 min-w-0 lg:w-[220px] shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-md border border-white/15 bg-white/5 p-1.5 text-slate-200 hover:bg-white/10 transition"
              aria-label="Меню"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link href="/dashboard" className="min-w-0">
              <EtecSpaceLogo
                variant="dark"
                subtitle={`${dict.brand.collegeShort} · г. Алматы`}
              />
            </Link>
          </div>

          {/* Center: Global System Search Bar */}
          <div ref={searchRef} className="hidden md:block relative flex-1 max-w-md mx-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchResults[0]) {
                    router.push(searchResults[0].href);
                    setSearchOpen(false);
                    setSearchQuery('');
                  } else if (e.key === 'Escape') {
                    setSearchOpen(false);
                  }
                }}
                placeholder="Поиск по системе"
                className="h-9 w-full rounded-md border border-white/10 bg-[#223552] pl-9 pr-3 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/25 focus:bg-[#273D5E] transition"
              />
            </div>

            {searchOpen && (
              <div className="absolute left-0 right-0 top-10 z-50 rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden divide-y divide-slate-100">
                {searchResults.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500 text-center">
                    Разделы не найдены
                  </p>
                ) : (
                  searchResults.slice(0, 7).map((item) => (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => {
                        router.push(item.href);
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-[#F3F5F8] transition flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#182840] truncate">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {item.description}
                        </p>
                      </div>
                      <span className="text-[10px] font-medium text-[#D95B16] shrink-0">
                        Открыть
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Role Switcher (if multi), Lang, Mail, User, Logout */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {user.availableRoles.length > 1 && (
              <div className="hidden xl:flex items-center gap-1.5 rounded-md border border-white/15 bg-[#223552] px-2.5 py-1">
                <RefreshCw
                  className={cn(
                    'h-3 w-3 text-[#F07B3F] shrink-0',
                    switchingRole && 'animate-spin'
                  )}
                />
                <select
                  aria-label="Переключить роль"
                  value={user.role}
                  disabled={switchingRole}
                  onChange={(e) => handleRoleSwitch(e.target.value as UserRole)}
                  className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer pr-1 [&>option]:text-[#182840]"
                >
                  {user.availableRoles.map((r) => (
                    <option key={r} value={r}>
                      {dict.roles[r]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <LanguageSwitcher
              currentLocale={locale}
              variant="dark-inline"
              className="hidden sm:inline-flex"
            />

            <Link
              href="/mail"
              title={dict.nav.mail}
              className={cn(
                'relative inline-flex h-8 w-8 items-center justify-center rounded-md border transition',
                pathname === '/mail'
                  ? 'border-white/25 bg-[#2B4060] text-white'
                  : 'border-white/10 bg-[#223552] text-slate-200 hover:bg-[#2B4060] hover:text-white'
              )}
            >
              <Mail className="h-4 w-4" />
              {unreadMailCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#F07B3F] ring-2 ring-[#182840]" />
              )}
            </Link>

            <div className="hidden lg:flex items-center gap-2.5 pl-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2B4060] text-[11px] font-bold text-white ring-1 ring-white/15">
                {initials}
              </div>
              <div className="text-left leading-tight">
                <p className="text-xs font-semibold text-white max-w-[140px] truncate">
                  {shortName}
                </p>
                <p className="text-[10px] text-slate-300/80 max-w-[140px] truncate">
                  {dict.roles[user.role]}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="text-xs font-medium text-slate-300 hover:text-white transition px-1.5 py-1"
              title={dict.nav.logout}
            >
              {dict.nav.logout}
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout: Flush White Institutional Sidebar + Cool Gray Content Canvas */}
      <div className="flex flex-1 min-h-[calc(100vh-3.5rem)]">
        {/* Crisp White Left Sidebar (Typography-first, matching etecSpace screenshots) */}
        <aside className="hidden lg:flex lg:flex-col w-[236px] shrink-0 border-r border-slate-200/90 bg-white">
          <div className="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto px-3 py-4 space-y-5 flex-1">
            {groupedNav.map((group) => (
              <div key={group.key} className="space-y-0.5">
                <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.07em] text-slate-400">
                  {group.title}
                </p>
                {group.items.map((item) => {
                  const active =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const alert = sidebarAlerts[item.href];
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={alert ? `${item.label} — ${alert.label}` : item.label}
                      className={cn(
                        'relative flex items-center justify-between gap-2 rounded-md px-3 py-2 text-[13px] leading-snug transition-colors',
                        active
                          ? 'bg-[#EEF2F7] text-[#182840] font-semibold'
                          : 'text-[#334155] font-normal hover:bg-slate-100/80 hover:text-[#182840]'
                      )}
                    >
                      {active && (
                        <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#D95B16]" />
                      )}
                      <span className="truncate">{item.label}</span>
                      {alert && (
                        <span
                          title={alert.label}
                          aria-label={alert.label}
                          className={cn(
                            'ml-auto inline-flex shrink-0 items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold leading-none',
                            alert.urgent
                              ? 'bg-[#FDF2EA] text-[#C25314]'
                              : 'bg-slate-100 text-slate-600'
                          )}
                        >
                          {alert.badgeText || '!'}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}

            <div className="px-3 pt-3 border-t border-slate-100">
              <p className="text-[11px] text-slate-400">ИИН: {user.iin}</p>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="fixed inset-0 bg-[#182840]/45 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-72 bg-white p-4 shadow-2xl overflow-y-auto space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#182840] text-xs font-bold text-white">
                    {initials}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#182840] leading-tight">
                      {shortName}
                    </p>
                    <p className="text-xs text-slate-500">{dict.roles[user.role]}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {user.availableRoles.length > 1 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Переключить роль
                  </p>
                  <select
                    value={user.role}
                    onChange={(e) => {
                      setMobileMenuOpen(false);
                      handleRoleSwitch(e.target.value as UserRole);
                    }}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#182840]"
                  >
                    {user.availableRoles.map((r) => (
                      <option key={r} value={r}>
                        {dict.roles[r]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <LanguageSwitcher currentLocale={locale} compact />

              <nav className="space-y-4">
                {groupedNav.map((group) => (
                  <div key={group.key} className="space-y-0.5">
                    <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {group.title}
                    </p>
                    {group.items.map((item) => {
                      const active =
                        pathname === item.href || pathname.startsWith(`${item.href}/`);
                      const alert = sidebarAlerts[item.href];
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'relative flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm',
                            active
                              ? 'bg-[#EEF2F7] text-[#182840] font-semibold'
                              : 'text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          {active && (
                            <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#D95B16]" />
                          )}
                          <span className="truncate">{item.label}</span>
                          {alert && (
                            <span className="ml-auto inline-flex shrink-0 items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold bg-[#FDF2EA] text-[#C25314]">
                              {alert.badgeText || '!'}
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

        {/* Main Workspace Canvas */}
        <main className="min-w-0 flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
          <div className="mx-auto max-w-[1180px] animate-fade-up">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-5 h-15 px-1">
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
                    'relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors',
                    active ? 'text-[#D95B16]' : 'text-slate-400 hover:text-[#182840]'
                  )}
                >
                  <div className="relative">
                    <Icon className="h-4.5 w-4.5" />
                    {alert && (
                      <span className="absolute -right-2 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#D95B16] px-0.5 text-[8px] font-bold text-white">
                        {alert.badgeText && alert.badgeText.length <= 2 ? alert.badgeText : '!'}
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
