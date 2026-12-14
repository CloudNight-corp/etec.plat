'use client';

import {
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardList,
  GripVertical,
  Megaphone,
  Pencil,
  Plus,
  User,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Dictionary } from '@/lib/i18n';

export type WidgetId =
  | 'announcements'
  | 'todaySchedule'
  | 'journalSummary'
  | 'transcriptGpa'
  | 'activeAssignments';

export interface WidgetConfigItem {
  id: WidgetId;
  visible: boolean;
  order: number;
}

export interface StudentDashboardData {
  profile: {
    fullName: string;
    iin: string;
    avatarUrl: string | null;
    specialtyCode: string;
    specialtyName: string;
    qualificationName: string;
    course: number;
    subgroup: number;
    groupName: string;
    status: 'ACTIVE' | 'ACADEMIC_LEAVE' | 'EXPELLED' | 'GRADUATED';
    fundingType: 'STATE_GRANT' | 'PAID';
    gpa: number;
    recordBookNo: string | null;
    orders: Array<{
      id: string;
      number: string;
      date: string;
      type: string;
      reason: string;
    }>;
  };
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
    isPinned: boolean;
  }>;
  todaySchedule: Array<{
    id: string;
    pairNumber: number;
    startTime: string;
    endTime: string;
    subjectName: string;
    classType: string;
    teacherName: string;
    building: string;
    room: string;
    streamCode: string;
    weekType: string;
  }>;
  journalSummary: Array<{
    streamId: string;
    subjectName: string;
    currentAvg: number | null;
    pk1: number | null;
    pk2: number | null;
    rd: number | null;
  }>;
  semesterGpas: Array<{
    label: string;
    gpa: number;
    credits: number;
  }>;
  activeAssignments: Array<{
    id: string;
    title: string;
    subjectName: string;
    deadline: string;
    statusLabel: string;
  }>;
  initialWidgets: WidgetConfigItem[];
}

const DEFAULT_WIDGETS: WidgetConfigItem[] = [
  { id: 'announcements', visible: true, order: 0 },
  { id: 'todaySchedule', visible: true, order: 1 },
  { id: 'journalSummary', visible: true, order: 2 },
  { id: 'transcriptGpa', visible: true, order: 3 },
  { id: 'activeAssignments', visible: true, order: 4 },
];

export function StudentDashboard({
  data,
  dict,
}: {
  data: StudentDashboardData;
  dict: Dictionary;
}) {
  const router = useRouter();
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [editMode, setEditMode] = React.useState(false);
  const [restoreOpen, setRestoreOpen] = React.useState(false);
  const [draggedId, setDraggedId] = React.useState<WidgetId | null>(null);
  const [widgets, setWidgets] = React.useState<WidgetConfigItem[]>(() => {
    const raw =
      data.initialWidgets && data.initialWidgets.length > 0
        ? data.initialWidgets
        : DEFAULT_WIDGETS;
    return [...raw].sort((a, b) => a.order - b.order);
  });

  async function persistWidgets(next: WidgetConfigItem[]) {
    const normalized = next.map((w, idx) => ({ ...w, order: idx }));
    setWidgets(normalized);
    await fetch('/api/profile/widgets', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ widgets: normalized }),
    }).catch(() => {});
  }

  function hideWidget(id: WidgetId) {
    const next = widgets.map((w) => (w.id === id ? { ...w, visible: false } : w));
    void persistWidgets(next);
  }

  function restoreWidget(id: WidgetId) {
    const next = widgets.map((w) => (w.id === id ? { ...w, visible: true } : w));
    void persistWidgets(next);
  }

  function moveWidget(id: WidgetId, direction: -1 | 1) {
    const visibleList = widgets.filter((w) => w.visible);
    const hiddenList = widgets.filter((w) => !w.visible);
    const idx = visibleList.findIndex((w) => w.id === id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= visibleList.length) return;
    const copy = [...visibleList];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    void persistWidgets([...copy, ...hiddenList]);
  }

  function handleDrop(targetId: WidgetId) {
    if (!draggedId || draggedId === targetId) return;
    const copy = [...widgets];
    const fromIdx = copy.findIndex((w) => w.id === draggedId);
    const toIdx = copy.findIndex((w) => w.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setDraggedId(null);
    void persistWidgets(copy);
  }

  const visibleWidgets = widgets.filter((w) => w.visible);
  const hiddenWidgets = widgets.filter((w) => !w.visible);

  const initials = data.profile.fullName
    .split(' ')
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();

  const renderWidgetBody = (id: WidgetId) => {
    switch (id) {
      case 'announcements':
        return (
          <div className="space-y-2.5">
            {data.announcements.length === 0 ? (
              <p className="text-sm text-slate-500">{dict.common.noData}</p>
            ) : (
              data.announcements.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                    {a.isPinned && <Badge variant="default">Важно</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{a.body}</p>
                </div>
              ))
            )}
          </div>
        );

      case 'todaySchedule':
        return (
          <div className="space-y-2.5">
            {data.todaySchedule.length === 0 ? (
              <p className="text-sm text-slate-500">
                Сегодня занятий нет.{' '}
                <Link href="/schedule" className="text-etec-600 underline font-semibold">
                  Полное расписание
                </Link>
              </p>
            ) : (
              data.todaySchedule.map((s) => (
                <div
                  key={s.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div>
                    <p className="text-xs font-bold text-etec-700">
                      {s.pairNumber} пара • {s.startTime}–{s.endTime}
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {s.subjectName}
                    </p>
                    <p className="text-xs text-slate-600">
                      {s.teacherName} • {s.building}, ауд. {s.room}
                    </p>
                  </div>
                  <Badge variant="outline">{s.streamCode}</Badge>
                </div>
              ))
            )}
          </div>
        );

      case 'journalSummary':
        return (
          <div className="space-y-2">
            {data.journalSummary.map((j) => (
              <div
                key={j.streamId}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5"
              >
                <div className="min-w-0 pr-2">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {j.subjectName}
                  </p>
                  <p className="text-xs text-slate-500">
                    РК1: {j.pk1 ?? '—'} • РК2: {j.pk2 ?? '—'} • РД: {j.rd ?? '—'}
                  </p>
                </div>
                <Badge variant="secondary" className="shrink-0 text-sm font-bold">
                  {j.currentAvg !== null ? `${j.currentAvg}` : '—'}
                </Badge>
              </div>
            ))}
            <Link
              href="/journal"
              className="inline-block text-xs font-bold text-etec-600 hover:underline pt-1"
            >
              Открыть полный журнал →
            </Link>
          </div>
        );

      case 'transcriptGpa':
        return (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-900 p-4 text-white">
              <div>
                <p className="text-xs text-slate-300">{dict.student.cumulativeGpa}</p>
                <p className="font-display text-2xl font-extrabold tracking-tight mt-0.5">
                  {data.profile.gpa.toFixed(2)}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
                <Award className="h-5 w-5 text-etec-400" />
              </div>
            </div>
            {data.semesterGpas.map((sg) => (
              <div
                key={sg.label}
                className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
              >
                <span className="font-semibold text-slate-700">{sg.label}</span>
                <span className="font-bold text-etec-700">
                  GPA {sg.gpa.toFixed(2)} ({sg.credits} кр.)
                </span>
              </div>
            ))}
            <Link
              href="/transcript"
              className="inline-block text-xs font-bold text-etec-600 hover:underline"
            >
              Открыть транскрипт →
            </Link>
          </div>
        );

      case 'activeAssignments':
        return (
          <div className="space-y-2">
            {data.activeAssignments.length === 0 ? (
              <p className="text-sm text-slate-500">Нет активных заданий</p>
            ) : (
              data.activeAssignments.map((a) => (
                <Link
                  key={a.id}
                  href={`/assignments?id=${a.id}`}
                  className="block rounded-xl border border-slate-200 p-3 hover:border-etec-400 hover:bg-etec-50/40 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900 line-clamp-1">
                      {a.title}
                    </p>
                    <Badge variant="warning" className="shrink-0">
                      {a.statusLabel}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {a.subjectName} • до {new Date(a.deadline).toLocaleDateString('ru-RU')}
                  </p>
                </Link>
              ))
            )}
          </div>
        );
    }
  };

  const widgetMeta: Record<
    WidgetId,
    { title: string; href: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    announcements: { title: dict.student.widgets.announcements, href: '/mail', icon: Megaphone },
    todaySchedule: { title: dict.student.widgets.todaySchedule, href: '/schedule', icon: CalendarDays },
    journalSummary: { title: dict.student.widgets.journalSummary, href: '/journal', icon: BookOpen },
    transcriptGpa: { title: dict.student.widgets.transcriptGpa, href: '/transcript', icon: Award },
    activeAssignments: { title: dict.student.widgets.activeAssignments, href: '/assignments', icon: ClipboardList },
  };

  return (
    <div className="space-y-6 relative pb-12">
      {/* Student Profile Card (Minimalist Architectural Card) */}
      <Card
        onClick={() => setProfileOpen(true)}
        className="relative overflow-hidden cursor-pointer border-slate-200/80 bg-white transition-all hover:border-slate-300 hover:shadow-md"
      >
        <div className="absolute inset-y-0 left-0 w-1 bg-etec-600" />
        <CardContent className="p-5 pl-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-lg font-extrabold text-white shadow-xs">
              {initials}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
                  {data.profile.fullName}
                </h1>
                <Badge variant="success">
                  {dict.student.statuses[data.profile.status]}
                </Badge>
              </div>
              <p className="text-sm font-medium text-slate-600 mt-0.5">
                {data.profile.specialtyCode} — {data.profile.specialtyName}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {data.profile.course} курс • Группа{' '}
                <strong className="text-slate-700">{data.profile.groupName}</strong> (Подгруппа{' '}
                {data.profile.subgroup}) • Нажмите для карточки и приказов
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:flex-col sm:items-end gap-0.5 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {dict.student.cumulativeGpa}
            </span>
            <span className="font-display text-2xl font-extrabold text-slate-900 tabular-nums">
              {data.profile.gpa.toFixed(2)}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Widget Toolbar with Pencil Icon */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-extrabold text-slate-900">
          Персональная лента виджетов
        </h2>
        <Button
          type="button"
          variant={editMode ? 'default' : 'outline'}
          size="sm"
          onClick={() => setEditMode((v) => !v)}
          aria-label={dict.student.editWidgets}
        >
          {editMode ? (
            <>
              <Check className="h-4 w-4" />
              {dict.student.doneEditing}
            </>
          ) : (
            <>
              <Pencil className="h-4 w-4 text-etec-600" />
              {dict.student.editWidgets}
            </>
          )}
        </Button>
      </div>

      {/* Customizable Drag-and-Drop Widget Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {visibleWidgets.map((w, idx) => {
          const meta = widgetMeta[w.id];
          const Icon = meta.icon;
          return (
            <Card
              key={w.id}
              draggable={editMode}
              onDragStart={() => setDraggedId(w.id)}
              onDragOver={(e) => {
                if (editMode) e.preventDefault();
              }}
              onDrop={() => handleDrop(w.id)}
              onClick={(e) => {
                if (editMode) return;
                const target = e.target as HTMLElement | null;
                if (target?.closest('a, button, input, select, textarea')) return;
                router.push(meta.href);
              }}
              className={`border-slate-200 transition ${
                editMode
                  ? 'border-dashed border-2 border-etec-400 cursor-grab active:cursor-grabbing bg-orange-50/20'
                  : 'cursor-pointer hover:border-etec-300/90 hover:shadow-md'
              }`}
            >
              <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  {editMode && <GripVertical className="h-4 w-4 text-etec-500" />}
                  <Icon className="h-4 w-4 text-etec-600" />
                  {meta.title}
                </CardTitle>
                {!editMode && <ChevronRight className="h-4 w-4 text-slate-400" />}
                {editMode && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveWidget(w.id, -1)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      title="Вверх"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === visibleWidgets.length - 1}
                      onClick={() => moveWidget(w.id, 1)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      title="Вниз"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => hideWidget(w.id)}
                      className="rounded-md bg-red-50 p-1 text-red-600 hover:bg-red-100"
                      title="Скрыть виджет"
                      aria-label={`Скрыть ${meta.title}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </CardHeader>
              <CardContent>{renderWidgetBody(w.id)}</CardContent>
            </Card>
          );
        })}
      </div>

      {/* Bottom-right "+" Floating Action Button to restore hidden widgets */}
      {(editMode || hiddenWidgets.length > 0) && (
        <div className="fixed bottom-20 right-5 z-30 lg:bottom-6">
          <Button
            type="button"
            size="lg"
            className="h-14 w-14 rounded-full shadow-xl p-0"
            onClick={() => setRestoreOpen(true)}
            title={dict.student.restoreWidgets}
            aria-label={dict.student.restoreWidgets}
          >
            <Plus className="h-6 w-6" />
          </Button>
        </div>
      )}

      {/* Expanded Profile Modal (IIN, Funding Type, Order History) */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <User className="h-5 w-5 text-etec-600" />
              {dict.student.profileCard}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-etec-50/70 p-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">ФИО</p>
                <p className="font-bold text-slate-900">{data.profile.fullName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{dict.student.iin}</p>
                <p className="font-bold text-slate-900">{data.profile.iin}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{dict.student.funding}</p>
                <p className="font-bold text-etec-700">
                  {data.profile.fundingType === 'STATE_GRANT'
                    ? dict.student.stateGrant
                    : dict.student.paid}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Квалификация</p>
                <p className="font-bold text-slate-900">
                  {data.profile.qualificationName}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-2">
                {dict.student.orderHistory}
              </h4>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {data.profile.orders.length === 0 ? (
                  <p className="text-xs text-slate-500">Приказов нет</p>
                ) : (
                  data.profile.orders.map((o) => (
                    <div
                      key={o.id}
                      className="rounded-xl border border-slate-200 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>Приказ {o.number} ({o.type})</span>
                        <span className="text-slate-500">
                          {new Date(o.date).toLocaleDateString('ru-RU')}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{o.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Restore Hidden Widgets Dialog */}
      <Dialog open={restoreOpen} onOpenChange={setRestoreOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{dict.student.restoreWidgets}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {hiddenWidgets.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                Все доступные виджеты уже отображаются на главном экране.
              </p>
            ) : (
              hiddenWidgets.map((w) => {
                const meta = widgetMeta[w.id];
                return (
                  <div
                    key={w.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                  >
                    <span className="text-sm font-semibold text-slate-900">
                      {meta.title}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => {
                        restoreWidget(w.id);
                      }}
                    >
                      <Plus className="h-4 w-4" />
                      Восстановить
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
