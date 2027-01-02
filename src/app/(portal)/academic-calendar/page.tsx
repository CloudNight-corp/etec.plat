'use client';

import { CalendarRange, CheckCircle2, ChevronDown, Plus, Printer, Trash2, XCircle } from 'lucide-react';
import * as React from 'react';
import { GroupCalendarMatrix } from '@/components/group-calendar-matrix';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ResponsiveTable } from '@/components/ui/responsive-table';

interface CalItem {
  id: string;
  title: string;
  description: string | null;
  eventType: string;
  startDate: string;
  endDate: string | null;
  academicYear: string;
  semester: number | null;
}

interface ProposalItem {
  id: string;
  title: string;
  description: string | null;
  eventType: string;
  startDate: string;
  endDate: string | null;
  semester: number;
  proposedByName: string;
  createdAt: string;
}

export default function AcademicCalendarPage() {
  const [events, setEvents] = React.useState<CalItem[]>([]);
  const [proposals, setProposals] = React.useState<ProposalItem[]>([]);
  const [canEditDirectly, setCanEditDirectly] = React.useState(false);
  const [canPropose, setCanPropose] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [expandedEventId, setExpandedEventId] = React.useState<string | null>(null);
  const [calTab, setCalTab] = React.useState<'GROUPS' | 'COLLEGE'>('GROUPS');

  // Form state (Dispatcher edits directly; Dept Head proposes for approval)
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [eventType, setEventType] = React.useState<'PK' | 'EXAM' | 'ACADEMIC' | 'TESTING' | 'EVENT'>('EXAM');
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = React.useState('');
  const [semester, setSemester] = React.useState(1);

  const load = React.useCallback(async () => {
    const res = await fetch('/api/calendar-events?academicOnly=1', { cache: 'no-store' });
    if (res.ok) {
      const j = await res.json();
      setEvents(j.events || []);
      setProposals(j.proposals || []);
      setCanEditDirectly(Boolean(j.canEditDirectly));
      setCanPropose(Boolean(j.canPropose));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    const res = await fetch('/api/calendar-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        description,
        eventType,
        startDate,
        endDate: endDate || undefined,
        semester,
        isAcademicCalendar: true,
      }),
    });
    const j = await res.json();
    if (res.ok) {
      setTitle('');
      setDescription('');
      setEndDate('');
      setNotice(
        j.proposed
          ? 'Изменение отправлено диспетчеру расписания на утверждение.'
          : 'Событие добавлено в академический календарь.'
      );
      await load();
    }
  }

  async function handleReview(proposalId: string, decision: 'APPROVE' | 'REJECT') {
    const res = await fetch('/api/calendar-events', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proposalId, decision }),
    });
    if (res.ok) {
      setNotice(
        decision === 'APPROVE'
          ? 'Изменение утверждено и опубликовано для всех ролей.'
          : 'Предложение отклонено.'
      );
      await load();
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Удалить событие из академического календаря?')) return;
    await fetch(`/api/calendar-events?id=${id}`, { method: 'DELETE' });
    await load();
  }

  const sem1 = events.filter((e) => e.semester === 1 || e.semester === null);
  const sem2 = events.filter((e) => e.semester === 2);

  function formatShortDateRange(start: string, end: string | null) {
    const fmt = (iso: string) =>
      new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    return end ? `${fmt(start)} – ${fmt(end)}` : fmt(start);
  }

  const renderSemester = (heading: string, items: CalItem[]) => (
    <Card className="border-slate-200 overflow-hidden">
      <CardHeader className="border-b py-3 bg-[#F7F9FC]">
        <CardTitle className="text-sm font-bold text-[#182840]">{heading}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <ResponsiveTable
          items={items}
          getKey={(ev) => ev.id}
          emptyState={
            <p className="p-5 text-center text-xs text-slate-400">
              Данные по семестру не заполнены.
            </p>
          }
          renderMobileCard={(ev) => {
            const nowTs = Date.now();
            const startTs = new Date(ev.startDate).getTime();
            const endTs = ev.endDate
              ? new Date(ev.endDate).getTime() + 24 * 3600 * 1000
              : startTs + 24 * 3600 * 1000;
            const durationDays = (endTs - startTs) / (24 * 3600 * 1000);
            const isActive = durationDays <= 25 && startTs <= nowTs && endTs >= nowTs;
            const isSoon = startTs > nowTs && startTs <= nowTs + 14 * 24 * 3600 * 1000;
            const isOpen = expandedEventId === ev.id;
            return (
              <button
                type="button"
                onClick={() => setExpandedEventId(isOpen ? null : ev.id)}
                className={`w-full text-left rounded-xl border p-3.5 min-h-[44px] transition ${
                  isActive || isSoon
                    ? 'border-amber-200 bg-amber-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(isActive || isSoon) && (
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-900">
                          {isActive ? 'Идёт сейчас' : 'Скоро'}
                        </span>
                      )}
                      <Badge
                        variant={
                          ev.eventType === 'EXAM'
                            ? 'destructive'
                            : ev.eventType === 'PK'
                            ? 'default'
                            : 'secondary'
                        }
                        className="text-[10px]"
                      >
                        {ev.eventType === 'EXAM'
                          ? 'Сессия'
                          : ev.eventType === 'PK'
                          ? 'Рубежный контроль'
                          : 'Учебный период'}
                      </Badge>
                    </div>
                    <p className="font-bold text-sm text-[#182840] leading-snug">{ev.title}</p>
                    <p className="text-xs font-semibold text-slate-500">
                      {formatShortDateRange(ev.startDate, ev.endDate)}
                    </p>
                  </div>
                  {ev.description && (
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform mt-1 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </div>
                {isOpen && ev.description && (
                  <p className="mt-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                    {ev.description}
                  </p>
                )}
              </button>
            );
          }}
          renderDesktopTable={() => (
            <table className="w-full text-xs sm:text-sm min-w-[540px]">
          <thead className="bg-slate-50 border-b text-xs text-slate-500">
            <tr>
              <th className="p-3 text-left">Этап учебного процесса</th>
              <th className="p-3 text-center">Тип</th>
              <th className="p-3 text-center">Начало</th>
              <th className="p-3 text-center">Окончание</th>
              {canEditDirectly && <th className="p-3 text-right w-12" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-5 text-center text-xs text-slate-400">
                  Данные по семестру не заполнены.
                </td>
              </tr>
            ) : (
              items.map((ev) => {
                const nowTs = Date.now();
                const startTs = new Date(ev.startDate).getTime();
                const endTs = ev.endDate
                  ? new Date(ev.endDate).getTime() + 24 * 3600 * 1000
                  : startTs + 24 * 3600 * 1000;
                const durationDays = (endTs - startTs) / (24 * 3600 * 1000);
                // TZ 2.3: Never mark whole-semester events (>25 days) as "Идёт сейчас"
                const isActive = durationDays <= 25 && startTs <= nowTs && endTs >= nowTs;
                const isSoon = startTs > nowTs && startTs <= nowTs + 14 * 24 * 3600 * 1000;
                const urgent = ev.eventType === 'EXAM' || ev.eventType === 'PK';
                return (
                  <tr key={ev.id} className={isActive || isSoon ? 'bg-amber-50/30' : ''}>
                    <td className="p-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        {(isActive || isSoon) && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              urgent
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {isActive ? 'Идёт сейчас' : 'Скоро'}
                          </span>
                        )}
                        <p className="font-bold text-[#182840]">{ev.title}</p>
                      </div>
                      {ev.description && (
                        <p className="text-xs text-slate-500 mt-0.5">{ev.description}</p>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      <Badge
                        variant={
                          ev.eventType === 'EXAM'
                            ? 'destructive'
                            : ev.eventType === 'PK'
                            ? 'default'
                            : 'secondary'
                        }
                      >
                        {ev.eventType === 'EXAM'
                          ? 'Сессия'
                          : ev.eventType === 'PK'
                          ? 'Рубежный контроль'
                          : 'Учебный период'}
                      </Badge>
                    </td>
                    <td className="p-3 text-center font-semibold text-xs tabular-nums">
                      {new Date(ev.startDate).toLocaleDateString('ru-RU')}
                    </td>
                    <td className="p-3 text-center font-semibold text-xs tabular-nums">
                      {ev.endDate ? new Date(ev.endDate).toLocaleDateString('ru-RU') : '—'}
                    </td>
                    {canEditDirectly && (
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDelete(ev.id)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Удалить событие"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
          )}
        />
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <CalendarRange className="h-6 w-6 text-[#EA580C]" />
            Академический календарь (2026–2027 уч. год)
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            График семестров, рубежных контролей, экзаменационных сессий и каникул ЕТЭК
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={calTab === 'GROUPS' ? 'default' : 'outline'}
            onClick={() => setCalTab('GROUPS')}
          >
            Календарь по группам
          </Button>
          <Button
            type="button"
            size="sm"
            variant={calTab === 'COLLEGE' ? 'default' : 'outline'}
            onClick={() => setCalTab('COLLEGE')}
          >
            Общие события колледжа ({events.length})
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4 mr-1" />
            Печать
          </Button>
        </div>
      </div>

      {calTab === 'GROUPS' && <GroupCalendarMatrix />}

      {calTab === 'COLLEGE' && (
        <div className="space-y-5">

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Pending Proposals from Dept Head for Dispatcher Approval (TZ 6.4) */}
      {proposals.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-[#182840]">
              Предложения на утверждение ({proposals.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {proposals.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-white p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-[#182840]">
                    {p.title}{' '}
                    <span className="font-normal text-slate-500">
                      ({new Date(p.startDate).toLocaleDateString('ru-RU')}
                      {p.endDate ? ` – ${new Date(p.endDate).toLocaleDateString('ru-RU')}` : ''},{' '}
                      {p.semester} сем.)
                    </span>
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    Предложил: {p.proposedByName}
                    {p.description ? ` · ${p.description}` : ''}
                  </p>
                </div>
                {canEditDirectly ? (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" onClick={() => void handleReview(p.id, 'APPROVE')}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Утвердить
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600"
                      onClick={() => void handleReview(p.id, 'REJECT')}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Отклонить
                    </Button>
                  </div>
                ) : (
                  <Badge variant="warning">Ожидает утверждения диспетчера</Badge>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Editor form ONLY for Dispatcher (direct) and Dept Head (proposal) */}
      {(canEditDirectly || canPropose) && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-sm font-bold text-[#182840]">
              {canEditDirectly
                ? 'Добавить событие в академический календарь'
                : 'Предложить изменение в календарь (уйдёт диспетчеру на утверждение)'}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Название этапа (напр., Зимняя сессия)"
                className="sm:col-span-2"
                required
              />
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as typeof eventType)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="PK">Рубежный контроль</option>
                <option value="EXAM">Экзаменационная сессия</option>
                <option value="ACADEMIC">Учебный период / каникулы</option>
                <option value="TESTING">Тестирование</option>
                <option value="EVENT">Мероприятие</option>
              </select>
              <select
                value={semester}
                onChange={(e) => setSemester(Number(e.target.value))}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value={1}>1 семестр</option>
                <option value={2}>2 семестр</option>
              </select>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                placeholder="Дата окончания"
              />
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Примечание (необязательно)"
              />
              <Button type="submit">
                <Plus className="h-4 w-4" />
                {canEditDirectly ? 'Добавить' : 'Отправить диспетчеру'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5">
        {renderSemester('1 семестр (Осенне-зимний, 15 недель)', sem1)}
        {renderSemester('2 семестр (Весенне-летний, 15 недель)', sem2)}
      </div>
        </div>
      )}
    </div>
  );
}
