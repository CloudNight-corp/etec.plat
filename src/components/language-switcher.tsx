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
        'inline-flex items-center gap-1 rounded-xl border border-etec-200 bg-etec-50/70 p-1',
        className
      )}
    >
      {!compact && <Globe className="ml-1.5 h-4 w-4 text-etec-600" />}
      {LOCALES.map((loc) => (
        <button
          key={loc.code}
          type="button"
          onClick={() => switchLocale(loc.code)}
          disabled={pending}
          className={cn(
            'rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
            currentLocale === loc.code
              ? 'bg-etec-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-white hover:text-etec-700'
          )}
        >
          {loc.label}
        </button>
      ))}
    </div>
  );
}
