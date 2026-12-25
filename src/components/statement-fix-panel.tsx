'use client';

import {
  AlertTriangle,
  Download,
  GitMerge,
  History,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface DuplicateGroupItem {
  groupName: string;
  semester: number;
  subgroup: number;
  canAutoMerge: boolean;
  manualReason: string | null;
  items: Array<{
    streamId: string;
    code: string;
    subjectName: string;
    hoursTotal: number;
    teacherName: string;
    gradesCount: number;
    schedulesCount: number;
    statementsCount: number;
    filledStatementsCount: number;
    statementNumbers: string[];
  }>;
}

interface SnapshotItem {
  id: string;
  kind: 'METADATA_FIX' | 'MERGE_DUPLICATES';
  label: string;
  createdAt: string;
  actorName: string;
  rolledBackAt: string | null;
}

/**
 * Reusable Blocks Б-29 «Правка ведомости без изменения оценок» & Б-30 «Объединение дублей».
 * Superadmin-only UI with grade snapshot export, side-by-side duplicate merge, and 1-click rollback.
 */
export function StatementFixPanel() {
  const [groupFilter, setGroupFilter] = React.useState('МОПУАТО 9-25-1, МОПУАТО 9-25-2, МТОРАЭ 9-25-1');
  const [duplicates, setDuplicates] = React.useState<DuplicateGroupItem[]>([]);
  const [snapshots, setSnapshots] = React.useState<SnapshotItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = groupFilter.trim()
        ? `?mode=preview&groups=${encodeURIComponent(groupFilter.trim())}`
        : '?mode=preview';
      const res = await fetch(`/api/admin/statements-fix${qs}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось загрузить дубли');
        return;
      }
      setDuplicates(j.duplicateGroups || []);
      setSnapshots(j.snapshots || []);
    } catch {
      setError('Ошибка сети');
    } finally {
      setLoading(false);
    }
  }, [groupFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function mergeOneGroup(dup: DuplicateGroupItem) {
    // Pick primary: filled statement > has schedules > first
    const sorted = [...dup.items].sort((a, b) => {
      if (b.filledStatementsCount !== a.filledStatementsCount) {
        return b.filledStatementsCount - a.filledStatementsCount;
      }
      if (b.statementsCount !== a.statementsCount) {
        return b.statementsCount - a.statementsCount;
      }
      return b.schedulesCount - a.schedulesCount;
    });
    const primary = sorted[0];
    const extras = sorted.slice(1);
    if (!primary || extras.length === 0) return;

    if (
      !confirm(
        `Объединить дубли в ${dup.groupName}?\nОсновная запись: «${primary.subjectName}» (${primary.teacherName})\nВ архив (без удаления): ${extras.map((e) => `«${e.subjectName}» (${e.teacherName})`).join(', ')}`
      )
    ) {
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/statements-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MERGE_DUPLICATES',
          label: `Объединение дублей: ${dup.groupName} (${primary.subjectName})`,
          pairs: extras.map((e) => ({
            primaryStreamId: primary.streamId,
            duplicateStreamId: e.streamId,
          })),
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка объединения');
        return;
      }
      setNotice(
        `Архивировано дублей: ${j.archivedCount}, перенесено занятий: ${j.movedSchedules}. Доступен откат.`
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function rollback(snapshotId: string) {
    if (!confirm('Отменить операцию и восстановить исходное состояние?')) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/statements-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ROLLBACK_FIX', snapshotId }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка отката');
        return;
      }
      setNotice(j.message || 'Откат выполнен');
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B2A41] flex items-center gap-2">
            <GitMerge className="h-5 w-5 text-[#C9511B]" />
            Правка ведомостей без изменения оценок (Б-29) и дубли (Б-30)
          </h2>
          <p className="text-xs text-slate-500">
            Выгрузка «Оценки до / после.xlsx», объединение дублей без удаления из БД (физра 1 и 2 подгр. дублем не считаются) и откат.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/admin/statements-fix?mode=export_grades&groups=${encodeURIComponent(groupFilter.trim())}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="h-3.5 w-3.5" />
            Выгрузить «Оценки.xlsx»
          </a>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Обновить
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          placeholder="Фильтр групп через запятую (пусто = весь колледж)"
          className="bg-white h-9 max-w-xl"
        />
        <Button type="button" size="sm" onClick={() => void load()} className="bg-[#1B2A41] text-white h-9">
          Найти дубли
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <Card className="border-slate-200">
        <CardHeader className="pb-2 border-b border-slate-100">
          <CardTitle className="text-sm font-extrabold text-[#1B2A41]">
            Найденные дубли потоков ({loading ? '...' : duplicates.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-3 space-y-3">
          {!loading && duplicates.length === 0 ? (
            <p className="text-xs text-slate-500">По выбранному фильтру дублей потоков не найдено.</p>
          ) : (
            duplicates.map((dup, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-[#1B2A41] text-sm">{dup.groupName}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold">
                      {dup.semester} сем.{dup.subgroup > 0 ? ` · Подгр. ${dup.subgroup}` : ''}
                    </span>
                    {!dup.canAutoMerge && dup.manualReason && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                        <AlertTriangle className="h-3 w-3" />
                        Решить вручную: {dup.manualReason}
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || !dup.canAutoMerge}
                    onClick={() => void mergeOneGroup(dup)}
                    className="h-7 text-xs bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                  >
                    <GitMerge className="h-3 w-3" />
                    Объединить (в архив)
                  </Button>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {dup.items.map((it) => (
                    <div
                      key={it.streamId}
                      className={`rounded-lg border p-2 text-xs ${
                        it.filledStatementsCount > 0
                          ? 'border-emerald-300 bg-emerald-50/40'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <p className="font-bold text-[#1B2A41]">{it.subjectName}</p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {it.teacherName} · {it.hoursTotal} ч · Занятий: {it.schedulesCount} · Оценок: {it.gradesCount}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Ведомости: {it.statementNumbers.length > 0 ? it.statementNumbers.join(', ') : 'нет'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {snapshots.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader className="pb-2 border-b border-slate-100">
            <CardTitle className="text-xs font-extrabold text-[#1B2A41] flex items-center gap-1.5">
              <History className="h-4 w-4 text-[#C9511B]" />
              История правок и откатов (Б-29 / Б-30)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3 space-y-2 text-xs">
            {snapshots.map((sn) => (
              <div key={sn.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 px-3 py-2 bg-white">
                <div>
                  <p className="font-bold text-[#1B2A41]">{sn.label}</p>
                  <p className="text-[11px] text-slate-500">
                    {sn.actorName} · {new Date(sn.createdAt).toLocaleString('ru-RU')}
                    {sn.rolledBackAt ? ` · Отменено` : ''}
                  </p>
                </div>
                {!sn.rolledBackAt && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    className="h-7 text-xs border-red-200 text-red-700 hover:bg-red-50"
                    onClick={() => void rollback(sn.id)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Откатить
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
