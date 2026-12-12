'use client';

import { Globe } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { AppLocale, cn } from '@/lib/utils';

interface LanguageSwitcherProps {
  currentLocale: AppLocale;
  compact?: boolean;
  className?: string;
}

const LOCALES: Array<{ code: AppLocale; label: string }> = [
  { code: 'kk', label: 'ҚАЗ' },
  { code: 'ru', label: 'РУС' },
  { code: 'en', label: 'ENG' },
];

export function LanguageSwitcher({
  currentLocale,
  compact = false,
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

  return (
    <div
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1',
        className
      )}
    >
      {!compact && <Globe className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-slate-400" />}
      {LOCALES.map((loc) => (
        <button
          key={loc.code}
          type="button"
          onClick={() => switchLocale(loc.code)}
          disabled={pending}
          className={cn(
            'rounded-lg px-2 py-1 text-[11px] font-semibold transition-all',
            currentLocale === loc.code
              ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
              : 'text-slate-500 hover:text-slate-900'
          )}
        >
          {loc.label}
        </button>
      ))}
    </div>
  );
}
