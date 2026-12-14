'use client';

import { CalendarDays, ChevronRight, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export interface CalendarEventItem {
  id: string;
  title: string;
  description: string | null;
  eventType: 'PERSONAL' | 'PK' | 'EXAM' | 'ACADEMIC' | 'TESTING' | 'EVENT';
  startDate: string;
  endDate: string | null;
  createdBy: string;
}

const EVENT_TYPE_META: Record<
  CalendarEventItem['eventType'],
  { label: string; color: string }
> = {
  PK: { label: 'Рубежный контроль', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  EXAM: { label: 'Экзамены', color: 'bg-red-100 text-red-800 border-red-200' },
  ACADEMIC: { label: 'Академические', color: 'bg-sky-100 text-sky-800 border-sky-200' },
  TESTING: { label: 'Тестирование', color: 'bg-purple-100 text-purple-800 border-purple-200' },
  EVENT: { label: 'Мероприятия', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  PERSONAL: { label: 'Персональные', color: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export function EventCalendarWidget({
  initialEvents,
  currentUserId,
  canCreateGlobal = false,
}: {
  initialEvents: CalendarEventItem[];
  currentUserId: string;
  canCreateGlobal?: boolean;
}) {
  const [events, setEvents] = React.useState<CalendarEventItem[]>(initialEvents);
  const [activeTypes, setActiveTypes] = React.useState<Record<string, boolean>>({
    PK: true,
    EXAM: true,
    ACADEMIC: true,
    TESTING: true,
    EVENT: true,
    PERSONAL: true,
  });
  const [showAdd, setShowAdd] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [eventType, setEventType] = React.useState<CalendarEventItem['eventType']>(
    canCreateGlobal ? 'EVENT' : 'PERSONAL'
  );
  const [saving, setSaving] = React.useState(false);

  const visibleEvents = events.filter((e) => activeTypes[e.eventType]);

  const nowTs = Date.now();
  const in14DaysTs = nowTs + 14 * 24 * 60 * 60 * 1000;
  function getUrgencyBadge(ev: CalendarEventItem): { label: string; urgent: boolean } | null {
    const startTs = new Date(ev.startDate).getTime();
    const endTs = ev.endDate ? new Date(ev.endDate).getTime() + 24 * 60 * 60 * 1000 : startTs + 24 * 60 * 60 * 1000;
    if (startTs <= nowTs && endTs >= nowTs) {
      return { label: 'Идёт сейчас', urgent: ev.eventType === 'EXAM' || ev.eventType === 'PK' };
    }
    if (startTs > nowTs && startTs <= in14DaysTs) {
      return { label: 'Скоро', urgent: ev.eventType === 'EXAM' || ev.eventType === 'PK' };
    }
    return null;
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/calendar-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, startDate, eventType }),
      });
      const data = await res.json();
      if (res.ok && data.event) {
        setEvents((prev) =>
          [...prev, data.event].sort((a, b) => a.startDate.localeCompare(b.startDate))
        );
        setTitle('');
        setShowAdd(false);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/calendar-events?id=${id}`, { method: 'DELETE' });
    if (res.ok) {
      setEvents((prev) => prev.filter((e) => e.id !== id));
    }
  }

  return (
    <Card className="border-slate-200 transition-all hover:border-etec-200/80">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <Link
          href="/academic-calendar"
          className="group inline-flex items-center gap-2 hover:text-etec-600 transition-colors"
        >
          <CardTitle className="flex items-center gap-2 text-base group-hover:text-etec-600 transition-colors">
            <CalendarDays className="h-5 w-5 text-etec-600" />
            Календарь событий
            <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-etec-600" />
          </CardTitle>
        </Link>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowAdd((v) => !v)}
          className="h-8 text-xs"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Добавить событие
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Category Filter Checkboxes (like Platonus) */}
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(EVENT_TYPE_META) as CalendarEventItem['eventType'][]).map((key) => {
            const checked = activeTypes[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTypes((prev) => ({ ...prev, [key]: !prev[key] }))}
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                  checked
                    ? EVENT_TYPE_META[key].color
                    : 'border-slate-200 bg-white text-slate-400 line-through'
                }`}
              >
                {EVENT_TYPE_META[key].label}
              </button>
            );
          })}
        </div>

        {showAdd && (
          <form
            onSubmit={handleAdd}
            className="rounded-xl border border-etec-200 bg-etec-50/40 p-3 space-y-2.5"
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                placeholder="Название события..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="sm:col-span-2 bg-white"
              />
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={eventType}
                onChange={(e) =>
                  setEventType(e.target.value as CalendarEventItem['eventType'])
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="PERSONAL">Персональное событие</option>
                {canCreateGlobal && (
                  <>
                    <option value="PK">Рубежный контроль</option>
                    <option value="EXAM">Экзамены</option>
                    <option value="ACADEMIC">Академическое</option>
                    <option value="TESTING">Тестирование</option>
                    <option value="EVENT">Мероприятие</option>
                  </>
                )}
              </select>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowAdd(false)}
                >
                  Отмена
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? 'Сохранение...' : 'Сохранить'}
                </Button>
              </div>
            </div>
          </form>
        )}

        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {visibleEvents.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Событий по выбранным фильтрам нет
            </p>
          ) : (
            visibleEvents.slice(0, 8).map((ev) => {
              const meta = EVENT_TYPE_META[ev.eventType];
              const dStart = new Date(ev.startDate).toLocaleDateString('ru-RU', {
                day: '2-digit',
                month: 'short',
              });
              const dEnd = ev.endDate
                ? new Date(ev.endDate).toLocaleDateString('ru-RU', {
                    day: '2-digit',
                    month: 'short',
                  })
                : null;
              const urgency = getUrgencyBadge(ev);
              return (
                <Link
                  key={ev.id}
                  href="/academic-calendar"
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 transition hover:border-etec-200 hover:bg-white"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {urgency && (
                        <span
                          title={urgency.label}
                          className={`inline-flex h-4.5 items-center gap-0.5 rounded-full px-1.5 text-[10px] font-black ${
                            urgency.urgent
                              ? 'bg-red-500/15 text-red-600 ring-1 ring-red-400/40'
                              : 'bg-amber-500/15 text-amber-700 ring-1 ring-amber-400/40'
                          }`}
                        >
                          ! {urgency.label}
                        </span>
                      )}
                      <span className="text-[11px] font-bold text-etec-700">
                        {dStart}
                        {dEnd && dEnd !== dStart ? ` – ${dEnd}` : ''}
                      </span>
                      <Badge className={`text-[10px] border ${meta.color}`}>
                        {meta.label}
                      </Badge>
                    </div>
                    <p className="text-xs font-bold text-slate-900 mt-1">{ev.title}</p>
                    {ev.description && (
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                        {ev.description}
                      </p>
                    )}
                  </div>
                  {(ev.createdBy === currentUserId || canCreateGlobal) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleDelete(ev.id);
                      }}
                      className="text-slate-400 hover:text-red-600 p-1 shrink-0"
                      title="Удалить"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </Link>
              );
            })
          )}
        </div>
      </CardContent>
    </Card>
  );
}
