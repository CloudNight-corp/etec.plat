'use client';

import { UserRole } from '@prisma/client';
import {
  Award,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LockOpen,
  LogOut,
  Menu,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { NotificationBell } from '@/components/notification-bell';
import { Badge } from '@/components/ui/badge';
import { Dictionary } from '@/lib/i18n';
import { AppLocale, cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

export function AppShell({
  user,
  locale,
  dict,
  children,
}: {
  user: {
    id: string;
    fullName: string;
    role: UserRole;
    iin: string;
    login: string;
  };
  locale: AppLocale;
  dict: Dictionary;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const staffNotificationRoles: UserRole[] = [
    'TEACHER',
    'CURATOR',
    'DEPT_HEAD',
    'REGISTRAR',
  ];
  const showNotifications = staffNotificationRoles.includes(user.role);

  const navItems: NavItem[] = [
    {
      href: '/dashboard',
      label: dict.nav.dashboard,
      icon: LayoutDashboard,
      roles: ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT'],
    },
    {
      href: '/schedule',
      label: dict.nav.schedule,
      icon: CalendarDays,
      roles: ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT'],
    },
    {
      href: '/journal',
      label: dict.nav.journal,
      shortLabel: locale === 'en' ? 'Grades' : 'Журнал',
      icon: ClipboardCheck,
      roles: ['ADMIN', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT'],
    },
    {
      href: '/transcript',
      label: dict.nav.transcript,
      shortLabel: dict.nav.transcript,
      icon: Award,
      roles: ['STUDENT', 'PARENT', 'REGISTRAR', 'DEPT_HEAD'],
    },
    {
      href: '/classroom',
      label: dict.nav.classroom,
      shortLabel: locale === 'kk' ? 'ОӘК' : locale === 'en' ? 'UMK' : 'УМК',
      icon: BookOpen,
      roles: ['TEACHER', 'STUDENT', 'DEPT_HEAD'],
    },
    {
      href: '/assignments',
      label: dict.nav.assignments,
      icon: FileText,
      roles: ['TEACHER', 'STUDENT'],
    },
    {
      href: '/unlock-requests',
      label: dict.nav.unlockRequests,
      icon: LockOpen,
      roles: ['TEACHER', 'DEPT_HEAD', 'ADMIN'],
    },
    {
      href: '/curator',
      label: dict.nav.curatorPanel,
      icon: Users,
      roles: ['CURATOR', 'DEPT_HEAD', 'ADMIN'],
    },
    {
      href: '/registrar',
      label: dict.nav.registrar,
      icon: Users,
      roles: ['REGISTRAR', 'ADMIN'],
    },
    {
      href: '/orders',
      label: dict.nav.orders,
      icon: FileSpreadsheet,
      roles: ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'],
    },
    {
      href: '/rup',
      label: dict.nav.rup,
      icon: BookOpen,
      roles: ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'],
    },
    {
      href: '/reports',
      label: dict.nav.reports,
      icon: FileText,
      roles: ['REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'STUDENT', 'ADMIN'],
    },
    {
      href: '/admin',
      label: dict.nav.admin,
      icon: Settings,
      roles: ['ADMIN'],
    },
    {
      href: '/security',
      label: dict.nav.security,
      icon: KeyRound,
      roles: ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT'],
    },
  ];

  const allowedNav = navItems.filter((item) => item.roles.includes(user.role));

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDFB]">
      {/* Top Academic Header */}
      <header className="sticky top-0 z-30 border-b border-etec-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-etec-50"
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-etec-600 text-white shadow-sm">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div className="hidden sm:block">
                <p className="text-sm font-extrabold text-slate-900 leading-tight">
                  {dict.brand.systemName}
                </p>
                <p className="text-[11px] font-medium text-etec-700">
                  {dict.brand.collegeShort} • {dict.brand.city}
                </p>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <LanguageSwitcher currentLocale={locale} compact className="hidden sm:inline-flex" />

            {showNotifications && <NotificationBell dict={dict} />}

            <div className="hidden md:flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5">
              <Shield className="h-4 w-4 text-etec-600" />
              <div className="text-right leading-tight">
                <p className="text-xs font-bold text-slate-900">{user.fullName}</p>
                <p className="text-[11px] text-etec-700 font-semibold">
                  {dict.roles[user.role]}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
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
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0">
          <div className="sticky top-22 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm space-y-1">
            <div className="px-3 py-2 mb-1 border-b border-slate-100">
              <Badge variant="secondary" className="text-[11px]">
                {dict.roles[user.role]}
              </Badge>
              <p className="mt-1.5 text-xs text-slate-500">ИИН: {user.iin}</p>
            </div>
            {allowedNav.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all',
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
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 w-72 bg-white p-4 shadow-2xl overflow-y-auto space-y-3">
              <div className="flex items-center justify-between border-b pb-3">
                <div>
                  <p className="font-bold text-slate-900">{user.fullName}</p>
                  <p className="text-xs text-etec-700 font-semibold">
                    {dict.roles[user.role]}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <LanguageSwitcher currentLocale={locale} className="w-full justify-center" />
              <nav className="space-y-1">
                {allowedNav.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold',
                        active
                          ? 'bg-etec-600 text-white'
                          : 'text-slate-700 hover:bg-etec-50'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        )}

        {/* Active Page Canvas */}
        <main className="min-w-0 flex-1 space-y-6">
          {user.role === 'PARENT' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
              {dict.common.readOnlyParent}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile PWA Bottom Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden">
        <div className="grid grid-cols-4 h-16">
          {allowedNav.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 text-[11px] font-semibold',
                  active ? 'text-etec-600' : 'text-slate-500'
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate px-1 max-w-full">
                  {item.shortLabel ?? item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
