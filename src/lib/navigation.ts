import { UserRole } from '@prisma/client';
import { Dictionary } from './i18n';
import { AppLocale } from './utils';

export type NavGroupKey =
  | 'overview'
  | 'academic'
  | 'statements'
  | 'contingent'
  | 'services'
  | 'system';

export type NavIconKey =
  | 'AlertTriangle'
  | 'LayoutDashboard'
  | 'CalendarDays'
  | 'CalendarRange'
  | 'ClipboardCheck'
  | 'Clock'
  | 'FileSpreadsheet'
  | 'Award'
  | 'BookOpen'
  | 'FileText'
  | 'LockOpen'
  | 'Users'
  | 'UserPlus'
  | 'ScrollText'
  | 'Layers'
  | 'Wallet'
  | 'Inbox'
  | 'Mail'
  | 'Library'
  | 'Calculator'
  | 'Map'
  | 'FileCheck'
  | 'Settings'
  | 'KeyRound'
  | 'Table2';

export interface NavVisibilityContext {
  /** For TEACHER: true if teacher is curator of at least 1 group */
  hasCuratedGroups?: boolean;
  /** For STUDENT / PARENT: true if student (or active child) is on PAID funding */
  isPaidStudent?: boolean;
}

export interface NavItemConfig {
  href: string;
  group: NavGroupKey;
  labelKey: keyof Omit<Dictionary['nav'], 'groups' | 'logout'>;
  shortLabel?: (locale: AppLocale) => string;
  description: string;
  icon: NavIconKey;
  roles: UserRole[];
  requiresCurator?: boolean;
  requiresPaidStudent?: boolean;
}

export const ALL_ROLES: UserRole[] = [
  'ADMIN',
  'DIRECTOR',
  'REGISTRAR',
  'DEPT_HEAD',
  'DISPATCHER',
  'TEACHER',
  'CURATOR',
  'STUDENT',
  'PARENT',
];

/**
 * Exact etecSpace role-based navigation matrix (TZ v1.0, Section 4, pp. 6–7).
 * Removed globally: /sitemap, /library, /applicants, /curator, /reports, /security (moved to Profile menu).
 */
export const NAV_ITEMS: NavItemConfig[] = [
  // Overview
  {
    href: '/dashboard',
    group: 'overview',
    labelKey: 'dashboard',
    description: 'Стартовая панель и оперативные показатели',
    icon: 'LayoutDashboard',
    roles: ALL_ROLES,
  },

  // Academic Process
  {
    href: '/schedule',
    group: 'academic',
    labelKey: 'schedule',
    description: 'Расписание занятий, замены и расписание экзаменов',
    icon: 'CalendarDays',
    roles: ['DIRECTOR', 'DISPATCHER', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT', 'ADMIN'],
  },
  {
    href: '/academic-calendar',
    group: 'academic',
    labelKey: 'academicCalendar',
    shortLabel: () => 'Календарь',
    description: 'График семестров, рубежных контролей, сессий и каникул',
    icon: 'CalendarRange',
    roles: ['DISPATCHER', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT', 'ADMIN'],
  },
  {
    href: '/journal',
    group: 'academic',
    labelKey: 'journal',
    shortLabel: (l) => (l === 'en' ? 'Grades' : 'Журнал'),
    description: '100-балльный журнал ТиПО РК и посещаемость',
    icon: 'ClipboardCheck',
    roles: ['DIRECTOR', 'DISPATCHER', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT', 'ADMIN'],
  },
  {
    href: '/classroom',
    group: 'academic',
    labelKey: 'classroom',
    shortLabel: (l) => (l === 'kk' ? 'ОӘК' : l === 'en' ? 'UMK' : 'УМКД'),
    description: 'Учебно-методические комплексы дисциплин (силлабусы, КТП, конспекты)',
    icon: 'BookOpen',
    roles: ['DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'ADMIN'],
  },
  {
    href: '/assignments',
    group: 'academic',
    labelKey: 'assignments',
    description: 'Задания по дисциплинам, сдача и проверка работ',
    icon: 'FileText',
    roles: ['TEACHER', 'CURATOR', 'STUDENT', 'ADMIN'],
  },
  {
    href: '/unlock-requests',
    group: 'academic',
    labelKey: 'unlockRequests',
    shortLabel: () => 'Разблок.',
    description: 'Заявки на разблокировку оценок после 48 ч (Grade-Lock)',
    icon: 'LockOpen',
    roles: ['DEPT_HEAD', 'DISPATCHER', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/rup',
    group: 'academic',
    labelKey: 'rup',
    shortLabel: () => 'Тарификация',
    description: 'Тарификация педагогов, распределение часов и РУП',
    icon: 'Layers',
    roles: ['DIRECTOR', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/workload-audit',
    group: 'academic',
    labelKey: 'workloadAudit',
    shortLabel: () => 'Вычитка',
    description: 'Фактическая вычитка часов преподавателей по расписанию (день, неделя, месяц)',
    icon: 'Clock',
    roles: ['DISPATCHER', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/staff-hours',
    group: 'academic',
    labelKey: 'staffHours',
    shortLabel: () => 'Часы',
    description: 'Управление часами сотрудников, передача часов и неизменяемая электронная история',
    icon: 'Clock',
    roles: ['DISPATCHER', 'DIRECTOR', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'ADMIN'],
  },

  // Statements & Finance
  {
    href: '/statements',
    group: 'statements',
    labelKey: 'statements',
    shortLabel: () => 'Ведомости',
    description: 'Зачётные, экзаменационные, индивидуальные ведомости и ведомость учёта часов',
    icon: 'FileSpreadsheet',
    roles: ['DIRECTOR', 'REGISTRAR', 'DISPATCHER', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/summary-statements',
    group: 'statements',
    labelKey: 'summaryStatements',
    shortLabel: () => 'Сводные',
    description: 'Сводные ведомости групп с цветовой индикацией стипендии',
    icon: 'Table2',
    roles: ['DIRECTOR', 'ADMIN'],
  },
  {
    href: '/stipend',
    group: 'statements',
    labelKey: 'stipend',
    shortLabel: () => 'Стипендия',
    description: 'Назначение стипендии по ПП РК № 116: готовность групп, фиксация и выгрузка приказов',
    icon: 'Award',
    roles: ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR'],
  },
  {
    href: '/finance',
    group: 'statements',
    labelKey: 'finance',
    shortLabel: () => 'Оплата',
    description: 'Оплата обучения, поступления и контроль задолженностей',
    icon: 'Wallet',
    roles: ['DIRECTOR', 'REGISTRAR', 'DISPATCHER', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'STUDENT', 'PARENT', 'ADMIN'],
    requiresCurator: true,
    requiresPaidStudent: true,
  },
  {
    href: '/academic-debts',
    group: 'statements',
    labelKey: 'academicDebts',
    shortLabel: () => 'Долги',
    description: 'Реестр академических задолженностей: экзамены, РК1/РК2, недопуски',
    icon: 'AlertTriangle',
    roles: ['DIRECTOR', 'REGISTRAR', 'DISPATCHER', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/transcript',
    group: 'statements',
    labelKey: 'transcript',
    description: 'Академический транскрипт, кредиты и средний GPA',
    icon: 'Award',
    roles: ['REGISTRAR', 'STUDENT', 'PARENT', 'ADMIN'],
  },
  {
    href: '/gpa-calculator',
    group: 'statements',
    labelKey: 'gpaCalculator',
    shortLabel: () => 'GPA',
    description: 'Калькулятор целевого GPA по 100-балльной шкале ТиПО РК',
    icon: 'Calculator',
    roles: ['STUDENT', 'ADMIN'],
  },

  // Contingent
  {
    href: '/registrar',
    group: 'contingent',
    labelKey: 'registrar',
    shortLabel: () => 'Контингент',
    description: 'База контингента обучающихся, отделения, группы и импорт НОБД',
    icon: 'Users',
    roles: ['DIRECTOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'],
  },
  {
    href: '/orders',
    group: 'contingent',
    labelKey: 'orders',
    shortLabel: () => 'Приказы',
    description: 'Приказы по движению контингента (перевод, академ. отпуск, отчисление)',
    icon: 'ScrollText',
    roles: ['REGISTRAR', 'ADMIN'],
  },

  // Services & Communications
  {
    href: '/services',
    group: 'services',
    labelKey: 'services',
    shortLabel: () => 'Справки',
    description: 'Справки и выписки (ЦОО): заказ и выдача документов с QR-кодом',
    icon: 'Inbox',
    roles: ['REGISTRAR', 'STUDENT', 'ADMIN'],
  },
  {
    href: '/mail',
    group: 'services',
    labelKey: 'mail',
    shortLabel: () => 'Почта',
    description: 'Внутренняя почта и объявления колледжа',
    icon: 'Mail',
    roles: ALL_ROLES,
  },

  // System (Admin only)
  {
    href: '/admin',
    group: 'system',
    labelKey: 'admin',
    description: 'Пользователи, системные настройки и журнал аудита',
    icon: 'Settings',
    roles: ['ADMIN'],
  },
];

export const NAV_GROUP_ORDER: NavGroupKey[] = [
  'overview',
  'academic',
  'statements',
  'contingent',
  'services',
  'system',
];

function isItemVisible(item: NavItemConfig, role: UserRole, ctx: NavVisibilityContext): boolean {
  if (!item.roles.includes(role)) return false;
  if (
    item.requiresCurator &&
    (role === 'TEACHER' || role === 'CURATOR' || role === 'DISPATCHER' || role === 'DEPT_HEAD')
  ) {
    if (ctx.hasCuratedGroups === false) return false;
  }
  if (item.requiresPaidStudent && (role === 'STUDENT' || role === 'PARENT')) {
    if (ctx.isPaidStudent === false) return false;
  }
  return true;
}

export function getGroupedNavForRole(
  role: UserRole,
  dict: Dictionary,
  locale: AppLocale,
  ctx: NavVisibilityContext = {}
) {
  const allowed = NAV_ITEMS.filter((item) => isItemVisible(item, role, ctx));
  return NAV_GROUP_ORDER.map((groupKey) => ({
    key: groupKey,
    title: dict.nav.groups[groupKey],
    items: allowed
      .filter((i) => i.group === groupKey)
      .map((i) => ({
        ...i,
        label: dict.nav[i.labelKey],
        mobileLabel: i.shortLabel ? i.shortLabel(locale) : dict.nav[i.labelKey],
      })),
  })).filter((g) => g.items.length > 0);
}

/**
 * Server-side route permission check: hidden menu items cannot be opened by direct URL either.
 * `/security` is always allowed (accessible from Profile menu).
 */
export function isPathAllowedForRole(
  pathname: string,
  role: UserRole,
  ctx: NavVisibilityContext = {}
): boolean {
  const clean = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/dashboard' || clean === '/security' || clean === '/profile') return true;
  if (role === 'ADMIN') return true;

  // Globally removed legacy routes
  if (
    clean === '/sitemap' ||
    clean === '/library' ||
    clean === '/applicants' ||
    clean === '/curator' ||
    clean === '/reports'
  ) {
    return false;
  }

  const matched = NAV_ITEMS.find(
    (item) => clean === item.href || clean.startsWith(`${item.href}/`)
  );
  if (!matched) return true;
  return isItemVisible(matched, role, ctx);
}
