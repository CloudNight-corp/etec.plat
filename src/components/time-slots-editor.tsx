'use client';

import { Clock, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DEFAULT_TIME_SLOTS, type LessonTimeSlot } from '@/lib/time-slots';

export function TimeSlotsEditor({
  onSaved,
  compact = false,
}: {
  onSaved?: (slots: LessonTimeSlot[]) => void;
  compact?: boolean;
}) {
  const [slots, setSlots] = React.useState<LessonTimeSlot[]>(DEFAULT_TIME_SLOTS);
  const [canEdit, setCanEdit] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [syncSchedules, setSyncSchedules] = React.useState(true);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/time-slots', { cache: 'no-store' });
        if (res.ok && active) {
          const data = await res.json();
          setSlots(data.slots || DEFAULT_TIME_SLOTS);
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
    let nextStart = '17:30';
    let nextEnd = '18:30';
    if (last && /^\d{2}:\d{2}$/.test(last.end)) {
      const [h, m] = last.end.split(':').map(Number);
      const startTotal = Math.min(22 * 60, h * 60 + m + 10);
      const endTotal = Math.min(23 * 60 + 30, startTotal + 60);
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

  function resetDefaults() {
    setSlots(DEFAULT_TIME_SLOTS.map((s) => ({ ...s })));
    setNotice('');
    setError('');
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
        setError(data.error || 'Не удалось сохранить время занятий');
        return;
      }
      setSlots(data.slots || slots);
      setNotice(
        `Сетка времени сохранена (${(data.slots || slots).length} интервалов${
          data.updatedSchedules ? `, обновлено занятий: ${data.updatedSchedules}` : ''
        }).`
      );
      onSaved?.(data.slots || slots);
    } finally {
      setSaving(false);
    }
  }

  const content = (
    <form onSubmit={save} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <p>
          Укажите временные интервалы уроков (например, <strong>08:00 – 09:00</strong>). Во всём портале и расписании преподавателей отображается именно время, без нумерации «1 пара / 2 пара».
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-slate-500 py-4">Загрузка сетки звонков...</p>
      ) : (
        <div className="space-y-2">
          {slots.map((slot, idx) => (
            <div
              key={`${slot.slot}-${idx}`}
              className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2"
            >
              <div className="col-span-3 sm:col-span-3 text-xs font-bold text-[#182840]">
                Интервал #{idx + 1}
              </div>
              <div className="col-span-4 sm:col-span-3">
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
              <div className="col-span-4 sm:col-span-3">
                <Input
                  type="time"
                  value={slot.end}
                  disabled={!canEdit}
                  onChange={(e) => updateField(idx, 'end', e.target.value)}
                  className="h-8 bg-white text-xs font-mono"
                  required
                />
              </div>
              <div className="col-span-12 sm:col-span-2 flex items-center justify-end gap-1.5">
                <span className="text-[11px] font-semibold text-[#D95B16] tabular-nums">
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
            <Button type="button" variant="ghost" size="sm" onClick={resetDefaults}>
              <RotateCcw className="h-3.5 w-3.5" />
              По умолчанию (с 08:00)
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
            {saving ? 'Сохранение...' : 'Сохранить сетку времени'}
          </Button>
        </div>
      )}
    </form>
  );

  if (compact) return content;

  return (
    <Card className="border-slate-200">
      <CardHeader className="border-b border-slate-100 pb-3">
        <CardTitle className="text-base flex items-center gap-2 text-[#182840]">
          <Clock className="h-4.5 w-4.5 text-[#D95B16]" />
          Настройка времени занятий (расписание звонков)
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-4">{content}</CardContent>
    </Card>
  );
}
