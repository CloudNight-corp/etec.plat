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
  | 'KeyRound';

export interface NavItemConfig {
  href: string;
  group: NavGroupKey;
  labelKey: keyof Omit<Dictionary['nav'], 'groups' | 'logout'>;
  shortLabel?: (locale: AppLocale) => string;
  description: string;
  icon: NavIconKey;
  roles: UserRole[];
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
 * Unified etecSpace navigation tree.
 * Strictly strips irrelevant modules per role (e.g. REGISTRAR/DEPT_HEAD/DIRECTOR/DISPATCHER do not see Journal;
 * DISPATCHER only sees Schedule/Substitutions/Exams/Calendar/Mail).
 */
export const NAV_ITEMS: NavItemConfig[] = [
  // Overview
  {
    href: '/dashboard',
    group: 'overview',
    labelKey: 'dashboard',
    description: 'Персональная стартовая панель и календарь событий',
    icon: 'LayoutDashboard',
    roles: ALL_ROLES,
  },
  {
    href: '/sitemap',
    group: 'overview',
    labelKey: 'sitemap',
    description: 'Полная карта доступных модулей системы по активной роли',
    icon: 'Map',
    roles: ALL_ROLES,
  },

  // Academic Process
  {
    href: '/schedule',
    group: 'academic',
    labelKey: 'schedule',
    description: 'Расписание занятий, оперативные замены и расписание экзаменов',
    icon: 'CalendarDays',
    roles: ALL_ROLES,
  },
  {
    href: '/academic-calendar',
    group: 'academic',
    labelKey: 'academicCalendar',
    description: 'График семестров, недель РК1/РК2, экзаменационных сессий и каникул',
    icon: 'CalendarRange',
    roles: ALL_ROLES,
  },
  {
    href: '/journal',
    group: 'academic',
    labelKey: 'journal',
    shortLabel: (l) => (l === 'en' ? 'Grades' : 'Журнал'),
    description: '100-балльный журнал ТиПО РК, посещаемость н.у./н.п. и Grade-Lock',
    icon: 'ClipboardCheck',
    roles: ['TEACHER', 'CURATOR', 'STUDENT', 'PARENT', 'ADMIN'],
  },
  {
    href: '/classroom',
    group: 'academic',
    labelKey: 'classroom',
    shortLabel: (l) => (l === 'kk' ? 'ОӘК' : l === 'en' ? 'UMK' : 'УМК'),
    description: 'Учебная аудитория и учебно-методический комплекс дисциплин (УМКД)',
    icon: 'BookOpen',
    roles: ['TEACHER', 'STUDENT', 'DEPT_HEAD'],
  },
  {
    href: '/assignments',
    group: 'academic',
    labelKey: 'assignments',
    description: 'Задания LMS, проверка работ, контекстный чат и перенос в журнал',
    icon: 'FileText',
    roles: ['TEACHER', 'STUDENT'],
  },
  {
    href: '/unlock-requests',
    group: 'academic',
    labelKey: 'unlockRequests',
    description: 'Заявки на разблокировку оценок после 48ч / закрытия РК (Grade-Lock)',
    icon: 'LockOpen',
    roles: ['TEACHER', 'DEPT_HEAD', 'ADMIN'],
  },
  {
    href: '/rup',
    group: 'academic',
    labelKey: 'rup',
    description: 'Тарификация педагогов, рабочие учебные планы и распределение часов нагрузки',
    icon: 'Layers',
    roles: ['REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'TEACHER', 'CURATOR', 'ADMIN'],
  },

  // Statements & Finance
  {
    href: '/statements',
    group: 'statements',
    labelKey: 'statements',
    shortLabel: () => 'Ведомости',
    description: 'Зачётная (ОН 1–5) и экзаменационная ведомости Приказа №130, Сводная ведомость со стипендиями и запросом доступа',
    icon: 'FileSpreadsheet',
    roles: ['TEACHER', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'CURATOR', 'STUDENT', 'ADMIN'],
  },
  {
    href: '/finance',
    group: 'statements',
    labelKey: 'finance',
    shortLabel: () => 'Оплата',
    description: 'Баланс обучения, поступления, контроль задолженности > 100 000 ₸ и стипендии',
    icon: 'Wallet',
    roles: ['STUDENT', 'PARENT', 'REGISTRAR', 'DIRECTOR', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/academic-debts',
    group: 'statements',
    labelKey: 'academicDebts',
    shortLabel: () => 'Долги',
    description: 'Реестр академических задолженностей: несданные экзамены, РК1/РК2, недопуски и зачёты',
    icon: 'AlertTriangle',
    roles: ['DIRECTOR', 'DEPT_HEAD', 'REGISTRAR', 'TEACHER', 'CURATOR', 'ADMIN'],
  },
  {
    href: '/transcript',
    group: 'statements',
    labelKey: 'transcript',
    description: 'Академический транскрипт, освоенные кредиты и кумулятивный GPA',
    icon: 'Award',
    roles: ['STUDENT', 'PARENT', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR'],
  },
  {
    href: '/gpa-calculator',
    group: 'statements',
    labelKey: 'gpaCalculator',
    description: 'Интерактивный расчёт целевого GPA по кредитам и баллам ТиПО РК',
    icon: 'Calculator',
    roles: ['STUDENT', 'CURATOR', 'TEACHER', 'REGISTRAR'],
  },
  {
    href: '/reports',
    group: 'statements',
    labelKey: 'reports',
    description: 'Генерация PDF-справок и транскриптов с QR-верификацией (RU/KK/EN)',
    icon: 'FileCheck',
    roles: ['REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'STUDENT', 'DIRECTOR', 'ADMIN'],
  },

  // Contingent & Admissions
  {
    href: '/registrar',
    group: 'contingent',
    labelKey: 'registrar',
    description: 'База контингента, 1-клик импорт НОБД (UTF-16LE CSV / XLSX), отделения и группы',
    icon: 'Users',
    roles: ['REGISTRAR', 'DIRECTOR', 'ADMIN'],
  },
  {
    href: '/applicants',
    group: 'contingent',
    labelKey: 'applicants',
    description: 'Приёмная комиссия: заявления абитуриентов, экспорт Excel и зачисление в группу',
    icon: 'UserPlus',
    roles: ['REGISTRAR', 'DIRECTOR', 'ADMIN'],
  },
  {
    href: '/orders',
    group: 'contingent',
    labelKey: 'orders',
    description: 'Атомарные приказы по движению контингента (зачисление, перевод, академ, отчисление)',
    icon: 'ScrollText',
    roles: ['REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ADMIN'],
  },
  {
    href: '/curator',
    group: 'contingent',
    labelKey: 'curatorPanel',
    description: 'Мониторинг курируемых и учебных групп, пропуски, контакты родителей и объявления',
    icon: 'Users',
    roles: ['TEACHER', 'CURATOR', 'DEPT_HEAD', 'ADMIN'],
  },

  // Services & Materials
  {
    href: '/services',
    group: 'services',
    labelKey: 'services',
    description: 'Центр обслуживания обучающихся: онлайн-заявки на справки и выписки',
    icon: 'Inbox',
    roles: ['STUDENT', 'REGISTRAR', 'ADMIN'],
  },
  {
    href: '/mail',
    group: 'services',
    labelKey: 'mail',
    description: 'Внутренняя почта (входящие, исходящие, черновики) и официальные объявления',
    icon: 'Mail',
    roles: ALL_ROLES,
  },
  {
    href: '/library',
    group: 'services',
    labelKey: 'library',
    description: 'Электронная библиотека колледжа: учебники, пособия и методички',
    icon: 'Library',
    roles: ['STUDENT', 'TEACHER', 'CURATOR', 'DEPT_HEAD', 'REGISTRAR', 'DIRECTOR', 'ADMIN'],
  },

  // System
  {
    href: '/admin',
    group: 'system',
    labelKey: 'admin',
    description: 'Пользователи, совмещение ролей, настройки порогов (Grade-Lock, долг) и аудит',
    icon: 'Settings',
    roles: ['ADMIN'],
  },
  {
    href: '/security',
    group: 'system',
    labelKey: 'security',
    description: 'Быстрый вход по 4-значному PIN и биометрии (Face ID / Touch ID)',
    icon: 'KeyRound',
    roles: ALL_ROLES,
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

export function getGroupedNavForRole(role: UserRole, dict: Dictionary, locale: AppLocale) {
  const allowed = NAV_ITEMS.filter((item) => item.roles.includes(role));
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
