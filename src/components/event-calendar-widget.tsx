'use client';

import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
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

function formatDateRange(startIso: string, endIso: string | null): string {
  const s = new Date(startIso);
  const sDay = s.getDate();
  const sMonth = s.toLocaleDateString('ru-RU', { month: 'short' }).replace(/\.$/, '');
  if (!endIso) return `${sDay} ${sMonth}.`;
  const e = new Date(endIso);
  if (s.toDateString() === e.toDateString()) return `${sDay} ${sMonth}.`;
  const eDay = e.getDate();
  const eMonth = e.toLocaleDateString('ru-RU', { month: 'short' }).replace(/\.$/, '');
  if (sMonth === eMonth) return `${sDay}–${eDay} ${sMonth}.`;
  return `${sDay} ${sMonth}. – ${eDay} ${eMonth}.`;
}

export function EventCalendarWidget({
  initialEvents,
  currentUserId,
  canCreateGlobal = false,
  canEdit = false,
  maxEvents = 3,
}: {
  initialEvents: CalendarEventItem[];
  currentUserId: string;
  canCreateGlobal?: boolean;
  canEdit?: boolean;
  maxEvents?: number;
}) {
  const [events, setEvents] = React.useState<CalendarEventItem[]>(initialEvents);
  const [showAdd, setShowAdd] = React.useState(false);
  const [title, setTitle] = React.useState('');
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [eventType, setEventType] = React.useState<CalendarEventItem['eventType']>(
    canCreateGlobal ? 'EVENT' : 'PERSONAL'
  );
  const [saving, setSaving] = React.useState(false);

  const nowTs = Date.now();
  const in14DaysTs = nowTs + 14 * 24 * 60 * 60 * 1000;

  // TZ 2.3: Show only 3 nearest upcoming events on dashboards
  const prioritizedEvents = React.useMemo(() => {
    const activeOrFuture = events.filter((ev) => {
      const endTs = ev.endDate
        ? new Date(ev.endDate).getTime() + 24 * 3600 * 1000
        : new Date(ev.startDate).getTime() + 24 * 3600 * 1000;
      return endTs >= nowTs;
    });
    return (activeOrFuture.length > 0 ? activeOrFuture : events).slice(0, maxEvents);
  }, [events, nowTs, maxEvents]);

  function getStatusNote(ev: CalendarEventItem): string | null {
    const startTs = new Date(ev.startDate).getTime();
    const endTs = ev.endDate
      ? new Date(ev.endDate).getTime() + 24 * 3600 * 1000
      : startTs + 24 * 3600 * 1000;
    const durationDays = (endTs - startTs) / (24 * 3600 * 1000);
    // TZ 2.3: Do not tag semester-long events (e.g. "Начало 1 семестра") as "Идёт сейчас"
    if (durationDays <= 25 && startTs <= nowTs && endTs >= nowTs) return 'Идёт сейчас';
    if (startTs > nowTs && startTs <= in14DaysTs) return 'Скоро';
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
    <Card className="border-slate-200/90 overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-slate-100 py-3.5 px-5">
        <Link href="/academic-calendar" className="hover:opacity-80 transition">
          <CardTitle className="text-[15px] font-bold text-[#182840]">
            Академический календарь
          </CardTitle>
        </Link>
        {(canEdit || canCreateGlobal) && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="text-xs font-semibold text-[#D95B16] hover:underline"
          >
            {showAdd ? 'Отмена' : '+ Событие'}
          </button>
        )}
      </CardHeader>

      <CardContent className="p-0">
        {showAdd && (
          <form
            onSubmit={handleAdd}
            className="border-b border-slate-100 bg-[#F7F9FC] p-4 space-y-2.5"
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                placeholder="Название события..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="sm:col-span-2 bg-white h-9 text-xs"
              />
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="bg-white h-9 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={eventType}
                onChange={(e) =>
                  setEventType(e.target.value as CalendarEventItem['eventType'])
                }
                className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-[#182840]"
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
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? 'Сохранение...' : 'Сохранить'}
              </Button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {prioritizedEvents.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">Событий пока нет</p>
          ) : (
            prioritizedEvents.map((ev) => {
              const statusNote = getStatusNote(ev);
              return (
                <Link
                  key={ev.id}
                  href="/academic-calendar"
                  className="grid grid-cols-12 items-start gap-2 px-5 py-3 hover:bg-[#F7F9FC] transition-colors group"
                >
                  <div className="col-span-4 sm:col-span-3 text-xs font-semibold text-[#182840] pt-0.5 tabular-nums">
                    {formatDateRange(ev.startDate, ev.endDate)}
                  </div>
                  <div className="col-span-8 sm:col-span-9 flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-[#182840] leading-snug">
                        {ev.title}
                      </p>
                      {ev.description && (
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                          {ev.description}
                        </p>
                      )}
                      {statusNote && (
                        <p className="text-[11px] font-semibold text-[#D95B16] mt-1">
                          • {statusNote}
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
                        className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-600 p-1 shrink-0 transition"
                        title="Удалить"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </CardContent>
    </Card>
  );
}
