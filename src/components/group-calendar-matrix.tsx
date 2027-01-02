'use client';

import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Copy,
  Download,
  History,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  STAGE_META,
  type CalendarStageItem,
  type ExtendedStageKind,
} from '@/lib/group-calendar';

interface WeekCol {
  weekIndex: number;
  mondayIso: string;
  sundayIso: string;
  label: string;
  monthLabel: string;
}

interface GroupCalendarRow {
  id: string;
  name: string;
  course: number;
  language: string;
  specialtyCode: string;
  specialtyName: string;
  activeStudentsCount: number;
  periods: CalendarStageItem[];
  hasPublishedData: boolean;
  theoryWeeksSem1: number;
  theoryWeeksSem2: number;
  today: {
    currentLabel: string;
    summaryText: string;
    isTeachingDay: boolean;
    nextLabel: string | null;
    nextStartDate: string | null;
  };
}

interface CalendarApiResponse {
  academicYear: string;
  todayIso: string;
  canEdit: boolean;
  hasDraft: boolean;
  draftUpdatedAt: string | null;
  draftUpdatedByName: string | null;
  holidays: string[];
  weeks: WeekCol[];
  todaySummary: { theory: number; practice: number; session: number; vacation: number };
  groups: GroupCalendarRow[];
  graduatedGroups: string[];
  history: Array<{ id: string; publishedAt: string; actorName: string; summary: string }>;
}

const ALL_STAGE_KINDS: ExtendedStageKind[] = [
  'THEORY',
  'PO',
  'UP',
  'PP',
  'AA',
  'IA',
  'VACATION',
  'GRADUATION',
];

/**
 * Б-67: Компонент «Календарь группы» — матрица (группы × недели с закреплённым столбцом)
 * на компьютере и компактный список «сейчас / дальше» на телефоне без горизонтальной прокрутки.
 */
export function GroupCalendarMatrix() {
  const [data, setData] = React.useState<CalendarApiResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [courseFilter, setCourseFilter] = React.useState<string>('ALL');
  const [halfFilter, setHalfFilter] = React.useState<'ALL' | '1' | '2'>('ALL');
  const [search, setSearch] = React.useState('');

  // Editing state (DISPATCHER / ADMIN)
  const [editingGroup, setEditingGroup] = React.useState<GroupCalendarRow | null>(null);
  const [editPeriods, setEditPeriods] = React.useState<CalendarStageItem[]>([]);
  const [copyFromGroup, setCopyFromGroup] = React.useState('');
  const [impactPreview, setImpactPreview] = React.useState<{ summaryLines: string[] } | null>(null);
  const [showHistory, setShowHistory] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/academic-calendar/groups', { cache: 'no-store' });
      if (res.ok) {
        const j = (await res.json()) as CalendarApiResponse;
        setData(j);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const visibleWeeks = React.useMemo(() => {
    if (!data) return [];
    if (halfFilter === '1') return data.weeks.filter((w) => w.mondayIso < '2027-01-01');
    if (halfFilter === '2') return data.weeks.filter((w) => w.mondayIso >= '2027-01-01');
    return data.weeks;
  }, [data, halfFilter]);

  const filteredGroups = React.useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.groups.filter((g) => {
      if (courseFilter !== 'ALL' && String(g.course) !== courseFilter) return false;
      if (q && !g.name.toLowerCase().includes(q) && !g.specialtyCode.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data, courseFilter, search]);

  function openEditor(grp: GroupCalendarRow) {
    setEditingGroup(grp);
    setEditPeriods(grp.periods.map((p) => ({ ...p })));
    setCopyFromGroup('');
    setError('');
    setNotice('');
  }

  async function saveGroupDraft() {
    if (!data || !editingGroup) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const nextMap: Record<string, CalendarStageItem[]> = {};
      for (const g of data.groups) {
        nextMap[g.name] = g.name === editingGroup.name ? editPeriods : g.periods;
      }
      const res = await fetch('/api/academic-calendar/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SAVE_DRAFT',
          academicYear: data.academicYear,
          groups: nextMap,
          holidays: data.holidays,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка сохранения черновика');
        return;
      }
      setEditingGroup(null);
      setNotice(
        j.warnings?.length
          ? `Черновик сохранён с предупреждениями: ${j.warnings.slice(0, 2).join('; ')}`
          : 'Черновик календаря сохранён. До публикации преподаватели и студенты видят прежний календарь.'
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function requestImpactPreview() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/academic-calendar/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PREVIEW_PUBLISH' }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось рассчитать последствия');
        return;
      }
      setImpactPreview(j.impact);
    } finally {
      setBusy(false);
    }
  }

  async function publishDraft() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/academic-calendar/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PUBLISH_DRAFT' }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка публикации');
        return;
      }
      setImpactPreview(null);
      setNotice('Календарь опубликован и обновлён для расписания, журнала, преподавателей и студентов!');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function rollbackSnapshot(snapshotId: string) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/academic-calendar/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ROLLBACK_HISTORY', snapshotId }),
      });
      if (res.ok) {
        setNotice('Календарь откачен к выбранной версии.');
        setShowHistory(false);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading || !data) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-xs text-slate-500">
          Загрузка календаря по группам...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top summary & actions */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-extrabold text-[#182840] flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#EA580C]" />
                График учебного процесса по группам ({data.academicYear})
              </CardTitle>
              <p className="text-xs text-slate-600 mt-1">
                Сейчас на теории <strong>{data.todaySummary.theory}</strong> гр., на практике{' '}
                <strong>{data.todaySummary.practice}</strong>, сессия{' '}
                <strong>{data.todaySummary.session}</strong>, каникулы{' '}
                <strong>{data.todaySummary.vacation}</strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" asChild>
                <a href="/api/academic-calendar/groups?export=xlsx">
                  <Download className="h-3.5 w-3.5 mr-1" />
                  Скачать Excel
                </a>
              </Button>
              {data.canEdit && data.history.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowHistory((v) => !v)}
                >
                  <History className="h-3.5 w-3.5 mr-1" />
                  История ({data.history.length})
                </Button>
              )}
              {data.canEdit && data.hasDraft && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => void requestImpactPreview()}
                >
                  <Send className="h-3.5 w-3.5 mr-1" />
                  Опубликовать черновик
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {data.hasDraft && data.canEdit && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              Есть неопубликованный черновик ({data.draftUpdatedByName || 'диспетчер'}). Преподаватели и студенты пока видят прежний календарь.
            </div>
          )}

          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              {error}
            </div>
          )}

          {/* Impact preview before publish («Что изменится») */}
          {impactPreview && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5">
              <p className="text-sm font-extrabold text-[#182840]">Что изменится после публикации:</p>
              <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                {impactPreview.summaryLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => void publishDraft()}
                >
                  Подтвердить и опубликовать
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setImpactPreview(null)}>
                  Отмена
                </Button>
              </div>
            </div>
          )}

          {/* History & Rollback */}
          {showHistory && data.history.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
              <p className="text-xs font-bold text-slate-700">История публикаций (можно откатить):</p>
              {data.history.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-2 text-xs bg-white rounded border border-slate-200 px-3 py-1.5">
                  <span>
                    <strong>{new Date(h.publishedAt).toLocaleString('ru-RU')}</strong> · {h.actorName} · {h.summary}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    disabled={busy}
                    onClick={() => void rollbackSnapshot(h.id)}
                  >
                    <RotateCcw className="h-3 w-3 mr-1" />
                    Отменить
                  </Button>
                </div>
              ))}
            </div>
          )}

          {/* Filters & Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск группы..."
                className="h-8 w-44 text-xs"
              />
              <select
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
              >
                <option value="ALL">Все курсы</option>
                <option value="1">1 курс</option>
                <option value="2">2 курс</option>
                <option value="3">3 курс</option>
                <option value="4">4 курс</option>
              </select>
              <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-xs">
                {(['ALL', '1', '2'] as const).map((hf) => (
                  <button
                    key={hf}
                    type="button"
                    onClick={() => setHalfFilter(hf)}
                    className={`px-2.5 py-1 font-medium ${
                      halfFilter === hf ? 'bg-[#182840] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {hf === 'ALL' ? 'Весь год' : `${hf} полугодие`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {ALL_STAGE_KINDS.map((k) => (
                <span
                  key={k}
                  className="inline-flex items-center rounded px-1.5 py-0.5 font-bold"
                  style={{ backgroundColor: STAGE_META[k].colorBg, color: STAGE_META[k].colorText }}
                >
                  {STAGE_META[k].short} — {STAGE_META[k].label}
                </span>
              ))}
            </div>
          </div>

          {/* Mobile view (< 768px): compact cards «сейчас / дальше», ZERO horizontal scroll */}
          <div className="md:hidden space-y-2">
            {filteredGroups.map((g) => (
              <div key={g.id} className="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-[#182840]">{g.name}</span>
                  <Badge variant={g.today.isTeachingDay ? 'default' : 'secondary'}>
                    {g.today.currentLabel}
                  </Badge>
                </div>
                <p className="text-xs text-slate-600">{g.today.summaryText}</p>
                <p className="text-[11px] text-slate-400">
                  Теория: 1 сем. — {g.theoryWeeksSem1} нед., 2 сем. — {g.theoryWeeksSem2} нед.
                </p>
              </div>
            ))}
          </div>

          {/* Desktop matrix (>= 768px): sticky group column + color-coded weeks */}
          <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-[#182840] text-white">
                  <th className="sticky left-0 z-20 bg-[#182840] p-2 text-left min-w-[140px] border-r border-slate-600">
                    Группа (теор. нед.)
                  </th>
                  {visibleWeeks.map((w) => {
                    const isCurrent = data.todayIso >= w.mondayIso && data.todayIso <= w.sundayIso;
                    return (
                      <th
                        key={w.mondayIso}
                        className={`p-1 text-center font-semibold min-w-[42px] border-r border-slate-700 ${
                          isCurrent ? 'bg-[#EA580C]' : ''
                        }`}
                        title={`${w.mondayIso} .. ${w.sundayIso}`}
                      >
                        <div className="text-[9px] opacity-80">{w.monthLabel}</div>
                        <div>{w.label}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredGroups.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="sticky left-0 z-10 bg-white p-2 border-r border-slate-200 font-semibold text-[#182840]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{g.name}</span>
                        {data.canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditor(g)}
                            className="text-[10px] text-[#EA580C] hover:underline shrink-0"
                          >
                            изм.
                          </button>
                        )}
                      </div>
                      <div className="text-[10px] font-normal text-slate-400">
                        {g.theoryWeeksSem1} / {g.theoryWeeksSem2} нед.
                      </div>
                    </td>
                    {visibleWeeks.map((w) => {
                      const stage = g.periods.find((p) => w.mondayIso <= p.end && w.sundayIso >= p.start);
                      const meta = stage ? STAGE_META[stage.kind] : null;
                      return (
                        <td
                          key={w.mondayIso}
                          onClick={data.canEdit ? () => openEditor(g) : undefined}
                          className={`p-1 text-center font-bold border-r border-slate-100 ${
                            data.canEdit ? 'cursor-pointer hover:opacity-80' : ''
                          }`}
                          style={
                            meta
                              ? { backgroundColor: meta.colorBg, color: meta.colorText }
                              : { backgroundColor: '#FAFAFA', color: '#CBD5E1' }
                          }
                          title={
                            stage
                              ? `${g.name}: ${meta?.label} (${stage.start}..${stage.end})${stage.note ? ` · ${stage.note}` : ''}`
                              : `${g.name}: Не указано`
                          }
                        >
                          {meta ? meta.short : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Group Stage Editor Modal/Card for Dispatcher & Admin */}
      {editingGroup && data.canEdit && (
        <Card className="border-[#182840] shadow-md">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-extrabold text-[#182840]">
                Редактирование этапов группы {editingGroup.name} (по дням)
              </CardTitle>
              <div className="flex items-center gap-2">
                <select
                  value={copyFromGroup}
                  onChange={(e) => setCopyFromGroup(e.target.value)}
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="">Скопировать из группы...</option>
                  {data.groups
                    .filter((g) => g.name !== editingGroup.name && g.periods.length > 0)
                    .map((g) => (
                      <option key={g.name} value={g.name}>
                        {g.name}
                      </option>
                    ))}
                </select>
                {copyFromGroup && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const src = data.groups.find((g) => g.name === copyFromGroup);
                      if (src) setEditPeriods(src.periods.map((p) => ({ ...p })));
                    }}
                  >
                    <Copy className="h-3.5 w-3.5 mr-1" />
                    Копировать
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {editPeriods.map((p, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-200">
                <select
                  value={p.kind}
                  onChange={(e) =>
                    setEditPeriods((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, kind: e.target.value as ExtendedStageKind } : x))
                    )
                  }
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold"
                >
                  {ALL_STAGE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {STAGE_META[k].short} — {STAGE_META[k].label}
                    </option>
                  ))}
                </select>
                <Input
                  type="date"
                  value={p.start}
                  onChange={(e) =>
                    setEditPeriods((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, start: e.target.value } : x))
                    )
                  }
                  className="h-8 text-xs"
                />
                <Input
                  type="date"
                  value={p.end}
                  onChange={(e) =>
                    setEditPeriods((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, end: e.target.value } : x))
                    )
                  }
                  className="h-8 text-xs"
                />
                <select
                  value={p.semester}
                  onChange={(e) =>
                    setEditPeriods((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, semester: Number(e.target.value) as 1 | 2 } : x))
                    )
                  }
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value={1}>1 полугодие</option>
                  <option value={2}>2 полугодие</option>
                </select>
                <Input
                  value={p.note || ''}
                  onChange={(e) =>
                    setEditPeriods((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x))
                    )
                  }
                  placeholder="Примечание"
                  className="h-8 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 text-red-600"
                  onClick={() => setEditPeriods((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setEditPeriods((prev) => [
                    ...prev,
                    { start: '2027-01-11', end: '2027-01-24', kind: 'THEORY', semester: 2, note: '' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Добавить этап
              </Button>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setEditingGroup(null)}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  className="bg-[#182840] text-white"
                  onClick={() => void saveGroupDraft()}
                >
                  <Save className="h-3.5 w-3.5 mr-1" />
                  Сохранить черновик
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
