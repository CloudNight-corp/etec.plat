import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type AppLocale = 'ru' | 'kk' | 'en';

export function pickLocalized(
  item: { nameRu: string; nameKk: string; nameEn: string },
  locale: AppLocale
): string {
  if (locale === 'kk') return item.nameKk || item.nameRu;
  if (locale === 'en') return item.nameEn || item.nameRu;
  return item.nameRu;
}

export function pickLocalizedQualification(
  item: {
    qualificationRu: string;
    qualificationKk: string;
    qualificationEn: string;
  },
  locale: AppLocale
): string {
  if (locale === 'kk') return item.qualificationKk || item.qualificationRu;
  if (locale === 'en') return item.qualificationEn || item.qualificationRu;
  return item.qualificationRu;
}

export function isValidIin(iin: string): boolean {
  return /^\d{12}$/.test(iin.trim());
}

export function formatDateTime(
  value: Date | string,
  locale: AppLocale = 'ru'
): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const intlLocale =
    locale === 'kk' ? 'kk-KZ' : locale === 'en' ? 'en-US' : 'ru-RU';
  return new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateOnly(
  value: Date | string,
  locale: AppLocale = 'ru'
): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const intlLocale =
    locale === 'kk' ? 'kk-KZ' : locale === 'en' ? 'en-US' : 'ru-RU';
  return new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function getCurrentWeekParity(date: Date = new Date()): 'NUMERATOR' | 'DENOMINATOR' {
  const startOfYear = new Date(date.getFullYear(), 8, 1); // Sept 1 academic baseline
  const reference =
    date >= startOfYear
      ? startOfYear
      : new Date(date.getFullYear() - 1, 8, 1);
  const diffDays = Math.floor(
    (date.getTime() - reference.getTime()) / (1000 * 60 * 60 * 24)
  );
  const academicWeek = Math.floor(diffDays / 7) + 1;
  return academicWeek % 2 === 1 ? 'NUMERATOR' : 'DENOMINATOR';
}
