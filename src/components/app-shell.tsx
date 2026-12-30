'use client';

import { UserRole } from '@prisma/client';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calculator,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileCheck,
  FileSpreadsheet,
  FileText,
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
  ScrollText,
  Search,
  Settings,
  Table2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
import { ForcePasswordModal } from '@/components/force-password-modal';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Dictionary } from '@/lib/i18n';
import {
  getGroupedNavForRole,
  NavIconKey,
  NavVisibilityContext,
} from '@/lib/navigation';
import { SidebarAlertsMap } from '@/lib/sidebar-alerts';
import { AppLocale, cn } from '@/lib/utils';

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  AlertTriangle,
  LayoutDashboard,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  Clock,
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
  Table2,
};

export interface ParentChildOption {
  studentId: string;
  fullName: string;
  groupName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
}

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
  navContext = {},
  parentChildren = [],
  activeChildId = null,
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
    login: string;
    positionLabel?: string | null;
    isCurator?: boolean;
    mustChangePassword?: boolean;
  };
  navContext?: NavVisibilityContext;
  parentChildren?: ParentChildOption[];
  activeChildId?: string | null;
  unreadMailCount?: number;
  sidebarAlerts?: SidebarAlertsMap;
  locale: AppLocale;
  dict: Dictionary;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [switchingChild, setSwitchingChild] = React.useState(false);
  const [passwordDismissed, setPasswordDismissed] = React.useState(false);

  const searchRef = React.useRef<HTMLDivElement>(null);
  const profileRef = React.useRef<HTMLDivElement>(null);

  const groupedNav = React.useMemo(
    () => getGroupedNavForRole(user.role, dict, locale, navContext),
    [user.role, dict, locale, navContext]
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
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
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

  const roleSubtitle =
    user.role === 'TEACHER' && user.isCurator
      ? 'Преподаватель · Куратор'
      : dict.roles[user.role];

  async function handleChildSwitch(studentId: string) {
    if (!studentId || switchingChild) return;
    setSwitchingChild(true);
    try {
      const res = await fetch('/api/parent/select-child', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setSwitchingChild(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F5F8] text-[#182840]">
      {/* Clean White Institutional Top Header (no blue bar per user request) */}
      <header className="sticky top-0 z-30 h-[60px] bg-white text-[#182840] border-b border-slate-200/90">
        <div className="flex h-full items-center justify-between px-4 lg:px-5 gap-3">
          {/* Left: Mobile Menu + Official etecSpace Logo */}
          <div className="flex items-center gap-3 min-w-0 lg:w-[240px] shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-md border border-slate-200 bg-slate-50 p-1.5 text-[#182840] hover:bg-slate-100 transition"
              aria-label="Меню"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link href="/dashboard" className="min-w-0">
              <EtecSpaceLogo
                variant="light"
                size="sm"
                subtitle={`${dict.brand.collegeShort} · г. Алматы`}
              />
            </Link>
          </div>

          {/* Center: Global Search Bar */}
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
                placeholder="Поиск раздела..."
                className="h-9 w-full rounded-md border border-slate-200 bg-[#F7F9FC] pl-9 pr-3 text-xs text-[#182840] placeholder:text-slate-400 focus:outline-none focus:border-[#182840]/30 focus:bg-white transition"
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
                      <span className="text-[10px] font-medium text-[#EA580C] shrink-0">
                        Открыть
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Parent Multi-Child Switcher, Lang, Mail, Profile Menu (PIN/Biometrics + Logout) */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
            {user.role === 'PARENT' && parentChildren.length > 1 && (
              <select
                aria-label="Выбор ребёнка"
                value={activeChildId || ''}
                disabled={switchingChild}
                onChange={(e) => void handleChildSwitch(e.target.value)}
                className="h-8 rounded-md border border-slate-200 bg-[#F7F9FC] px-2.5 text-xs font-semibold text-[#182840] focus:outline-none focus:border-[#EA580C]"
              >
                {parentChildren.map((ch) => (
                  <option key={ch.studentId} value={ch.studentId}>
                    {formatShortName(ch.fullName)} ({ch.groupName})
                  </option>
                ))}
              </select>
            )}

            <LanguageSwitcher
              currentLocale={locale}
              compact
              className="hidden sm:inline-flex"
            />

            <Link
              href="/mail"
              title={dict.nav.mail}
              className={cn(
                'relative inline-flex h-8 w-8 items-center justify-center rounded-md border transition',
                pathname === '/mail'
                  ? 'border-[#EA580C]/40 bg-[#FDF2EA] text-[#EA580C]'
                  : 'border-slate-200 bg-[#F7F9FC] text-slate-600 hover:bg-slate-100 hover:text-[#182840]'
              )}
            >
              <Mail className="h-4 w-4" />
              {unreadMailCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#EA580C] ring-2 ring-white" />
              )}
            </Link>

            {/* Profile Menu Trigger (TZ 2.2: Quick PIN/Biometrics moved here) */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex items-center gap-2 rounded-md border border-transparent hover:border-slate-200 hover:bg-[#F7F9FC] px-2 py-1 transition"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#182840] text-[11px] font-bold text-white shrink-0">
                  {initials}
                </div>
                <div className="hidden lg:block text-left leading-tight">
                  <p className="text-xs font-semibold text-[#182840] max-w-[155px] truncate">
                    {shortName}
                  </p>
                  <p className="text-[10px] text-slate-500 max-w-[175px] truncate">
                    {user.positionLabel || roleSubtitle}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-11 z-50 w-60 rounded-lg border border-slate-200 bg-white shadow-xl py-1.5">
                  <div className="px-3.5 py-2 border-b border-slate-100">
                    <p className="text-xs font-bold text-[#182840] truncate">
                      {user.fullName}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{user.positionLabel || roleSubtitle}</p>
                  </div>
                  <Link
                    href="/profile"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-bold text-[#182840] hover:bg-[#F3F5F8] transition"
                  >
                    <Users className="h-3.5 w-3.5 text-[#EA580C]" />
                    Мой профиль
                  </Link>
                  <Link
                    href="/security"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-[#182840] hover:bg-[#F3F5F8] transition"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#EA580C]" />
                    Быстрый вход (PIN / Биометрия)
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-red-600 hover:bg-red-50 transition border-t border-slate-100"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {dict.nav.logout}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Layout: Fixed Left Sidebar + Cool Gray Content Canvas */}
      <div className="flex flex-1 min-h-[calc(100vh-60px)]">
        {/* Wider Left Sidebar (256px) — fixed to viewport so it ALWAYS stays visible when scrolling */}
        <aside className="hidden lg:block fixed top-[60px] left-0 bottom-0 z-20 w-[256px] border-r border-slate-200/90 bg-white overflow-y-auto">
          <div className="px-3 py-4 space-y-5">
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
                        <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#EA580C]" />
                      )}
                      <span className="whitespace-nowrap">{item.label}</span>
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
                    <p className="text-xs text-slate-500">{roleSubtitle}</p>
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
                            <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#EA580C]" />
                          )}
                          <span>{item.label}</span>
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

              <div className="border-t border-slate-100 pt-3 space-y-1">
                <Link
                  href="/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-xs font-bold text-[#EA580C] hover:bg-orange-50"
                >
                  <Users className="h-3.5 w-3.5 text-[#EA580C]" />
                  Мой профиль
                </Link>
                <Link
                  href="/security"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-[#182840] hover:bg-slate-50"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#EA580C]" />
                  Быстрый вход (PIN / Биометрия)
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {dict.nav.logout}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main className="min-w-0 flex-1 lg:ml-[256px] px-4 sm:px-6 lg:px-8 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-10">
          <div className="mx-auto max-w-[1220px] min-w-0">{children}</div>
        </main>
      </div>

      {user.mustChangePassword && !passwordDismissed && (
        <ForcePasswordModal
          fullName={user.fullName}
          login={user.login}
          onCompleted={() => setPasswordDismissed(true)}
        />
      )}

      {/* Mobile Bottom Navigation — configurable per role (Student: Главная, Расписание, Журнал, Транскрипт, Справки) */}
      {(() => {
        const studentBottomHrefs = ['/dashboard', '/schedule', '/journal', '/transcript', '/services'];
        const mobileNavItems =
          user.role === 'STUDENT'
            ? studentBottomHrefs
                .map((href) => flatNav.find((i) => i.href === href))
                .filter((i): i is NonNullable<typeof i> => Boolean(i))
            : flatNav.slice(0, 5);
        return (
          <nav
            className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div
              className="grid min-h-[58px] px-1"
              style={{
                gridTemplateColumns: `repeat(${Math.min(5, Math.max(1, mobileNavItems.length))}, minmax(0, 1fr))`,
              }}
            >
              {mobileNavItems.map((item) => {
                const Icon = ICON_MAP[item.icon];
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                const alert = sidebarAlerts[item.href];
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors',
                      active ? 'text-[#EA580C]' : 'text-slate-400 hover:text-[#182840]'
                    )}
                  >
                    <div className="relative">
                      <Icon className="h-5 w-5" />
                      {alert && (
                        <span className="absolute -right-2 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#EA580C] px-0.5 text-[8px] font-bold text-white">
                          {alert.badgeText && alert.badgeText.length <= 2 ? alert.badgeText : '!'}
                        </span>
                      )}
                    </div>
                    <span className="truncate max-w-[68px]">{item.mobileLabel}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        );
      })()}
    </div>
  );
}
