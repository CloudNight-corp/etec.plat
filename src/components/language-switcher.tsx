'use client';

import { Globe } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { AppLocale, cn } from '@/lib/utils';

interface LanguageSwitcherProps {
  currentLocale: AppLocale;
  compact?: boolean;
  variant?: 'light' | 'dark-inline' | 'dark-full';
  className?: string;
}

const LOCALES_SHORT: Array<{ code: AppLocale; label: string }> = [
  { code: 'kk', label: 'ҚАЗ' },
  { code: 'ru', label: 'РУС' },
  { code: 'en', label: 'ENG' },
];

const LOCALES_FULL: Array<{ code: AppLocale; label: string }> = [
  { code: 'kk', label: 'Қазақша' },
  { code: 'ru', label: 'Русский' },
  { code: 'en', label: 'English' },
];

export function LanguageSwitcher({
  currentLocale,
  compact = false,
  variant = 'light',
  className,
}: LanguageSwitcherProps) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function switchLocale(locale: AppLocale) {
    if (locale === currentLocale || pending) return;
    setPending(true);
    try {
      await fetch('/api/locale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale }),
      });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (variant === 'dark-inline' || variant === 'dark-full') {
    const items = variant === 'dark-full' ? LOCALES_FULL : LOCALES_SHORT;
    return (
      <div className={cn('inline-flex items-center gap-3', className)}>
        {items.map((loc) => (
          <button
            key={loc.code}
            type="button"
            onClick={() => switchLocale(loc.code)}
            disabled={pending}
            className={cn(
              'text-[11px] transition-colors',
              currentLocale === loc.code
                ? 'font-bold text-white'
                : 'font-medium text-slate-400 hover:text-slate-200'
            )}
          >
            {loc.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5',
        className
      )}
    >
      {!compact && <Globe className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-slate-400" />}
      {LOCALES_SHORT.map((loc) => (
        <button
          key={loc.code}
          type="button"
          onClick={() => switchLocale(loc.code)}
          disabled={pending}
          className={cn(
            'rounded-md px-2 py-1 text-[11px] font-semibold transition-all',
            currentLocale === loc.code
              ? 'bg-white text-[#182840] shadow-xs'
              : 'text-slate-500 hover:text-[#182840]'
          )}
        >
          {loc.label}
        </button>
      ))}
    </div>
  );
}
