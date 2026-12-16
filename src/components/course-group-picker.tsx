'use client';

import { Search, X } from 'lucide-react';
import * as React from 'react';
import { groupItemsByCourse } from '@/lib/labels';
import { cn } from '@/lib/utils';

export interface GroupOptionItem {
  id: string;
  name: string;
  course?: number;
  studentsCount?: number;
}

/**
 * TZ Section 2.3:
 * Group picker ALWAYS organized by course (1, 2, 3, 4 курс) computed from group code,
 * alphabetically sorted inside each course + instant search.
 */
export function CourseGroupPicker({
  groups,
  value,
  onChange,
  allowAll = false,
  allLabel = 'Все группы',
  mode = 'chips',
  className,
}: {
  groups: GroupOptionItem[];
  value: string;
  onChange: (groupId: string) => void;
  allowAll?: boolean;
  allLabel?: string;
  mode?: 'chips' | 'select';
  className?: string;
}) {
  const [query, setQuery] = React.useState('');

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, query]);

  const byCourse = React.useMemo(() => groupItemsByCourse(filtered), [filtered]);

  if (mode === 'select') {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-[#182840]',
          className
        )}
      >
        {allowAll && <option value="">{allLabel}</option>}
        {byCourse.map((bucket) => (
          <optgroup key={bucket.course} label={bucket.label}>
            {bucket.items.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {typeof g.studentsCount === 'number' ? ` (${g.studentsCount})` : ''}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    );
  }

  return (
    <div className={cn('space-y-3 rounded-lg border border-slate-200 bg-white p-3.5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск группы (например, МПО 9-25-2)..."
            className="h-8 w-full rounded-md border border-slate-200 bg-[#F7F9FC] pl-8 pr-7 text-xs text-[#182840] placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#182840]/30"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {allowAll && (
          <button
            type="button"
            onClick={() => onChange('')}
            className={cn(
              'rounded-md border px-2.5 py-1 text-xs font-semibold transition',
              value === ''
                ? 'border-[#182840] bg-[#182840] text-white'
                : 'border-slate-200 bg-[#F7F9FC] text-slate-600 hover:text-[#182840]'
            )}
          >
            {allLabel}
          </button>
        )}
      </div>

      {byCourse.length === 0 ? (
        <p className="text-xs text-slate-400 py-2">Группы не найдены.</p>
      ) : (
        <div className="space-y-2.5">
          {byCourse.map((bucket) => (
            <div key={bucket.course} className="flex flex-wrap items-center gap-1.5">
              <span className="w-16 shrink-0 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                {bucket.label}
              </span>
              <div className="flex flex-wrap gap-1.5 flex-1">
                {bucket.items.map((g) => {
                  const selected = value === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onChange(g.id)}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs font-semibold transition',
                        selected
                          ? 'border-[#EA580C] bg-[#FDF2EA] text-[#C25314]'
                          : 'border-slate-200 bg-[#F7F9FC] text-[#182840] hover:border-slate-300 hover:bg-white'
                      )}
                    >
                      {g.name}
                      {typeof g.studentsCount === 'number' && (
                        <span className="ml-1 text-[10px] font-normal text-slate-400">
                          ({g.studentsCount})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
