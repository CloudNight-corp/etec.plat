'use client';

import * as React from 'react';
import { Calendar, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Block Б-55: «Выбор периода»
 * Reusable bank-statement-style period selector with quick presets, clickable month tiles
 * (non-contiguous multi-select), status badges (Утверждён / Черновик / Нет данных),
 * and "с … по …" range selectors. Reusable across Stipend, Tuition/Payments, Hours, and Reports.
 */

export type PeriodMonthStatus = 'APPROVED' | 'DRAFT' | 'NO_DATA';

export interface PeriodMonthTile {
  monthKey: string; // YYYY-MM
  labelTitle: string; // e.g. "Декабрь 2026"
  labelShort: string; // e.g. "Дек 2026"
  half: 1 | 2;
  status: PeriodMonthStatus;
  sourceLabel?: string | null;
  studentsCount?: number;
  totalAmount?: number;
  selectable: boolean;
}

export interface PeriodSelectorProps {
  tiles: PeriodMonthTile[];
  selectedKeys: string[];
  onChange: (nextKeys: string[]) => void;
  /** Optional current calendar month key YYYY-MM for "Этот месяц" preset */
  currentMonthKey?: string;
  /** Optional live summary text rendered right below the tiles */
  summaryLine?: React.ReactNode;
}

function statusBadge(status: PeriodMonthStatus) {
  if (status === 'APPROVED') {
    return {
      text: 'Утверждён',
      cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
  }
  if (status === 'DRAFT') {
    return {
      text: 'Черновик',
      cls: 'bg-amber-100 text-amber-800 border-amber-200',
    };
  }
  return {
    text: 'Нет данных',
    cls: 'bg-slate-100 text-slate-500 border-slate-200',
  };
}

export function PeriodSelector({
  tiles,
  selectedKeys,
  onChange,
  currentMonthKey,
  summaryLine,
}: PeriodSelectorProps) {
  const selectableTiles = React.useMemo(() => tiles.filter((t) => t.selectable), [tiles]);
  const selectedSet = React.useMemo(() => new Set(selectedKeys), [selectedKeys]);

  const sortedSelected = React.useMemo(
    () => [...selectedKeys].sort((a, b) => a.localeCompare(b)),
    [selectedKeys]
  );
  const rangeFrom = sortedSelected[0] || '';
  const rangeTo = sortedSelected[sortedSelected.length - 1] || '';

  function toggleMonth(key: string) {
    if (selectedSet.has(key)) {
      onChange(selectedKeys.filter((k) => k !== key));
    } else {
      onChange([...selectedKeys, key].sort((a, b) => a.localeCompare(b)));
    }
  }

  function applyPreset(preset: 'THIS_MONTH' | 'HALF_1' | 'HALF_2' | 'FULL_YEAR') {
    if (preset === 'THIS_MONTH') {
      const target =
        (currentMonthKey && selectableTiles.find((t) => t.monthKey === currentMonthKey)?.monthKey) ||
        selectableTiles[selectableTiles.length - 1]?.monthKey;
      onChange(target ? [target] : []);
      return;
    }
    if (preset === 'HALF_1') {
      onChange(selectableTiles.filter((t) => t.half === 1).map((t) => t.monthKey));
      return;
    }
    if (preset === 'HALF_2') {
      onChange(selectableTiles.filter((t) => t.half === 2).map((t) => t.monthKey));
      return;
    }
    onChange(selectableTiles.map((t) => t.monthKey));
  }

  function applyRange(fromKey: string, toKey: string) {
    if (!fromKey && !toKey) return;
    const lo = fromKey && toKey ? (fromKey <= toKey ? fromKey : toKey) : fromKey || toKey;
    const hi = fromKey && toKey ? (fromKey <= toKey ? toKey : fromKey) : fromKey || toKey;
    const keys = selectableTiles
      .filter((t) => t.monthKey >= lo && t.monthKey <= hi)
      .map((t) => t.monthKey);
    onChange(keys);
  }

  return (
    <div className="space-y-3">
      {/* Quick presets + "с … по …" range */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset('THIS_MONTH')}
            className="h-8 text-xs"
          >
            Этот месяц
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset('HALF_1')}
            className="h-8 text-xs"
          >
            1 полугодие
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset('HALF_2')}
            className="h-8 text-xs"
          >
            2 полугодие
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset('FULL_YEAR')}
            className="h-8 text-xs"
          >
            Весь учебный год
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <Calendar className="h-3.5 w-3.5 text-slate-400" />
          <span>с</span>
          <select
            aria-label="С месяца"
            value={rangeFrom}
            onChange={(e) => applyRange(e.target.value, rangeTo || e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
          >
            <option value="">—</option>
            {selectableTiles.map((t) => (
              <option key={t.monthKey} value={t.monthKey}>
                {t.labelTitle}
              </option>
            ))}
          </select>
          <span>по</span>
          <select
            aria-label="По месяц"
            value={rangeTo}
            onChange={(e) => applyRange(rangeFrom || e.target.value, e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800"
          >
            <option value="">—</option>
            {selectableTiles.map((t) => (
              <option key={t.monthKey} value={t.monthKey}>
                {t.labelTitle}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Month tiles grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles.map((t) => {
          const isSelected = selectedSet.has(t.monthKey);
          const badge = statusBadge(t.status);
          return (
            <button
              key={t.monthKey}
              type="button"
              disabled={!t.selectable}
              onClick={() => toggleMonth(t.monthKey)}
              className={[
                'relative flex flex-col items-start rounded-xl border p-2.5 text-left transition-all',
                !t.selectable
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-55'
                  : isSelected
                  ? 'border-blue-600 bg-blue-50/70 shadow-sm ring-1 ring-blue-500/40'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
              ].join(' ')}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="text-xs font-semibold text-slate-900">{t.labelShort}</span>
                {isSelected && (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-white">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                )}
              </div>

              <span
                className={`mt-1.5 inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}
              >
                {badge.text}
              </span>

              {t.selectable && typeof t.totalAmount === 'number' && t.totalAmount > 0 && (
                <div className="mt-1.5 text-[11px] font-medium text-slate-700">
                  {t.totalAmount.toLocaleString('ru-RU')} ₸
                </div>
              )}
              {t.selectable && typeof t.studentsCount === 'number' && (
                <div className="text-[10px] text-slate-500">{t.studentsCount} студ.</div>
              )}
            </button>
          );
        })}
      </div>

      {/* Live summary line */}
      {summaryLine && (
        <div className="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-sm text-slate-800">
          {summaryLine}
        </div>
      )}
    </div>
  );
}
