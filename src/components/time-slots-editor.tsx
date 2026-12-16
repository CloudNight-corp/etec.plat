'use client';

import { CalendarClock, Clock, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_TIME_SLOTS,
  SHORTENED_50MIN_SLOTS,
  slotDurationMinutes,
  type DayBellOverride,
  type LessonTimeSlot,
} from '@/lib/time-slots';

export function TimeSlotsEditor({
  onSaved,
  compact = false,
}: {
  onSaved?: (slots: LessonTimeSlot[], overrides: DayBellOverride[]) => void;
  compact?: boolean;
}) {
  const [slots, setSlots] = React.useState<LessonTimeSlot[]>(DEFAULT_TIME_SLOTS);
  const [overrides, setOverrides] = React.useState<DayBellOverride[]>([]);
  const [canEdit, setCanEdit] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [syncSchedules, setSyncSchedules] = React.useState(true);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // New shortened-day override form
  const [ovrDate, setOvrDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [ovrLabel, setOvrLabel] = React.useState('Сокращённый день (пары по 50 мин)');

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/time-slots', { cache: 'no-store' });
        if (res.ok && active) {
          const data = await res.json();
          setSlots(data.slots || DEFAULT_TIME_SLOTS);
          setOverrides(data.overrides || []);
          setCanEdit(Boolean(data.canEdit));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function updateField(index: number, field: 'start' | 'end', value: string) {
    setSlots((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  }

  function addSlot() {
    if (slots.length >= 12) return;
    const last = slots[slots.length - 1];
    let nextStart = '18:50';
    let nextEnd = '20:20';
    if (last && /^\d{2}:\d{2}$/.test(last.end)) {
      const [h, m] = last.end.split(':').map(Number);
      const startTotal = Math.min(21 * 60, h * 60 + m + 10);
      const endTotal = Math.min(23 * 60, startTotal + 90);
      const fmt = (mins: number) =>
        `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
      nextStart = fmt(startTotal);
      nextEnd = fmt(endTotal);
    }
    setSlots((prev) => [
      ...prev,
      { slot: prev.length + 1, start: nextStart, end: nextEnd, shift: 2 },
    ]);
  }

  function removeSlot(index: number) {
    if (slots.length <= 1) return;
    setSlots((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx) => ({ ...item, slot: idx + 1 }))
    );
  }

  function resetDefaults90() {
    setSlots(DEFAULT_TIME_SLOTS.map((s) => ({ ...s })));
    setNotice('');
    setError('');
  }

  async function addShortenedDayOverride() {
    if (!ovrDate) return;
    const nextOverrides: DayBellOverride[] = [
      ...overrides.filter((o) => o.date !== ovrDate),
      {
        id: `ovr-${ovrDate}`,
        date: ovrDate,
        label: ovrLabel.trim() || 'Сокращённый день (50 мин)',
        slots: SHORTENED_50MIN_SLOTS.map((s) => ({ ...s })),
      },
    ].sort((a, b) => a.date.localeCompare(b.date));

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/time-slots', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overrides: nextOverrides, syncExistingSchedules: false }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не удалось сохранить особую сетку дня');
        return;
      }
      setOverrides(data.overrides || nextOverrides);
      setNotice(`Добавлена особая сетка звонков (50 мин) на ${ovrDate}.`);
      onSaved?.(slots, data.overrides || nextOverrides);
    } finally {
      setSaving(false);
    }
  }

  async function removeOverride(date: string) {
    const nextOverrides = overrides.filter((o) => o.date !== date);
    setSaving(true);
    try {
      const res = await fetch('/api/time-slots', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overrides: nextOverrides, syncExistingSchedules: false }),
      });
      if (res.ok) {
        const data = await res.json();
        setOverrides(data.overrides || nextOverrides);
        setNotice(`Особая сетка на ${date} удалена.`);
        onSaved?.(slots, data.overrides || nextOverrides);
      }
    } finally {
      setSaving(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/time-slots', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slots: slots.map((s) => ({ start: s.start, end: s.end, shift: s.shift })),
          syncExistingSchedules: syncSchedules,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не удалось сохранить сетку звонков');
        return;
      }
      setSlots(data.slots || slots);
      setNotice(
        `Основная сетка звонков сохранена (${(data.slots || slots).length} интервалов${
          data.updatedSchedules ? `, обновлено занятий: ${data.updatedSchedules}` : ''
        }).`
      );
      onSaved?.(data.slots || slots, overrides);
    } finally {
      setSaving(false);
    }
  }

  const content = (
    <div className="space-y-5">
      <form onSubmit={save} className="space-y-3.5">
        <p className="text-xs text-slate-600">
          Стандартная продолжительность пары в колледже — <strong>90 минут</strong> (например,{' '}
          <strong>08:30–10:00</strong>, <strong>10:10–11:40</strong>).
        </p>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {notice}
          </div>
        )}

        {loading ? (
          <p className="text-xs text-slate-500 py-3">Загрузка сетки звонков...</p>
        ) : (
          <div className="space-y-2">
            {slots.map((slot, idx) => (
              <div
                key={`${slot.slot}-${idx}`}
                className="grid grid-cols-12 items-center gap-2 rounded-md border border-slate-200 bg-[#F7F9FC] px-3 py-2"
              >
                <div className="col-span-3 text-xs font-bold text-[#182840]">
                  {idx + 1} пара
                  <span className="ml-1.5 font-normal text-slate-400">
                    ({slotDurationMinutes(slot)} мин)
                  </span>
                </div>
                <div className="col-span-3">
                  <Input
                    type="time"
                    value={slot.start}
                    disabled={!canEdit}
                    onChange={(e) => updateField(idx, 'start', e.target.value)}
                    className="h-8 bg-white text-xs font-mono"
                    required
                  />
                </div>
                <div className="col-span-1 text-center text-xs text-slate-400">—</div>
                <div className="col-span-3">
                  <Input
                    type="time"
                    value={slot.end}
                    disabled={!canEdit}
                    onChange={(e) => updateField(idx, 'end', e.target.value)}
                    className="h-8 bg-white text-xs font-mono"
                    required
                  />
                </div>
                <div className="col-span-2 flex items-center justify-end gap-1">
                  <span className="text-[11px] font-semibold text-[#EA580C] tabular-nums hidden sm:inline">
                    {slot.start}–{slot.end}
                  </span>
                  {canEdit && slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSlot(idx)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                      title="Удалить интервал"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addSlot}
                disabled={slots.length >= 12}
              >
                <Plus className="h-3.5 w-3.5" />
                Добавить интервал
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={resetDefaults90}>
                <RotateCcw className="h-3.5 w-3.5" />
                Стандарт (90 мин)
              </Button>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncSchedules}
                  onChange={(e) => setSyncSchedules(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#182840]"
                />
                Обновить время в текущем расписании
              </label>
            </div>
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Сохранение...' : 'Сохранить сетку'}
            </Button>
          </div>
        )}
      </form>

      {/* TZ 2.4 & 5.3: Shortened / Custom Day Bell Schedule Overrides */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-[#182840]">
          <CalendarClock className="h-4 w-4 text-[#EA580C]" />
          Особая сетка звонков на отдельные дни (сокращённый день — пары по 50 минут)
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              value={ovrDate}
              onChange={(e) => setOvrDate(e.target.value)}
              className="h-9 w-40 bg-white text-xs"
            />
            <Input
              value={ovrLabel}
              onChange={(e) => setOvrLabel(e.target.value)}
              placeholder="Причина (напр., Сокращённый день — 50 мин)"
              className="h-9 flex-1 min-w-[200px] bg-white text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void addShortenedDayOverride()}
            >
              <Plus className="h-3.5 w-3.5" />
              Задать сокращённый день (50 мин)
            </Button>
          </div>
        )}

        {overrides.length > 0 && (
          <div className="space-y-1.5">
            {overrides.map((ovr) => (
              <div
                key={ovr.date}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-bold text-[#182840]">
                    {new Date(`${ovr.date}T00:00:00`).toLocaleDateString('ru-RU')}
                  </span>{' '}
                  · <span className="text-slate-700">{ovr.label}</span>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {ovr.slots.map((s) => `${s.start}–${s.end}`).join(' · ')}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void removeOverride(ovr.date)}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                    title="Удалить особую сетку"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  if (compact) return content;

  return (
    <Card className="border-slate-200">
      <CardHeader className="border-b border-slate-100 pb-3">
        <CardTitle className="text-base flex items-center gap-2 text-[#182840]">
          <Clock className="h-4.5 w-4.5 text-[#EA580C]" />
          Сетка звонков (90 мин и сокращённые дни)
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-4">{content}</CardContent>
    </Card>
  );
}
