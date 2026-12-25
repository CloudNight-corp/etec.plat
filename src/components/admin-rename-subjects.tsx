'use client';

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  extractModuleAndCleanTitle,
  isDuplicateSubjectNameInGroup,
  sanitizeEntityName,
  type SafeRenameHistoryEntry,
} from '@/lib/safe-rename';

interface RenameRow {
  streamId: string;
  subjectId: string;
  groupId: string;
  groupName: string;
  groupLanguage: string;
  course: number;
  specialtyCode: string;
  specialtyName: string;
  academicYear: string;
  semester: number;
  subgroup: number;
  isPe: boolean;
  currentPortalName: string;
  nameRu: string;
  nameKk: string;
  cleanSuggestionRu: string;
  cleanSuggestionKk: string;
  hasPrefixInName: boolean;
  missingKk: boolean;
  moduleLabel: string;
  roLabel: string;
  rupHintRu: string;
  rupHintKk: string;
  teacherId: string;
  teacherName: string;
  statementsCount: number;
  approvedStatementsCount: number;
  statementNumbers: Array<{ number: string; status: string; type: string }>;
  sameSubjectGroupsCount: number;
  sameSubjectGroupNames: string[];
  updatedAt: string;
  isDuplicateInGroup: boolean;
}

type QuickChip = 'ALL' | 'PREFIX' | 'NO_KK' | 'DUPLICATE';

export function AdminRenameSubjects() {
  const [rows, setRows] = React.useState<RenameRow[]>([]);
  const [history, setHistory] = React.useState<SafeRenameHistoryEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Filters (Б-01)
  const [yearFilter, setYearFilter] = React.useState('2026-2027');
  const [semesterFilter, setSemesterFilter] = React.useState('1');
  const [groupFilter, setGroupFilter] = React.useState('ALL');
  const [teacherFilter, setTeacherFilter] = React.useState('ALL');
  const [pckFilter, setPckFilter] = React.useState('ALL');
  const [search, setSearch] = React.useState('');
  const [quickChip, setQuickChip] = React.useState<QuickChip>('ALL');

  // Draft inline edits (yellow highlight until saved, Б-03)
  const [drafts, setDrafts] = React.useState<Record<string, { nameRu: string; nameKk: string }>>({});
  const [checkedIds, setCheckedIds] = React.useState<string[]>([]);
  const [showBulkPreview, setShowBulkPreview] = React.useState(false);
  const [showHistory, setShowHistory] = React.useState(false);
  const [manualReviewList, setManualReviewList] = React.useState<
    Array<{ groupName: string; subjectName: string; reason: string }>
  >([]);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/rename-subjects', { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось загрузить список предметов');
        return;
      }
      setRows(j.rows || []);
      setHistory(j.history || []);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const years = React.useMemo(
    () => Array.from(new Set(rows.map((r) => r.academicYear))).sort().reverse(),
    [rows]
  );

  const groups = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string; course: number }>();
    for (const r of rows) {
      if (!map.has(r.groupId)) map.set(r.groupId, { id: r.groupId, name: r.groupName, course: r.course });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [rows]);

  const teachers = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      if (!map.has(r.teacherId)) map.set(r.teacherId, r.teacherName);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [rows]);

  const pckList = React.useMemo(
    () => Array.from(new Set(rows.map((r) => r.specialtyName).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ru')),
    [rows]
  );

  // Base filtered rows (before quick chips, for chip counts)
  const baseFiltered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (yearFilter !== 'ALL' && r.academicYear !== yearFilter) return false;
      if (semesterFilter !== 'ALL' && String(r.semester) !== semesterFilter) return false;
      if (groupFilter !== 'ALL' && r.groupId !== groupFilter) return false;
      if (teacherFilter !== 'ALL' && r.teacherId !== teacherFilter) return false;
      if (pckFilter !== 'ALL' && r.specialtyName !== pckFilter) return false;
      if (q) {
        const hay = `${r.groupName} ${r.currentPortalName} ${r.nameRu} ${r.nameKk} ${r.moduleLabel} ${r.roLabel} ${r.teacherName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, yearFilter, semesterFilter, groupFilter, teacherFilter, pckFilter, search]);

  const prefixCount = React.useMemo(
    () => baseFiltered.filter((r) => r.hasPrefixInName).length,
    [baseFiltered]
  );
  const missingKkCount = React.useMemo(
    () => baseFiltered.filter((r) => r.missingKk).length,
    [baseFiltered]
  );
  const duplicateCount = React.useMemo(
    () => baseFiltered.filter((r) => r.isDuplicateInGroup).length,
    [baseFiltered]
  );

  const visibleRows = React.useMemo(() => {
    if (quickChip === 'PREFIX') return baseFiltered.filter((r) => r.hasPrefixInName);
    if (quickChip === 'NO_KK') return baseFiltered.filter((r) => r.missingKk);
    if (quickChip === 'DUPLICATE') return baseFiltered.filter((r) => r.isDuplicateInGroup);
    return baseFiltered;
  }, [baseFiltered, quickChip]);

  function getEditedValue(r: RenameRow) {
    const d = drafts[r.streamId];
    return {
      nameRu: d ? d.nameRu : r.nameRu,
      nameKk: d ? d.nameKk : r.nameKk,
    };
  }

  function isRowDirty(r: RenameRow) {
    const d = drafts[r.streamId];
    if (!d) return false;
    return sanitizeEntityName(d.nameRu) !== sanitizeEntityName(r.nameRu) ||
      sanitizeEntityName(d.nameKk) !== sanitizeEntityName(r.nameKk);
  }

  function updateCell(r: RenameRow, field: 'nameRu' | 'nameKk', value: string) {
    setDrafts((prev) => {
      const cur = prev[r.streamId] || { nameRu: r.nameRu, nameKk: r.nameKk };
      const next = { ...cur, [field]: value };
      if (
        sanitizeEntityName(next.nameRu) === sanitizeEntityName(r.nameRu) &&
        sanitizeEntityName(next.nameKk) === sanitizeEntityName(r.nameKk)
      ) {
        const clone = { ...prev };
        delete clone[r.streamId];
        return clone;
      }
      return { ...prev, [r.streamId]: next };
    });
  }

  // Excel-like navigation (Enter / ArrowUp / ArrowDown) between rows
  function handleCellKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    col: 'nameRu' | 'nameKk'
  ) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextEl = document.querySelector<HTMLInputElement>(
        `input[data-ren-row="${rowIdx + 1}"][data-ren-col="${col}"]`
      );
      nextEl?.focus();
      nextEl?.select();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevEl = document.querySelector<HTMLInputElement>(
        `input[data-ren-row="${rowIdx - 1}"][data-ren-col="${col}"]`
      );
      prevEl?.focus();
      prevEl?.select();
    }
  }

  const dirtyRows = React.useMemo(
    () => rows.filter((r) => isRowDirty(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, drafts]
  );

  // Live duplicate check for each visible row considering current draft edits
  const peersByBucket = React.useMemo(() => {
    const map = new Map<string, Array<{ streamId: string; name: string; isPe: boolean }>>();
    for (const r of rows) {
      const bk = `${r.groupId}|${r.academicYear}|${r.semester}`;
      const ed = getEditedValue(r);
      if (!map.has(bk)) map.set(bk, []);
      map.get(bk)!.push({
        streamId: r.streamId,
        name: ed.nameRu,
        isPe: r.isPe,
      });
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, drafts]);

  async function applySave(scope: 'GROUP_ONLY' | 'ALL_GROUPS') {
    if (dirtyRows.length === 0) return;
    setSaving(true);
    setError('');
    setNotice('');
    setManualReviewList([]);
    try {
      const items = dirtyRows.map((r) => {
        const ed = getEditedValue(r);
        return {
          streamId: r.streamId,
          nameRu: sanitizeEntityName(ed.nameRu),
          nameKk: sanitizeEntityName(ed.nameKk),
          expectedUpdatedAt: r.updatedAt,
        };
      });

      const empty = items.find((i) => !i.nameRu);
      if (empty) {
        setError('Пустое название сохранить нельзя. Заполните название предмета.');
        return;
      }

      const res = await fetch('/api/admin/rename-subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'APPLY_RENAME', scope, items }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сохранить названия');
        return;
      }
      setDrafts({});
      if (Array.isArray(j.manualReview) && j.manualReview.length > 0) {
        setManualReviewList(j.manualReview);
      }
      setNotice(
        `Сохранено переименований: ${j.renamedCount}. Оценки, статусы и номера ведомостей остались без изменений.`
      );
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  const bulkCleanCandidates = React.useMemo(() => {
    const pool =
      checkedIds.length > 0
        ? visibleRows.filter((r) => checkedIds.includes(r.streamId))
        : visibleRows.filter((r) => r.hasPrefixInName);
    return pool
      .map((r) => {
        const exRu = extractModuleAndCleanTitle(r.nameRu);
        const exKk = extractModuleAndCleanTitle(r.nameKk);
        return {
          row: r,
          proposedRu: exRu.cleanTitle,
          proposedKk: exKk.cleanTitle,
          changed:
            sanitizeEntityName(exRu.cleanTitle) !== sanitizeEntityName(r.nameRu) ||
            (Boolean(r.nameKk) &&
              sanitizeEntityName(exKk.cleanTitle) !== sanitizeEntityName(r.nameKk)),
        };
      })
      .filter((c) => c.changed);
  }, [checkedIds, visibleRows]);

  async function confirmBulkClean() {
    if (bulkCleanCandidates.length === 0) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/rename-subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'APPLY_RENAME',
          scope: 'BULK_CLEAN_PREFIX',
          items: bulkCleanCandidates.map((c) => ({
            streamId: c.row.streamId,
            nameRu: c.proposedRu,
            nameKk: c.proposedKk,
            expectedUpdatedAt: c.row.updatedAt,
          })),
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка при очистке префиксов');
        return;
      }
      setShowBulkPreview(false);
      setCheckedIds([]);
      setDrafts({});
      if (Array.isArray(j.manualReview) && j.manualReview.length > 0) {
        setManualReviewList(j.manualReview);
      }
      setNotice(
        `Убраны префиксы КМ/ПМ/РО у ${j.renamedCount} предметов. Модули и РО сохранены в привязках.`
      );
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function revertHistoryEntry(historyId: string) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/rename-subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REVERT_RENAME', historyId }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось вернуть прежнее название');
        return;
      }
      setNotice('Прежнее название возвращено везде без изменения оценок.');
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Загрузка предметов по группам...
      </div>
    );
  }

  // Build preview summary for bottom «Проверьте перед сохранением» card
  const firstDirty = dirtyRows[0] || null;
  const firstDirtyEdit = firstDirty ? getEditedValue(firstDirty) : null;
  const totalDirtyStatements = dirtyRows.reduce((acc, r) => acc + r.statementsCount, 0);
  const totalDirtyApproved = dirtyRows.reduce((acc, r) => acc + r.approvedStatementsCount, 0);

  return (
    <div className="space-y-4">
      {/* Header matching 1-nazvaniya-predmetov.png */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#1B2A41]">
            Названия предметов в группах
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {yearFilter === 'ALL' ? 'Все учебные годы' : yearFilter},{' '}
            {semesterFilter === 'ALL' ? 'все семестры' : `${semesterFilter} семестр`}. Меняется только название. Оценки, статусы и номера ведомостей не затрагиваются.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowBulkPreview(true)}
            disabled={bulkCleanCandidates.length === 0}
            className="border-[#C9511B]/40 text-[#C9511B] hover:bg-orange-50"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Убрать КМ, ПМ, РО из названий ({bulkCleanCandidates.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowHistory((v) => !v)}
          >
            <History className="h-3.5 w-3.5 mr-1.5" />
            История ({history.length})
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadData()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {manualReviewList.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 space-y-1">
          <p className="font-extrabold">Решить вручную ({manualReviewList.length}):</p>
          {manualReviewList.map((m, i) => (
            <p key={i}>
              <strong>{m.groupName}</strong> — {m.subjectName}: {m.reason}
            </p>
          ))}
        </div>
      )}

      {/* Filter Bar + Quick Chips matching 1-nazvaniya-predmetov.png */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
        >
          <option value="ALL">Год: все</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        <select
          value={semesterFilter}
          onChange={(e) => setSemesterFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
        >
          <option value="ALL">Семестр: все</option>
          <option value="1">1 семестр</option>
          <option value="2">2 семестр</option>
        </select>

        <SearchableSelect
          value={groupFilter}
          onChange={setGroupFilter}
          options={[
            { value: 'ALL', label: 'Группа: все', group: 'Все' },
            ...groups.map((g) => ({
              value: g.id,
              label: g.name,
              group: `${g.course} курс`,
            })),
          ]}
          groupOrder={['Все', '1 курс', '2 курс', '3 курс', '4 курс']}
          placeholder="Группа: все"
          searchPlaceholder="Поиск группы..."
          className="w-44"
          buttonClassName="h-9 text-xs"
        />

        <SearchableSelect
          value={teacherFilter}
          onChange={setTeacherFilter}
          options={[
            { value: 'ALL', label: 'Преподаватель: все', group: 'Все' },
            ...teachers.map((t) => ({
              value: t.id,
              label: t.name,
              group: 'Преподаватели',
            })),
          ]}
          placeholder="Преподаватель: все"
          searchPlaceholder="Поиск преподавателя..."
          className="w-52"
          buttonClassName="h-9 text-xs"
        />

        {pckList.length > 0 && (
          <select
            value={pckFilter}
            onChange={(e) => setPckFilter(e.target.value)}
            className="h-9 max-w-[190px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
          >
            <option value="ALL">ПЦК: все</option>
            {pckList.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        )}

        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск предмета..."
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs text-[#1B2A41] focus:border-[#C9511B] focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Filter Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setQuickChip((c) => (c === 'PREFIX' ? 'ALL' : 'PREFIX'))}
          className={`h-8 rounded-lg border px-3 text-xs font-bold transition ${
            quickChip === 'PREFIX'
              ? 'border-[#C9511B] bg-[#FDF2EA] text-[#C9511B]'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          Название начинается с КМ, ПМ, РО ({prefixCount})
        </button>
        <button
          type="button"
          onClick={() => setQuickChip((c) => (c === 'NO_KK' ? 'ALL' : 'NO_KK'))}
          className={`h-8 rounded-lg border px-3 text-xs font-bold transition ${
            quickChip === 'NO_KK'
              ? 'border-[#C9511B] bg-[#FDF2EA] text-[#C9511B]'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          Нет казахского ({missingKkCount})
        </button>
        <button
          type="button"
          onClick={() => setQuickChip((c) => (c === 'DUPLICATE' ? 'ALL' : 'DUPLICATE'))}
          className={`h-8 rounded-lg border px-3 text-xs font-bold transition ${
            quickChip === 'DUPLICATE'
              ? 'border-[#C9511B] bg-[#FDF2EA] text-[#C9511B]'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          Возможный повтор ({duplicateCount})
        </button>
        {quickChip !== 'ALL' && (
          <button
            type="button"
            onClick={() => setQuickChip('ALL')}
            className="text-xs font-semibold text-slate-500 hover:text-[#1B2A41] underline"
          >
            Показать все ({baseFiltered.length})
          </button>
        )}
      </div>

      {/* Inline Excel-like Table matching 1-nazvaniya-predmetov.png */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-auto max-h-[540px]">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#1B2A41] text-white text-left">
                <th className="px-2.5 py-3 w-9 text-center">
                  <input
                    type="checkbox"
                    checked={
                      visibleRows.length > 0 &&
                      visibleRows.slice(0, 150).every((r) => checkedIds.includes(r.streamId))
                    }
                    onChange={(e) => {
                      const sliceIds = visibleRows.slice(0, 150).map((r) => r.streamId);
                      setCheckedIds(e.target.checked ? sliceIds : []);
                    }}
                  />
                </th>
                <th className="px-3 py-3 font-bold whitespace-nowrap">Группа</th>
                <th className="px-3 py-3 font-bold min-w-[200px]">Сейчас на портале</th>
                <th className="px-3 py-3 font-bold min-w-[240px]">Название (рус)</th>
                <th className="px-3 py-3 font-bold min-w-[220px]">Название (каз)</th>
                <th className="px-2.5 py-3 font-bold whitespace-nowrap">Модуль</th>
                <th className="px-2.5 py-3 font-bold whitespace-nowrap">РО / ОН</th>
                <th className="px-3 py-3 font-bold whitespace-nowrap">Преподаватель</th>
                <th className="px-2.5 py-3 font-bold text-center whitespace-nowrap">Ведомости</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    По выбранным фильтрам предметов не найдено.
                  </td>
                </tr>
              ) : (
                visibleRows.slice(0, 150).map((r, rowIdx) => {
                  const ed = getEditedValue(r);
                  const dirtyRu = sanitizeEntityName(ed.nameRu) !== sanitizeEntityName(r.nameRu);
                  const dirtyKk = sanitizeEntityName(ed.nameKk) !== sanitizeEntityName(r.nameKk);
                  const bk = `${r.groupId}|${r.academicYear}|${r.semester}`;
                  const dupCheck = isDuplicateSubjectNameInGroup({
                    candidateName: ed.nameRu,
                    candidateIsPe: r.isPe,
                    peers: peersByBucket.get(bk) || [],
                    excludeStreamId: r.streamId,
                  });
                  const checked = checkedIds.includes(r.streamId);

                  return (
                    <tr key={r.streamId} className="align-top hover:bg-slate-50/60">
                      <td className="px-2.5 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setCheckedIds((prev) =>
                              e.target.checked
                                ? [...prev, r.streamId]
                                : prev.filter((id) => id !== r.streamId)
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-2.5 font-bold text-[#1B2A41] whitespace-nowrap">
                        <div>{r.groupName}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {r.groupLanguage === 'kk' ? 'ҚАЗ' : 'РУС'}
                          {r.subgroup > 0 ? ` · подгр. ${r.subgroup}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 leading-snug">
                        {r.currentPortalName}
                      </td>
                      <td
                        className={`px-2 py-1.5 transition-colors ${
                          dirtyRu ? 'bg-[#FEF3C7]' : ''
                        }`}
                      >
                        <input
                          type="text"
                          data-ren-row={rowIdx}
                          data-ren-col="nameRu"
                          value={ed.nameRu}
                          onChange={(e) => updateCell(r, 'nameRu', e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'nameRu')}
                          className={`w-full rounded-md border px-2 py-1.5 text-xs font-semibold text-[#1B2A41] focus:border-[#C9511B] focus:outline-none focus:ring-1 focus:ring-[#C9511B] ${
                            dirtyRu
                              ? 'border-[#C9511B]/60 bg-[#FFFBEB]'
                              : 'border-transparent bg-transparent hover:border-slate-200 hover:bg-white'
                          }`}
                        />
                        {dupCheck.isDuplicate && (
                          <p className="mt-1 px-1 text-[11px] font-bold text-red-700">
                            В группе уже есть такой предмет (не объединяется)
                          </p>
                        )}
                        {r.rupHintRu &&
                          sanitizeEntityName(r.rupHintRu) !== sanitizeEntityName(ed.nameRu) && (
                            <button
                              type="button"
                              onClick={() => updateCell(r, 'nameRu', r.rupHintRu)}
                              className="mt-1 px-1 text-left text-[10px] font-semibold text-[#2B5EA7] hover:underline block"
                              title="Подставить название из РУП"
                            >
                              РУП: {r.rupHintRu}
                            </button>
                          )}
                      </td>
                      <td
                        className={`px-2 py-1.5 transition-colors ${
                          dirtyKk ? 'bg-[#FEF3C7]' : ''
                        }`}
                      >
                        <input
                          type="text"
                          data-ren-row={rowIdx}
                          data-ren-col="nameKk"
                          value={ed.nameKk}
                          onChange={(e) => updateCell(r, 'nameKk', e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'nameKk')}
                          placeholder="Қазақша атауы..."
                          className={`w-full rounded-md border px-2 py-1.5 text-xs font-medium text-[#1B2A41] focus:border-[#C9511B] focus:outline-none focus:ring-1 focus:ring-[#C9511B] ${
                            dirtyKk
                              ? 'border-[#C9511B]/60 bg-[#FFFBEB]'
                              : 'border-transparent bg-transparent hover:border-slate-200 hover:bg-white'
                          }`}
                        />
                        {r.rupHintKk &&
                          sanitizeEntityName(r.rupHintKk) !== sanitizeEntityName(ed.nameKk) && (
                            <button
                              type="button"
                              onClick={() => updateCell(r, 'nameKk', r.rupHintKk)}
                              className="mt-1 px-1 text-left text-[10px] font-semibold text-[#2B5EA7] hover:underline block"
                              title="Подставить казахское название из РУП"
                            >
                              РУП: {r.rupHintKk}
                            </button>
                          )}
                      </td>
                      <td className="px-2.5 py-2.5 font-bold text-[#1B2A41] whitespace-nowrap">
                        {r.moduleLabel || '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-slate-600 tabular-nums">
                        {r.roLabel || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        {r.teacherName}
                      </td>
                      <td className="px-2.5 py-2.5 text-center font-bold tabular-nums text-[#1B2A41]">
                        {r.statementsCount}
                        {r.approvedStatementsCount > 0 && (
                          <span
                            title={`Утверждено: ${r.approvedStatementsCount}`}
                            className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-500"
                          />
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {visibleRows.length > 150 && (
          <div className="border-t border-slate-100 bg-[#F7F9FC] px-4 py-2 text-[11px] text-slate-500">
            Показаны первые 150 из {visibleRows.length} строк — используйте фильтры или поиск.
          </div>
        )}
      </div>

      {/* Sticky «Проверьте перед сохранением» Card (Б-10) matching 1-nazvaniya-predmetov.png */}
      {dirtyRows.length > 0 && firstDirty && firstDirtyEdit && (
        <Card className="border-2 border-[#1B2A41]/25 bg-white shadow-lg">
          <CardContent className="p-5 space-y-3.5">
            <h3 className="text-base font-extrabold text-[#1B2A41]">
              Проверьте перед сохранением
              {dirtyRows.length > 1 ? ` (изменено строк: ${dirtyRows.length})` : ''}
            </h3>

            {dirtyRows.length === 1 ? (
              <div className="grid gap-2 sm:grid-cols-2 text-xs text-slate-700">
                <div>
                  <span className="text-slate-500">Было: </span>
                  <span>{firstDirty.nameRu}</span>
                </div>
                <div>
                  <span className="text-slate-500">Станет: </span>
                  <strong className="text-[#1B2A41]">{sanitizeEntityName(firstDirtyEdit.nameRu)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Где: </span>
                  <strong>
                    {firstDirty.groupName}, {firstDirty.semester} семестр
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Ведомости: </span>
                  {firstDirty.statementNumbers.length > 0 ? (
                    <span>
                      {firstDirty.statementNumbers.map((s) => s.number).join(', ')}
                      {firstDirty.approvedStatementsCount > 0
                        ? ` (утверждено: ${firstDirty.approvedStatementsCount})`
                        : ''}
                    </span>
                  ) : (
                    <span>ведомостей пока нет</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-1">
                {dirtyRows.map((r) => {
                  const ed = getEditedValue(r);
                  return (
                    <div key={r.streamId} className="flex flex-wrap gap-1.5">
                      <strong className="text-[#1B2A41]">{r.groupName}:</strong>
                      <span className="text-slate-500 line-through">{r.nameRu}</span>
                      <span>→</span>
                      <strong className="text-[#1B2A41]">{sanitizeEntityName(ed.nameRu)}</strong>
                    </div>
                  );
                })}
                <p className="text-[11px] text-slate-500 pt-1">
                  Затронет ведомостей: <strong>{totalDirtyStatements}</strong> (утверждённых:{' '}
                  <strong>{totalDirtyApproved}</strong>).
                </p>
              </div>
            )}

            <p className="text-xs font-extrabold text-emerald-700">
              Оценки, итоги, номера и статусы останутся прежними
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDrafts({})}
                disabled={saving}
              >
                Отмена
              </Button>
              {dirtyRows.length === 1 && firstDirty.sameSubjectGroupsCount > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void applySave('ALL_GROUPS')}
                  title={`Группы: ${firstDirty.sameSubjectGroupNames.join(', ')}`}
                >
                  Во всех группах с этим предметом ({firstDirty.sameSubjectGroupsCount})
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => void applySave('GROUP_ONLY')}
                className="bg-[#1B2A41] hover:bg-[#132033] text-white font-bold"
              >
                {saving
                  ? 'Сохранение...'
                  : dirtyRows.length === 1
                  ? 'Только в этой группе'
                  : `Сохранить изменения (${dirtyRows.length})`}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* History Panel with «Вернуть прежнее название» (Б-09) */}
      {showHistory && (
        <Card className="border-slate-200">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#1B2A41] flex items-center gap-2">
                <History className="h-4 w-4 text-[#C9511B]" />
                История переименований (Б-09 / Б-36)
              </h3>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Скрыть
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Переименований пока не было.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold text-[#1B2A41]">
                        <span className="text-slate-500 line-through font-normal">{h.beforeRu}</span>{' '}
                        → {h.afterRu}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(h.createdAt).toLocaleString('ru-RU')} · {h.actorName} · Группы:{' '}
                        <strong>{h.affectedGroupNames.join(', ')}</strong>
                        {h.affectedStatementNumbers.length > 0
                          ? ` · Ведомости: ${h.affectedStatementNumbers.join(', ')}`
                          : ''}
                      </p>
                    </div>
                    <div className="shrink-0">
                      {h.revertedAt ? (
                        <Badge variant="outline" className="text-[10px]">
                          Отменено ({h.revertedByName})
                        </Badge>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={saving}
                          onClick={() => void revertHistoryEntry(h.id)}
                          className="h-7 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3 mr-1" />
                          Вернуть прежнее название
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Bulk Clean Preview Modal */}
      {showBulkPreview &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            onClick={() => setShowBulkPreview(false)}
          >
            <div
              className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-[#1B2A41]">
                    Убрать КМ, ПМ, РО из названий ({bulkCleanCandidates.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Модуль и РО будут автоматически сохранены в отдельных полях привязки. Проверьте список перед подтверждением.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkPreview(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 divide-y divide-slate-100 text-xs">
                {bulkCleanCandidates.map((c) => (
                  <div key={c.row.streamId} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-[#1B2A41] mr-2">{c.row.groupName}</span>
                      <span className="text-slate-500 line-through">{c.row.nameRu}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <strong className="text-[#1B2A41]">{c.proposedRu}</strong>
                    </div>
                    <div className="shrink-0 text-[11px] font-semibold text-[#C9511B]">
                      {[c.row.moduleLabel, c.row.roLabel].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-200 bg-[#F7F9FC] px-5 py-3 flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-700">
                  Оценки, итоги, номера и статусы останутся прежними
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowBulkPreview(false)}
                    disabled={saving}
                  >
                    Отмена
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving}
                    onClick={() => void confirmBulkClean()}
                    className="bg-[#1B2A41] hover:bg-[#132033] text-white font-bold"
                  >
                    <Check className="h-3.5 w-3.5 mr-1" />
                    {saving ? 'Сохранение...' : `Подтвердить (${bulkCleanCandidates.length})`}
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
