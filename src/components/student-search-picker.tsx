'use client';

import { Search, X } from 'lucide-react';
import * as React from 'react';
import { groupItemsByCourse, labelStudentStatus } from '@/lib/labels';
import { cn } from '@/lib/utils';

export interface SearchableStudentOption {
  id: string;
  fullName: string;
  iin: string;
  groupId?: string;
  groupName: string;
  status?: string;
  course?: number;
}

/**
 * TZ Section 2.3:
 * Never render a flat 877-item <select> dropdown for students.
 * Always use ФИО / ИИН search + course-grouped group filter.
 */
export function StudentSearchPicker({
  students,
  value,
  onChange,
  placeholder = 'Поиск студента по ФИО или ИИН...',
  className,
}: {
  students: SearchableStudentOption[];
  value: string;
  onChange: (studentId: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [query, setQuery] = React.useState('');
  const [groupFilter, setGroupFilter] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const uniqueGroups = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string; course?: number }>();
    for (const s of students) {
      if (!map.has(s.groupName)) {
        map.set(s.groupName, {
          id: s.groupName,
          name: s.groupName,
          course: s.course,
        });
      }
    }
    return groupItemsByCourse(Array.from(map.values()));
  }, [students]);

  const selected = React.useMemo(
    () => students.find((s) => s.id === value) ?? null,
    [students, value]
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => {
        if (groupFilter && s.groupName !== groupFilter) return false;
        if (!q) return true;
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.iin.includes(q) ||
          s.groupName.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [students, query, groupFilter]);

  React.useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const displayLabel = selected
    ? `${selected.fullName} · ${selected.groupName} (${selected.iin})`
    : '';

  return (
    <div ref={containerRef} className={cn('flex flex-col sm:flex-row gap-2', className)}>
      <select
        value={groupFilter}
        onChange={(e) => {
          setGroupFilter(e.target.value);
          setOpen(true);
        }}
        className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#182840] sm:w-44 shrink-0"
      >
        <option value="">Все группы</option>
        {uniqueGroups.map((bucket) => (
          <optgroup key={bucket.course} label={bucket.label}>
            {bucket.items.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <div className="relative flex-1 min-w-0">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={open ? query : displayLabel}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder={placeholder}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-sm text-[#182840] placeholder:text-slate-400 focus:outline-none focus:border-[#182840]/40"
        />
        {open && query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        {open && (
          <div className="absolute left-0 right-0 top-11 z-40 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <p className="p-3 text-xs text-slate-500 text-center">
                Студенты не найдены
              </p>
            ) : (
              filtered.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    onChange(st.id);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={cn(
                    'w-full text-left px-3 py-2 text-xs transition hover:bg-[#F3F5F8]',
                    st.id === value && 'bg-[#FDF2EA]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#182840] truncate">
                      {st.fullName}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                      {st.groupName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mt-0.5">
                    <span className="font-mono">{st.iin}</span>
                    {st.status && <span>{labelStudentStatus(st.status)}</span>}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
