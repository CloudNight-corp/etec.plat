'use client';

import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  GitBranch,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface RuleItem {
  id: string;
  code: string;
  name: string;
  groupPrefix: string;
  excludePrefixes: string[];
  minStudentsExclusive: number;
  partsCount: number;
}

interface PreviewStudent {
  studentId: string;
  fullName: string;
  previousSubgroup: number;
  nextSubgroup: number;
  changed: boolean;
  isManual: boolean;
  hasGradesOrStatements: boolean;
}

interface SplitGroupPreview {
  groupId: string;
  groupName: string;
  activeCount: number;
  nonActiveCount: number;
  parts: number[];
  changingCount: number;
  changingWithGradesCount: number;
  teachersBySubgroup: Record<number, string[]>;
  missingTeacherSubgroups: number[];
  hasApprovedOrSubmittedStatements: boolean;
  students: PreviewStudent[];
}

interface SubgroupsApiPayload {
  canEdit: boolean;
  rules: RuleItem[];
  activeRule: RuleItem | null;
  preview: {
    splitGroups: SplitGroupPreview[];
    notSplitGroups: Array<{
      groupId: string;
      groupName: string;
      activeCount: number;
      reason: 'BELOW_THRESHOLD' | 'EXCLUDED_PREFIX' | 'UNKNOWN_PREFIX';
      firstLetter: string;
      droppedBelowThresholdWarning: boolean;
    }>;
    unknownPrefixGroups: Array<{
      groupId: string;
      groupName: string;
      activeCount: number;
      firstLetter: string;
    }>;
    droppedBelowThresholdGroups: Array<{
      groupId: string;
      groupName: string;
      activeCount: number;
    }>;
    manualCheckGroups: Array<{
      groupId: string;
      groupName: string;
      firstLetter: string;
      activeCount: number;
      streams: Array<{
        streamId: string;
        subgroup: number;
        subjectName: string;
        teacherName: string;
        hoursTotal: number;
        statements: string[];
      }>;
    }>;
    duplicateStreams: Array<{
      groupName: string;
      semester: number;
      subgroup: number;
      streams: Array<{ streamId: string; subjectName: string; teacherName: string; hoursTotal: number }>;
    }>;
  } | null;
  snapshots: Array<{
    id: string;
    label: string;
    createdAt: string;
    rolledBackAt: string | null;
  }>;
}

/**
 * Reusable Block Б-28 «Деление на подгруппы» with Б-10 «Что изменится» preview & Б-09 rollback/audit.
 * Not hardcoded to PE: works with any SubgroupRule (e.g. PE > 20 "М", English > 24, etc.).
 */
export function SubgroupSplitManager({
  canEditProp = true,
}: {
  canEditProp?: boolean;
}) {
  const [data, setData] = React.useState<SubgroupsApiPayload | null>(null);
  const [selectedRuleId, setSelectedRuleId] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [expandedGroupId, setExpandedGroupId] = React.useState<string | null>(null);
  const [showCreateRule, setShowCreateRule] = React.useState(false);

  // Create new rule form (universal: e.g. English > 24)
  const [newCode, setNewCode] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newPattern, setNewPattern] = React.useState('');
  const [newPrefix, setNewPrefix] = React.useState('');
  const [newThreshold, setNewThreshold] = React.useState('24');
  const [newParts, setNewParts] = React.useState('2');

  const load = React.useCallback(async (ruleId?: string) => {
    setLoading(true);
    setError('');
    try {
      const qs = ruleId ? `?ruleId=${encodeURIComponent(ruleId)}` : '';
      const res = await fetch(`/api/admin/subgroups${qs}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось загрузить предпросмотр подгрупп');
        return;
      }
      setData(j);
      if (!ruleId && j.activeRule?.id) {
        setSelectedRuleId(j.activeRule.id);
      }
    } catch {
      setError('Ошибка сети при загрузке блока подгрупп');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(selectedRuleId || undefined);
  }, [load, selectedRuleId]);

  const canEdit = canEditProp && Boolean(data?.canEdit);

  async function applySplit(options?: { groupIds?: string[]; ignoreManual?: boolean }) {
    if (!data?.activeRule) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let res = await fetch('/api/admin/subgroups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'APPLY_SPLIT',
          ruleId: data.activeRule.id,
          groupIds: options?.groupIds,
          ignoreManual: options?.ignoreManual ?? false,
          confirmedWithExistingGrades: false,
        }),
      });
      let j = await res.json();
      if (res.status === 409 && j.needsConfirmation) {
        const ok = confirm(
          `${j.error}\n\nПродолжить деление? Существующие оценки и сданные/утверждённые ведомости НЕ изменятся, и всё деление можно будет отменить одной кнопкой.`
        );
        if (!ok) return;
        res = await fetch('/api/admin/subgroups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'APPLY_SPLIT',
            ruleId: data.activeRule.id,
            groupIds: options?.groupIds,
            ignoreManual: options?.ignoreManual ?? false,
            confirmedWithExistingGrades: true,
          }),
        });
        j = await res.json();
      }
      if (!res.ok) {
        setError(j.error || 'Ошибка деления');
        return;
      }
      setNotice(j.message || 'Деление выполнено');
      await load(data.activeRule.id);
    } finally {
      setBusy(false);
    }
  }

  async function manualMove(studentId: string, nextSubgroup: number) {
    if (!data?.activeRule) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/subgroups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MANUAL_MOVE_STUDENT',
          ruleId: data.activeRule.id,
          studentId,
          subgroup: nextSubgroup,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось перевести студента');
        return;
      }
      setNotice(j.message);
      await load(data.activeRule.id);
    } finally {
      setBusy(false);
    }
  }

  async function rollbackSnapshot(snapshotId: string) {
    if (!confirm('Отменить выбранное деление и вернуть все подгруппы в исходное состояние?')) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/subgroups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ROLLBACK_SNAPSHOT', snapshotId }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка отката');
        return;
      }
      setNotice(j.message);
      await load(selectedRuleId || undefined);
    } finally {
      setBusy(false);
    }
  }

  async function createRule(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/subgroups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_RULE',
          code: newCode.trim(),
          name: newName.trim(),
          subjectMatcher: {
            kind: 'NAME_PATTERNS',
            patterns: newPattern
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          },
          groupPrefix: newPrefix.trim(),
          excludePrefixes: newPrefix.trim() === 'М' ? ['К'] : [],
          minStudentsExclusive: Number(newThreshold) || 20,
          partsCount: Number(newParts) || 2,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось создать правило');
        return;
      }
      setShowCreateRule(false);
      setNewCode('');
      setNewName('');
      setNewPattern('');
      setSelectedRuleId(j.rule.id);
      setNotice(`Правило «${j.rule.name}» создано`);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Загрузка предпросмотра подгрупп (Б-28)...
      </div>
    );
  }

  const preview = data?.preview;
  const activeRule = data?.activeRule;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B2A41] flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-[#C9511B]" />
            Деление групп на подгруппы (Б-28)
          </h2>
          <p className="text-xs text-slate-500">
            Универсальный блок с предпросмотром «Что изменится» (Б-10), казахско-русским алфавитом и полным откатом.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedRuleId}
            onChange={(e) => setSelectedRuleId(e.target.value)}
            className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
          >
            {(data?.rules || []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (&gt; {r.minStudentsExclusive} студ.)
              </option>
            ))}
          </select>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowCreateRule((v) => !v)}
            >
              <Plus className="h-3.5 w-3.5" />
              Новое правило
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => void load(selectedRuleId)}>
            <RefreshCw className="h-3.5 w-3.5" />
            Пересчитать
          </Button>
        </div>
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

      {/* Universal rule creation (e.g. English > 24 without copying code!) */}
      {showCreateRule && canEdit && (
        <Card className="border-slate-200">
          <CardHeader className="pb-2 border-b border-slate-100">
            <CardTitle className="text-sm font-extrabold text-[#1B2A41]">
              Подключить правило деления для любого предмета
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            <form onSubmit={createRule} className="grid gap-3 sm:grid-cols-3">
              <Input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Код (напр. english-24)"
                required
              />
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Название (напр. Английский > 24)"
                required
              />
              <Input
                value={newPattern}
                onChange={(e) => setNewPattern(e.target.value)}
                placeholder="Предмет (напр. английск,ағылшын)"
                required
              />
              <Input
                value={newPrefix}
                onChange={(e) => setNewPrefix(e.target.value)}
                placeholder="Буква групп (пусто = все, М = грант)"
              />
              <Input
                type="text"
                inputMode="numeric"
                value={newThreshold}
                onChange={(e) => setNewThreshold(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="Больше N студ. (напр. 24)"
              />
              <div className="flex gap-2">
                <Input
                  type="text"
                  inputMode="numeric"
                  value={newParts}
                  onChange={(e) => setNewParts(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="Частей (2)"
                />
                <Button type="submit" disabled={busy} className="bg-[#C9511B] text-white font-bold">
                  Создать
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Warnings: unknown letter, dropped below threshold, manual check (Section 3), duplicates */}
      {preview && (preview.unknownPrefixGroups.length > 0 || preview.droppedBelowThresholdGroups.length > 0) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1.5">
          {preview.unknownPrefixGroups.length > 0 && (
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
              Группы на другую букву (не делятся автоматически):{' '}
              {preview.unknownPrefixGroups.map((g) => `${g.groupName} (${g.activeCount} студ.)`).join(', ')}
            </p>
          )}
          {preview.droppedBelowThresholdGroups.length > 0 && (
            <p className="font-bold flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
              В ранее разделённой группе стало ≤ {activeRule?.minStudentsExclusive} студентов (не объединяются автоматически):{' '}
              {preview.droppedBelowThresholdGroups.map((g) => `${g.groupName} (${g.activeCount} студ.)`).join(', ')}
            </p>
          )}
        </div>
      )}

      {/* Main action bar (Б-10) */}
      {preview && activeRule && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-extrabold text-[#1B2A41]">
                Предпросмотр деления ({preview.splitGroups.length} групп к делению · порог &gt; {activeRule.minStudentsExclusive} активных)
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Первая половина по алфавиту журнала → 1 подгруппа, вторая → 2 подгруппа. При нечётном числе в 1-й на 1 студента больше. Сданные/утверждённые ведомости и оценки не затрагиваются.
              </p>
            </div>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy || preview.splitGroups.length === 0}
                  onClick={() => void applySplit()}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Разделить ({preview.splitGroups.length} групп)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || preview.splitGroups.length === 0}
                  onClick={() => {
                    if (!confirm('Переделить все группы заново, включая вручную закреплённых студентов?')) return;
                    void applySplit({ ignoreManual: true });
                  }}
                >
                  Переделить заново (с ручными)
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-slate-100">
              {preview.splitGroups.map((g) => {
                const isOpen = expandedGroupId === g.groupId;
                const sub1 = g.students.filter((s) => s.nextSubgroup === 1);
                const sub2 = g.students.filter((s) => s.nextSubgroup === 2);
                return (
                  <div key={g.groupId} className="p-3.5 hover:bg-[#F7F9FC]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedGroupId(isOpen ? null : g.groupId)}
                        className="text-left flex flex-wrap items-center gap-2"
                      >
                        <span className="font-extrabold text-[#1B2A41] text-sm">{g.groupName}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                          {g.activeCount} актив. → {g.parts.join(' + ')}
                        </span>
                        {g.changingCount > 0 && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            Меняют подгр.: {g.changingCount}
                          </span>
                        )}
                        {g.changingWithGradesCount > 0 && (
                          <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">
                            С оценками/ведомостью: {g.changingWithGradesCount}
                          </span>
                        )}
                        {g.missingTeacherSubgroups.length > 0 && (
                          <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">
                            Нет преподавателя в подгр. {g.missingTeacherSubgroups.join(', ')}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => setExpandedGroupId(isOpen ? null : g.groupId)}
                        >
                          {isOpen ? 'Скрыть список' : 'Поменять вручную / список'}
                        </Button>
                        {canEdit && (
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 text-xs bg-[#1B2A41] text-white"
                            disabled={busy}
                            onClick={() => void applySplit({ groupIds: [g.groupId] })}
                          >
                            Разделить группу
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 text-[11px] text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                      <span>
                        <strong>1 подгр.:</strong> {(g.teachersBySubgroup[1] || []).join('; ') || '— не назначен —'}
                      </span>
                      <span>
                        <strong>2 подгр.:</strong> {(g.teachersBySubgroup[2] || []).join('; ') || '— не назначен —'}
                      </span>
                    </div>

                    {isOpen && (
                      <div className="mt-3 grid gap-3 md:grid-cols-2">
                        {[
                          { num: 1, list: sub1 },
                          { num: 2, list: sub2 },
                        ].map((col) => (
                          <div key={col.num} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                            <div className="bg-[#1B2A41] text-white px-3 py-1.5 text-xs font-bold flex justify-between">
                              <span>{col.num} подгруппа</span>
                              <span>{col.list.length} студ.</span>
                            </div>
                            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                              {col.list.map((st, idx) => (
                                <div
                                  key={st.studentId}
                                  className={`px-3 py-1.5 text-xs flex items-center justify-between gap-2 ${
                                    st.changed ? 'bg-amber-50/70' : ''
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <span className="text-slate-400 mr-1.5 tabular-nums">{idx + 1}.</span>
                                    <span className="font-medium text-[#1B2A41]">{st.fullName}</span>
                                    {st.changed && (
                                      <span className="ml-1.5 text-[10px] font-bold text-amber-800">
                                        (было П{st.previousSubgroup})
                                      </span>
                                    )}
                                    {st.isManual && (
                                      <span className="ml-1.5 rounded bg-blue-100 px-1 text-[10px] font-bold text-blue-800">
                                        вручную
                                      </span>
                                    )}
                                    {st.hasGradesOrStatements && st.changed && (
                                      <span className="ml-1.5 rounded bg-red-100 px-1 text-[10px] font-bold text-red-700">
                                        есть оценки
                                      </span>
                                    )}
                                  </div>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void manualMove(st.studentId, col.num === 1 ? 2 : 1)}
                                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-100 shrink-0"
                                      title={`Перевести в ${col.num === 1 ? 2 : 1} подгруппу вручную`}
                                    >
                                      <ArrowLeftRight className="h-3 w-3" />
                                      в П{col.num === 1 ? 2 : 1}
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Section 3: Manual check groups + Duplicate streams */}
      {preview && (preview.manualCheckGroups.length > 0 || preview.duplicateStreams.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-amber-200">
            <CardHeader className="pb-2 border-b border-amber-100 bg-amber-50/50">
              <CardTitle className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                <Users className="h-4 w-4" />
                Проверить вручную ({preview.manualCheckGroups.length} групп — деления нет по правилу, но в потоках есть подгруппы)
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-2 max-h-64 overflow-y-auto text-xs">
              {preview.manualCheckGroups.map((g) => (
                <div key={g.groupId} className="rounded border border-slate-200 p-2 bg-white">
                  <p className="font-bold text-[#1B2A41]">
                    {g.groupName} ({g.activeCount} актив., буква «{g.firstLetter}»)
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600">
                    {g.streams.map((s) => (
                      <li key={s.streamId}>
                        П{s.subgroup} · {s.subjectName} ({s.hoursTotal}ч) — {s.teacherName}
                        {s.statements.length > 0 ? ` [${s.statements.join(', ')}]` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader className="pb-2 border-b border-slate-100">
              <CardTitle className="text-xs font-extrabold text-[#1B2A41]">
                Возможные дубли потоков на одну подгруппу ({preview.duplicateStreams.length} — не удаляются автоматически)
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-2 max-h-64 overflow-y-auto text-xs">
              {preview.duplicateStreams.map((d, i) => (
                <div key={i} className="rounded border border-slate-200 p-2 bg-white">
                  <p className="font-bold text-[#1B2A41]">
                    {d.groupName} · {d.semester} сем. · Подгр. {d.subgroup}
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600">
                    {d.streams.map((s) => (
                      <li key={s.streamId}>
                        {s.subjectName} ({s.hoursTotal}ч) — {s.teacherName}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Rollback snapshots (Б-09) */}
      {(data?.snapshots || []).length > 0 && (
        <Card className="border-slate-200">
          <CardHeader className="pb-2 border-b border-slate-100">
            <CardTitle className="text-xs font-extrabold text-[#1B2A41] flex items-center gap-1.5">
              <History className="h-4 w-4 text-[#C9511B]" />
              История делений и откат
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3 space-y-2 text-xs">
            {(data?.snapshots || []).map((sn) => (
              <div key={sn.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 px-3 py-2 bg-white">
                <div>
                  <p className="font-bold text-[#1B2A41]">{sn.label}</p>
                  <p className="text-[11px] text-slate-500">
                    {new Date(sn.createdAt).toLocaleString('ru-RU')}
                    {sn.rolledBackAt ? ` · Отменено ${new Date(sn.rolledBackAt).toLocaleString('ru-RU')}` : ''}
                  </p>
                </div>
                {canEdit && !sn.rolledBackAt && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    className="h-7 text-xs border-red-200 text-red-700 hover:bg-red-50"
                    onClick={() => void rollbackSnapshot(sn.id)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Отменить деление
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
