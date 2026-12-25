'use client';

import { Check, ChevronDown, Search, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SearchableSelectOption {
  value: string;
  label: string;
  /** Optional grouping header (e.g. "Профессиональные модули (КМ/ПМ)", "1 курс", etc.) */
  group?: string;
  /** Short badge on the right (e.g. "13 гр.", "1 сем.", "П1") */
  badge?: string;
  /** Optional subtitle below label (e.g. teacher name, group name) */
  subtitle?: string;
  /** Extra keywords for search matching */
  keywords?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  buttonClassName?: string;
  disabled?: boolean;
  /** Group ordering preference; unlisted groups appear after these in alphabetical order */
  groupOrder?: string[];
  maxDropdownHeightClass?: string;
}

/**
 * Reusable searchable, visually grouped dropdown (Block Б-01 «Фильтры и поиск»).
 * Replaces giant flat native <select> lists (200+ subjects/streams) with instant search,
 * sticky category headers, badges, and full keyboard navigation.
 */
export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = 'Выберите...',
  searchPlaceholder = 'Поиск по названию, модулю, группе...',
  emptyText = 'Ничего не найдено',
  className,
  buttonClassName,
  disabled = false,
  groupOrder,
  maxDropdownHeightClass = 'max-h-80',
}: SearchableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [activeIdx, setActiveIdx] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const selectedOption = React.useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  React.useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const hay = `${o.label} ${o.subtitle || ''} ${o.group || ''} ${o.badge || ''} ${o.keywords || ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [options, query]);

  const grouped = React.useMemo(() => {
    const map = new Map<string, SearchableSelectOption[]>();
    for (const o of filtered) {
      const grp = o.group || '';
      if (!map.has(grp)) map.set(grp, []);
      map.get(grp)!.push(o);
    }
    const entries = Array.from(map.entries());
    if (groupOrder && groupOrder.length > 0) {
      const rank = new Map(groupOrder.map((g, i) => [g, i]));
      entries.sort((a, b) => {
        const ra = rank.has(a[0]) ? rank.get(a[0])! : 999;
        const rb = rank.has(b[0]) ? rank.get(b[0])! : 999;
        if (ra !== rb) return ra - rb;
        return a[0].localeCompare(b[0], 'ru');
      });
    }
    return entries;
  }, [filtered, groupOrder]);

  const flatSelectable = React.useMemo(
    () => grouped.flatMap(([, items]) => items).filter((o) => !o.disabled),
    [grouped]
  );

  function handleSelect(val: string) {
    onChange(val);
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!disabled) setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(flatSelectable.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = flatSelectable[activeIdx];
      if (target) handleSelect(target.value);
    }
  }

  return (
    <div ref={containerRef} className={cn('relative', className)} onKeyDown={handleKeyDown}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm font-semibold text-[#1B2A41] shadow-xs transition hover:border-slate-300 focus:border-[#C9511B] focus:outline-none focus:ring-2 focus:ring-[#C9511B]/15 disabled:cursor-not-allowed disabled:opacity-60',
          open && 'border-[#C9511B] ring-2 ring-[#C9511B]/15',
          buttonClassName
        )}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          <span className={cn('truncate', !selectedOption && 'text-slate-400 font-normal')}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">
              {selectedOption.badge}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-slate-400 transition-transform',
            open && 'rotate-180 text-[#C9511B]'
          )}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 min-w-[280px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-black/5">
          {/* Search Input Header */}
          <div className="flex items-center gap-2 border-b border-slate-100 bg-[#F7F9FC] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs sm:text-sm text-[#1B2A41] placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">
              {filtered.length}
            </span>
          </div>

          {/* Grouped Options List */}
          <div className={cn('overflow-y-auto p-1', maxDropdownHeightClass)}>
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">{emptyText}</div>
            ) : (
              grouped.map(([grpName, items]) => (
                <div key={grpName || '_default'} className="mb-1 last:mb-0">
                  {grpName && (
                    <div className="sticky top-0 z-10 flex items-center justify-between bg-[#F3F5F9]/95 backdrop-blur-xs px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#1B2A41]/70 rounded-md">
                      <span>{grpName}</span>
                      <span className="tabular-nums text-slate-400">{items.length}</span>
                    </div>
                  )}
                  <div className="mt-0.5 space-y-0.5">
                    {items.map((opt) => {
                      const isSelected = opt.value === value;
                      const flatPos = flatSelectable.indexOf(opt);
                      const isActive = flatPos === activeIdx;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={opt.disabled}
                          onMouseEnter={() => flatPos >= 0 && setActiveIdx(flatPos)}
                          onClick={() => !opt.disabled && handleSelect(opt.value)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs sm:text-sm transition',
                            isSelected
                              ? 'bg-[#FDF2EA] text-[#C9511B] font-bold'
                              : isActive
                              ? 'bg-slate-100 text-[#1B2A41]'
                              : 'text-[#1B2A41] hover:bg-slate-50',
                            opt.disabled && 'opacity-40 cursor-not-allowed'
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate leading-snug">{opt.label}</p>
                            {opt.subtitle && (
                              <p className="truncate text-[11px] font-normal text-slate-500 mt-0.5">
                                {opt.subtitle}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {opt.badge && (
                              <span
                                className={cn(
                                  'rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                                  isSelected
                                    ? 'bg-[#C9511B]/15 text-[#C9511B]'
                                    : 'bg-slate-100 text-slate-600'
                                )}
                              >
                                {opt.badge}
                              </span>
                            )}
                            {isSelected && <Check className="h-4 w-4 text-[#C9511B]" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Helper to categorize academic subjects into intuitive visual groups inside SearchableSelect.
 */
export function categorizeSubjectName(name: string): string {
  const s = (name || '').trim();
  if (/(?:физ\.?\s*культ|физическ[а-яё]*\s+(?:культ|качеств)|дене\s+шынықт|дене\s+қасиет)/i.test(s)) {
    return 'Физкультура и спорт';
  }
  if (/(?:практик|тәжірибе|производственное обучение|өндірістік оқыту|факультатив)/i.test(s)) {
    return 'Практика, ПО и факультативы';
  }
  if (/^(?:оом|жмм|бм)\s*\d/i.test(s) || /(?:философи|культуролог|политолог|социолог|экономик|предпринимател|кәсіпкерлік|информационно|ақпараттық|право|құқық|математик|история|тарих)/i.test(s)) {
    return 'Базовые и общие дисциплины (ООМ/ЖММ)';
  }
  if (/^(?:км|пм)\s*\d/i.test(s) || /^(?:ро|он)\s*\d/i.test(s)) {
    return 'Профессиональные модули (КМ/ПМ)';
  }
  return 'Специальные и прочие дисциплины';
}

export const SUBJECT_GROUP_ORDER = [
  'Профессиональные модули (КМ/ПМ)',
  'Базовые и общие дисциплины (ООМ/ЖММ)',
  'Физкультура и спорт',
  'Практика, ПО и факультативы',
  'Специальные и прочие дисциплины',
];
