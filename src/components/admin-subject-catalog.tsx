'use client';

import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Pencil,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  computeSubjectCardTotals,
  formatSubjectDisplayByLang,
  rupSemesterToCourseAndTerm,
  type SubjectControlKind,
  type SubjectRupCardConfig,
  validateSubjectCard,
} from '@/lib/subject-catalog-types';

interface PlanOutcome {
  code: string;
  codeKk: string;
  titleRu: string;
  titleKk: string;
}

interface PlanModule {
  id: string;
  code: string;
  altCode: string;
  kind: 'BASIC' | 'PRO';
  num: number;
  titleRu: string;
  titleKk: string;
  outcomes: PlanOutcome[];
}

interface PlanSummary {
  id: string;
  cohort: string;
  label: string;
  shortLabel: string;
  specialtyCode: string;
  baseGrade: 9 | 11 | null;
  durationYears: number | null;
  maxSemester: number;
  ruGroups: Array<{ id: string; name: string; course: number }>;
  kkGroups: Array<{ id: string; name: string; course: number }>;
  modules: PlanModule[];
}

interface SubjectPlanEntry {
  planId: string;
  planLabel: string;
  config: SubjectRupCardConfig;
  rupDefault: SubjectRupCardConfig | null;
  totalHours: number;
  moduleLabel: string;
  roShort: string;
}

interface CatalogSubjectItem {
  id: string;
  code: string;
  nameRu: string;
  nameKk: string;
  hoursTotal: number;
  controlForm: string;
  archived: boolean;
  streamsCount: number;
  statementsCount: number;
  gradesCount: number;
  canArchiveOnly: boolean;
  groupIds: string[];
  groupNames: string[];
  planEntries: SubjectPlanEntry[];
  flags: {
    missingRo: boolean;
    missingKk: boolean;
    possibleDuplicate: boolean;
    noStreams: boolean;
    manualModified: boolean;
  };
  updatedAt: string;
}

interface CatalogPayload {
  totalSubjects: number;
  archivedCount: number;
  groupsWithoutLanguage: Array<{ id: string; name: string }>;
  plans: PlanSummary[];
  groups: Array<{ id: string; name: string; course: number; language: string; planId: string | null }>;
  subjects: CatalogSubjectItem[];
}

type QuickFlag = 'ALL' | 'NO_RO' | 'NO_KK' | 'DUP' | 'NO_STREAMS' | 'MANUAL' | 'ARCHIVED';

function moduleDropdownLabel(m: PlanModule): string {
  const pair =
    m.kind === 'BASIC' ? `ООМ ${m.num} / ЖММ ${m.num}` : `ПМ ${m.num} / КМ ${m.num}`;
  return `${pair}. ${m.titleRu}`;
}

export function AdminSubjectCatalog() {
  const [data, setData] = React.useState<CatalogPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // URL-synced filters
  const [search, setSearch] = React.useState('');
  const [planFilter, setPlanFilter] = React.useState('ALL');
  const [moduleFilter, setModuleFilter] = React.useState('ALL');
  const [groupFilter, setGroupFilter] = React.useState('ALL');
  const [semFilter, setSemFilter] = React.useState('ALL');
  const [quickFlag, setQuickFlag] = React.useState<QuickFlag>('ALL');

  // Card modal state
  const [activeSubject, setActiveSubject] = React.useState<CatalogSubjectItem | null>(null);
  const [activePlanId, setActivePlanId] = React.useState<string>('__MANUAL__');
  const [draftNameRu, setDraftNameRu] = React.useState('');
  const [draftNameKk, setDraftNameKk] = React.useState('');
  const [draftModuleId, setDraftModuleId] = React.useState('');
  const [draftSemesters, setDraftSemesters] = React.useState<number[]>([1]);
  const [draftSelectedRos, setDraftSelectedRos] = React.useState<string[]>([]);
  const [draftHours, setDraftHours] = React.useState<Record<string, Record<number, string>>>({});
  const [draftControls, setDraftControls] = React.useState<Record<number, SubjectControlKind>>({});
  const [showAllModuleRos, setShowAllModuleRos] = React.useState(false);
  const [isDirty, setIsDirty] = React.useState(false);
  const [cardError, setCardError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [gradedRoWarning, setGradedRoWarning] = React.useState<
    Array<{ number: string; group: string; status: string }>
  >([]);
  const [savedScrollY, setSavedScrollY] = React.useState(0);

  // Read initial filters from URL
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('sq')) setSearch(sp.get('sq') || '');
    if (sp.get('splan')) setPlanFilter(sp.get('splan') || 'ALL');
    if (sp.get('smod')) setModuleFilter(sp.get('smod') || 'ALL');
    if (sp.get('sgrp')) setGroupFilter(sp.get('sgrp') || 'ALL');
    if (sp.get('ssem')) setSemFilter(sp.get('ssem') || 'ALL');
    if (sp.get('sflag')) setQuickFlag((sp.get('sflag') as QuickFlag) || 'ALL');
  }, []);

  // Persist filters in URL
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const setOrDel = (k: string, v: string, def = '') => {
      if (v && v !== def) sp.set(k, v);
      else sp.delete(k);
    };
    setOrDel('sq', search);
    setOrDel('splan', planFilter, 'ALL');
    setOrDel('smod', moduleFilter, 'ALL');
    setOrDel('sgrp', groupFilter, 'ALL');
    setOrDel('ssem', semFilter, 'ALL');
    setOrDel('sflag', quickFlag, 'ALL');
    const qs = sp.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', nextUrl);
  }, [search, planFilter, moduleFilter, groupFilter, semFilter, quickFlag]);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch('/api/admin/subjects', { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error || 'Не удалось загрузить справочник предметов');
        return;
      }
      const j: CatalogPayload = await res.json();
      setData(j);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Escape key closes card modal (confirming if unsaved)
  const requestCloseCard = React.useCallback(() => {
    if (isDirty && !window.confirm('Есть несохранённые изменения в карточке предмета. Закрыть без сохранения?')) {
      return;
    }
    setActiveSubject(null);
    setCardError('');
    setGradedRoWarning([]);
    setIsDirty(false);
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => window.scrollTo({ top: savedScrollY }));
    }
  }, [isDirty, savedScrollY]);

  React.useEffect(() => {
    if (!activeSubject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestCloseCard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSubject, requestCloseCard]);

  function loadPlanDraftIntoCard(subj: CatalogSubjectItem, planId: string) {
    setActivePlanId(planId);
    setCardError('');
    setGradedRoWarning([]);
    setShowAllModuleRos(false);

    const entry = subj.planEntries.find((pe) => pe.planId === planId);
    if (entry) {
      setDraftModuleId(entry.config.moduleId);
      setDraftSemesters(entry.config.semesters.length > 0 ? [...entry.config.semesters] : [1]);
      setDraftSelectedRos([...entry.config.selectedRoCodes]);
      const hMap: Record<string, Record<number, string>> = {};
      for (const [ro, sm] of Object.entries(entry.config.hoursByRoSem || {})) {
        hMap[ro] = {};
        for (const [sem, val] of Object.entries(sm)) {
          hMap[ro][Number(sem)] = val > 0 ? String(val) : '';
        }
      }
      setDraftHours(hMap);
      setDraftControls({ ...(entry.config.controlBySem || {}) });
    } else {
      const plan = data?.plans.find((p) => p.id === planId);
      const firstMod = plan?.modules[0];
      setDraftModuleId(firstMod?.id || '');
      setDraftSemesters([1]);
      setDraftSelectedRos([]);
      setDraftHours({});
      setDraftControls({ 1: subj.controlForm === 'EXAM' ? 'EXAM' : 'CREDIT' });
    }
  }

  function openSubjectCard(subj: CatalogSubjectItem, preferredPlanId?: string) {
    if (typeof window !== 'undefined') setSavedScrollY(window.scrollY);
    setActiveSubject(subj);
    setDraftNameRu(subj.nameRu);
    setDraftNameKk(subj.nameKk);
    setIsDirty(false);

    const initialPlanId =
      preferredPlanId ||
      subj.planEntries[0]?.planId ||
      data?.plans[0]?.id ||
      '__MANUAL__';
    loadPlanDraftIntoCard(subj, initialPlanId);
  }

  // Unique module options across visible plans
  const moduleOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of data?.plans || []) {
      if (planFilter !== 'ALL' && p.id !== planFilter) continue;
      for (const m of p.modules) {
        const key = `${m.kind}-${m.num}`;
        if (!map.has(key)) {
          map.set(key, m.kind === 'BASIC' ? `ООМ ${m.num} / ЖММ ${m.num}` : `ПМ ${m.num} / КМ ${m.num}`);
        }
      }
    }
    return Array.from(map.entries()).map(([k, label]) => ({ key: k, label }));
  }, [data?.plans, planFilter]);

  const activeNonArchived = React.useMemo(
    () => (data?.subjects || []).filter((s) => !s.archived),
    [data?.subjects]
  );

  const flagCounts = React.useMemo(() => {
    return {
      NO_RO: activeNonArchived.filter((s) => s.flags.missingRo).length,
      NO_KK: activeNonArchived.filter((s) => s.flags.missingKk).length,
      DUP: activeNonArchived.filter((s) => s.flags.possibleDuplicate).length,
      NO_STREAMS: activeNonArchived.filter((s) => s.flags.noStreams).length,
      MANUAL: activeNonArchived.filter((s) => s.flags.manualModified).length,
    };
  }, [activeNonArchived]);

  const filteredSubjects = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.subjects || []).filter((s) => {
      if (quickFlag === 'ARCHIVED') {
        if (!s.archived) return false;
      } else {
        if (s.archived) return false;
      }

      if (quickFlag === 'NO_RO' && !s.flags.missingRo) return false;
      if (quickFlag === 'NO_KK' && !s.flags.missingKk) return false;
      if (quickFlag === 'DUP' && !s.flags.possibleDuplicate) return false;
      if (quickFlag === 'NO_STREAMS' && !s.flags.noStreams) return false;
      if (quickFlag === 'MANUAL' && !s.flags.manualModified) return false;

      if (q) {
        const inRu = s.nameRu.toLowerCase().includes(q);
        const inKk = s.nameKk.toLowerCase().includes(q);
        const inRo = s.planEntries.some((pe) => pe.roShort.toLowerCase().includes(q) || pe.moduleLabel.toLowerCase().includes(q));
        if (!inRu && !inKk && !inRo) return false;
      }

      if (planFilter !== 'ALL') {
        if (!s.planEntries.some((pe) => pe.planId === planFilter)) return false;
      }

      if (moduleFilter !== 'ALL') {
        const [kind, numStr] = moduleFilter.split('-');
        const expectedPrefix = kind === 'BASIC' ? `ООМ ${numStr}` : `ПМ ${numStr}`;
        if (!s.planEntries.some((pe) => pe.moduleLabel.startsWith(expectedPrefix))) return false;
      }

      if (groupFilter !== 'ALL') {
        if (!s.groupIds.includes(groupFilter)) return false;
      }

      if (semFilter !== 'ALL') {
        const targetSem = Number(semFilter);
        if (!s.planEntries.some((pe) => pe.config.semesters.includes(targetSem))) return false;
      }

      return true;
    });
  }, [data?.subjects, search, planFilter, moduleFilter, groupFilter, semFilter, quickFlag]);

  const activePlanObj = React.useMemo(
    () => (data?.plans || []).find((p) => p.id === activePlanId) || null,
    [data?.plans, activePlanId]
  );

  const activeModuleObj = React.useMemo(
    () => activePlanObj?.modules.find((m) => m.id === draftModuleId) || null,
    [activePlanObj, draftModuleId]
  );

  const numericDraftHours = React.useMemo(() => {
    const out: Record<string, Record<number, number>> = {};
    for (const ro of draftSelectedRos) {
      out[ro] = {};
      for (const sem of draftSemesters) {
        const raw = (draftHours[ro]?.[sem] || '').trim();
        out[ro][sem] = raw === '' ? 0 : Number(raw);
      }
    }
    return out;
  }, [draftSelectedRos, draftSemesters, draftHours]);

  const cardTotals = React.useMemo(
    () =>
      computeSubjectCardTotals({
        semesters: draftSemesters,
        selectedRoCodes: draftSelectedRos,
        hoursByRoSem: numericDraftHours,
      }),
    [draftSemesters, draftSelectedRos, numericDraftHours]
  );

  const activePlanEntry = React.useMemo(
    () => activeSubject?.planEntries.find((pe) => pe.planId === activePlanId) || null,
    [activeSubject, activePlanId]
  );

  const rupDefaultHours = activePlanEntry?.rupDefault
    ? computeSubjectCardTotals(activePlanEntry.rupDefault).grandTotal
    : activePlanEntry?.config.rupDefaultHours;

  const isCurrentlyManualModified = React.useMemo(() => {
    if (!activePlanEntry) return true;
    if (activePlanEntry.config.isManualOverride) return true;
    if (!activePlanEntry.rupDefault) return false;
    const def = activePlanEntry.rupDefault;
    if (def.moduleId !== draftModuleId) return true;
    if (def.semesters.join(',') !== [...draftSemesters].sort((a, b) => a - b).join(',')) return true;
    if (def.selectedRoCodes.join(',') !== draftSelectedRos.join(',')) return true;
    if (rupDefaultHours !== undefined && cardTotals.grandTotal !== rupDefaultHours) return true;
    return false;
  }, [activePlanEntry, draftModuleId, draftSemesters, draftSelectedRos, rupDefaultHours, cardTotals.grandTotal]);

  async function saveCard(opts?: { forceOverwrite?: boolean; confirmRemoveGradedRo?: boolean }) {
    if (!activeSubject) return;
    setCardError('');

    // Validate integer hours 0..999 without silent coercion
    const cleanedHours: Record<string, Record<number, number>> = {};
    for (const ro of draftSelectedRos) {
      cleanedHours[ro] = {};
      for (const sem of draftSemesters) {
        const raw = (draftHours[ro]?.[sem] || '').trim();
        if (raw === '') {
          cleanedHours[ro][sem] = 0;
        } else if (!/^\d+$/.test(raw) || Number(raw) > 999) {
          setCardError(`Часы должны быть целым числом от 0 до 999 (${ro}, ${sem} сем.).`);
          return;
        } else {
          cleanedHours[ro][sem] = Number(raw);
        }
      }
    }

    const v = validateSubjectCard({
      nameRu: draftNameRu,
      moduleId: draftModuleId,
      selectedRoCodes: draftSelectedRos,
      semesters: draftSemesters,
      hoursByRoSem: cleanedHours,
      requireModuleAndRo: activePlanId !== '__MANUAL__',
    });
    if (!v.ok) {
      setCardError(v.error);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SAVE_SUBJECT_CARD',
          subjectId: activeSubject.id,
          nameRu: draftNameRu.trim(),
          nameKk: draftNameKk.trim(),
          planId: activePlanId,
          moduleId: draftModuleId,
          semesters: [...draftSemesters].sort((a, b) => a - b),
          selectedRoCodes: draftSelectedRos,
          hoursByRoSem: cleanedHours,
          controlBySem: draftControls,
          isManualOverride: isCurrentlyManualModified,
          rupDefaultHours,
          expectedUpdatedAt: activeSubject.updatedAt || undefined,
          forceOverwrite: opts?.forceOverwrite,
          confirmRemoveGradedRo: opts?.confirmRemoveGradedRo,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j.gradedRoWarning) {
        setGradedRoWarning(j.affectedStatements || []);
        setCardError(j.error || 'Есть оценки по удаляемым РО');
        return;
      }
      if (!res.ok) {
        setCardError(j.error || 'Не удалось сохранить карточку');
        return;
      }

      const extraMsg =
        Array.isArray(j.missingStreamSuggestions) && j.missingStreamSuggestions.length > 0
          ? ` Рекомендуется создать потоки для: ${j.missingStreamSuggestions.join(', ')}.`
          : '';
      setNotice(`${j.message || 'Сохранено.'}${extraMsg}`);
      setIsDirty(false);
      setActiveSubject(null);
      await load();
      if (typeof window !== 'undefined') {
        requestAnimationFrame(() => window.scrollTo({ top: savedScrollY }));
      }
    } finally {
      setSaving(false);
    }
  }

  async function resetToRup() {
    if (!activeSubject || !activePlanId) return;
    setSaving(true);
    setCardError('');
    try {
      const res = await fetch('/api/admin/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RESET_TO_RUP',
          subjectId: activeSubject.id,
          planId: activePlanId,
        }),
      });
      if (res.ok) {
        await load();
        if (activePlanEntry?.rupDefault) {
          const d = activePlanEntry.rupDefault;
          setDraftModuleId(d.moduleId);
          setDraftSemesters([...d.semesters]);
          setDraftSelectedRos([...d.selectedRoCodes]);
          const hMap: Record<string, Record<number, string>> = {};
          for (const [ro, sm] of Object.entries(d.hoursByRoSem)) {
            hMap[ro] = {};
            for (const [sem, val] of Object.entries(sm)) {
              hMap[ro][Number(sem)] = val > 0 ? String(val) : '';
            }
          }
          setDraftHours(hMap);
          setDraftControls({ ...d.controlBySem });
          setIsDirty(false);
        }
        setNotice('Параметры предмета возвращены к значениям по РУП.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchiveSubject(subj: CatalogSubjectItem) {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SET_ARCHIVE',
          subjectId: subj.id,
          archived: !subj.archived,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice(j.message || 'Готово');
        setActiveSubject(null);
        setIsDirty(false);
        await load();
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Загрузка справочника предметов...
      </div>
    );
  }

  const hasFilters =
    search !== '' ||
    planFilter !== 'ALL' ||
    moduleFilter !== 'ALL' ||
    groupFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    quickFlag !== 'ALL';

  const sortedDraftSems = [...draftSemesters].sort((a, b) => a - b);
  const allModOutcomes = activeModuleObj?.outcomes || [];
  const visibleOutcomes =
    showAllModuleRos || draftSelectedRos.length === 0
      ? allModOutcomes
      : allModOutcomes.filter((o) => draftSelectedRos.includes(o.code));
  const hiddenOutcomesCount = allModOutcomes.length - visibleOutcomes.length;

  return (
    <div className="space-y-4">
      {/* Header matching 1-spisok-i-filtry.png */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl font-extrabold text-[#1B2A41]">Справочник предметов</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Найдено: <strong className="text-[#1B2A41]">{filteredSubjects.length}</strong> из{' '}
            {quickFlag === 'ARCHIVED' ? data?.archivedCount || 0 : data?.totalSubjects || 0}
          </p>
        </div>
        {(data?.archivedCount || 0) > 0 && (
          <button
            type="button"
            onClick={() => setQuickFlag((f) => (f === 'ARCHIVED' ? 'ALL' : 'ARCHIVED'))}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              quickFlag === 'ARCHIVED'
                ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            Архив ({data?.archivedCount})
          </button>
        )}
      </div>

      {/* Warning if any groups lack language setting */}
      {data && data.groupsWithoutLanguage.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-[#FFF0B8] px-4 py-3 text-xs text-[#78350F] flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">У следующих групп не указан язык обучения (ru / kk):</p>
            <p className="mt-0.5">{data.groupsWithoutLanguage.map((g) => g.name).join(', ')}</p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-[#FFDCDC] px-4 py-3 text-xs font-semibold text-[#7F1D1D] flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-[#DCF7E6] px-4 py-3 text-xs font-semibold text-[#14532D] flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter Panel matching 1-spisok-i-filtry.png */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500">Поиск</label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Название, РУС или ҚАЗ"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-[#1B2A41] focus:outline-none focus:border-[#1B2A41]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500">РУП</label>
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#1B2A41]"
            >
              <option value="ALL">Все</option>
              {(data?.plans || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortLabel} ({p.label})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500">Модуль</label>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#1B2A41]"
            >
              <option value="ALL">Все</option>
              {moduleOptions.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500">Группа</label>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#1B2A41]"
            >
              <option value="ALL">Все</option>
              {(data?.groups || []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500">Семестр по РУП</label>
            <select
              value={semFilter}
              onChange={(e) => setSemFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#1B2A41]"
            >
              <option value="ALL">Все</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={String(n)}>
                  {n} семестр ({rupSemesterToCourseAndTerm(n).course} курс)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick filter buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          <span className="text-slate-500 font-medium">Показать только:</span>
          {(
            [
              { k: 'NO_RO', label: `Нет РО (${flagCounts.NO_RO})` },
              { k: 'NO_KK', label: `Нет каз. названия (${flagCounts.NO_KK})` },
              { k: 'DUP', label: `Возможный дубль (${flagCounts.DUP})` },
              { k: 'NO_STREAMS', label: `Без потоков (${flagCounts.NO_STREAMS})` },
              { k: 'MANUAL', label: `Изменено вручную (${flagCounts.MANUAL})` },
            ] as const
          ).map((btn) => {
            const active = quickFlag === btn.k;
            return (
              <button
                key={btn.k}
                type="button"
                onClick={() => setQuickFlag(active ? 'ALL' : btn.k)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                    : 'border-slate-300 bg-white text-[#1B2A41] hover:bg-slate-50'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPlanFilter('ALL');
                setModuleFilter('ALL');
                setGroupFilter('ALL');
                setSemFilter('ALL');
                setQuickFlag('ALL');
              }}
              className="ml-1 text-xs font-semibold text-[#1B2A41] underline underline-offset-2 hover:text-[#BF5420]"
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      </div>

      {/* Subjects Table matching 1-spisok-i-filtry.png */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="bg-[#EEF2F7] text-[#1B2A41] text-left text-xs border-b border-slate-200">
                <th className="px-4 py-3 font-bold">Предмет</th>
                <th className="px-3 py-3 font-bold">РУП</th>
                <th className="px-3 py-3 font-bold">Модуль</th>
                <th className="px-3 py-3 font-bold">РО / ОН</th>
                <th className="px-3 py-3 font-bold">Семестры</th>
                <th className="px-3 py-3 font-bold text-right">Часы</th>
                <th className="px-3 py-3 font-bold text-center">Потоков</th>
                <th className="px-3 py-3 font-bold">Что исправить</th>
                <th className="px-3 py-3 font-bold text-right">Изменить</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubjects.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-sm text-slate-500">
                    Ничего не найдено. Измените или сбросьте фильтры.
                  </td>
                </tr>
              ) : (
                filteredSubjects.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F7F9FC] transition align-top">
                    <td className="px-4 py-3 max-w-[300px]">
                      <p className="font-bold text-[#1B2A41] leading-snug">{s.nameRu}</p>
                      <p
                        className={`text-xs mt-0.5 leading-snug ${
                          s.flags.missingKk ? 'text-slate-400 italic' : 'text-slate-500'
                        }`}
                      >
                        {s.flags.missingKk ? 'Нет казахского названия' : s.nameKk}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap space-y-1">
                      {s.planEntries.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        s.planEntries.map((pe) => <div key={pe.planId}>{pe.planLabel}</div>)
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap space-y-1">
                      {s.planEntries.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        s.planEntries.map((pe) => <div key={pe.planId}>{pe.moduleLabel}</div>)
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap space-y-1 tabular-nums">
                      {s.planEntries.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        s.planEntries.map((pe) => (
                          <div key={pe.planId}>{pe.roShort || '—'}</div>
                        ))
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap space-y-1 tabular-nums">
                      {s.planEntries.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        s.planEntries.map((pe) => (
                          <div key={pe.planId}>{pe.config.semesters.join(', ') || '—'}</div>
                        ))
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-right font-semibold text-[#1B2A41] whitespace-nowrap space-y-1 tabular-nums">
                      {s.planEntries.length === 0 ? (
                        <span className="text-slate-400">{s.hoursTotal || '—'}</span>
                      ) : (
                        s.planEntries.map((pe) => <div key={pe.planId}>{pe.totalHours}</div>)
                      )}
                    </td>
                    <td className="px-3 py-3 text-center text-xs font-semibold tabular-nums text-[#1B2A41]">
                      {s.streamsCount}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {s.flags.missingRo && (
                          <span className="inline-block rounded-md bg-[#FFF0B8] px-2 py-0.5 text-[11px] font-bold text-[#78350F]">
                            Нет РО
                          </span>
                        )}
                        {s.flags.manualModified && (
                          <span className="inline-block rounded-md bg-[#FFF0B8] px-2 py-0.5 text-[11px] font-bold text-[#78350F]">
                            Изменено вручную
                          </span>
                        )}
                        {s.flags.possibleDuplicate && (
                          <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                            Дубль?
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openSubjectCard(s)}
                        aria-label={`Изменить предмет ${s.nameRu}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-[#1B2A41] hover:border-[#1B2A41] hover:bg-slate-50 transition"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =====================================================================
          MODAL: КАРТОЧКА ПРЕДМЕТА (Screens 2, 3, 4 — Desktop + 390px Mobile!)
      ====================================================================== */}
      {activeSubject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-0 sm:p-4 overflow-y-auto"
          onClick={requestCloseCard}
        >
          <div
            className="w-full sm:max-w-4xl bg-white sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[100vh] sm:max-h-[92vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Card Header */}
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-white shrink-0">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">Карточка предмета</p>
                <h3 className="text-lg sm:text-xl font-extrabold text-[#1B2A41] leading-snug break-words">
                  {draftNameRu || activeSubject.nameRu}
                </h3>
              </div>
              <button
                type="button"
                onClick={requestCloseCard}
                aria-label="Закрыть карточку"
                className="inline-flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-[#1B2A41] hover:bg-slate-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Card Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
              {cardError && (
                <div className="rounded-xl border border-red-200 bg-[#FFDCDC] px-4 py-3 text-xs font-semibold text-[#7F1D1D] space-y-2">
                  <p>{cardError}</p>
                  {gradedRoWarning.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-normal">
                        Затронутые ведомости:{' '}
                        {gradedRoWarning.map((w) => `${w.number} (${w.group}, ${w.status})`).join(', ')}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        className="bg-[#BF5420] text-white"
                        onClick={() => void saveCard({ confirmRemoveGradedRo: true })}
                      >
                        Подтвердить сохранение (оценки не удаляются)
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* 1. Bilingual Names */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Название на русском</label>
                  <input
                    type="text"
                    value={draftNameRu}
                    onChange={(e) => {
                      setDraftNameRu(e.target.value);
                      setIsDirty(true);
                    }}
                    className="h-11 sm:h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-[#1B2A41] focus:outline-none focus:border-[#1B2A41]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Атауы қазақша</label>
                  <input
                    type="text"
                    value={draftNameKk}
                    onChange={(e) => {
                      setDraftNameKk(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Қазақша атауы..."
                    className="h-11 sm:h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-[#1B2A41] focus:outline-none focus:border-[#1B2A41]"
                  />
                </div>
              </div>

              {/* 2. Для какого РУП */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#1B2A41]">Для какого РУП</p>
                <div className="flex flex-wrap gap-2">
                  {(data?.plans || []).map((p) => {
                    const active = activePlanId === p.id;
                    const linked = activeSubject.planEntries.some((pe) => pe.planId === p.id);
                    if (!linked && !active && activeSubject.planEntries.length >= 2) return null;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => loadPlanDraftIntoCard(activeSubject, p.id)}
                        className={`min-h-[44px] sm:min-h-[38px] rounded-lg border px-3.5 py-2 text-xs font-bold transition ${
                          active
                            ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                            : 'border-slate-300 bg-white text-[#1B2A41] hover:bg-slate-50'
                        }`}
                      >
                        {p.shortLabel}
                      </button>
                    );
                  })}
                  <select
                    value={activePlanId}
                    onChange={(e) => loadPlanDraftIntoCard(activeSubject, e.target.value)}
                    aria-label="Выбрать любой РУП"
                    className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#1B2A41]"
                  >
                    <option value="__MANUAL__">Вручную (без привязки к РУП)</option>
                    {(data?.plans || []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.shortLabel} — {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {activePlanObj && (
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {activePlanObj.ruGroups.length > 0 && (
                      <span>
                        Русские группы: {activePlanObj.ruGroups.map((g) => g.name).join(', ')}.{' '}
                      </span>
                    )}
                    {activePlanObj.kkGroups.length > 0 && (
                      <span>
                        Казахские группы: {activePlanObj.kkGroups.map((g) => g.name).join(', ')}
                      </span>
                    )}
                  </p>
                )}
              </div>

              {/* 3. Status Strip (Green #DCF7E6 / Yellow #FFF0B8 / Gray) */}
              {!activePlanEntry && !activeModuleObj ? (
                <div className="rounded-xl bg-[#EEF2F7] px-4 py-3 text-xs text-[#1B2A41]">
                  <strong>В этом РУП предмет не найден.</strong> Выберите модуль, семестры и часы вручную.
                </div>
              ) : isCurrentlyManualModified ? (
                <div className="rounded-xl bg-[#FFF0B8] px-4 py-3 text-xs text-[#1B2A41] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Изменено вручную.</strong>
                    {rupDefaultHours !== undefined
                      ? ` По РУП ${rupDefaultHours} ч, сейчас ${cardTotals.grandTotal} ч.`
                      : ` Сейчас ${cardTotals.grandTotal} ч.`}
                  </span>
                  {activePlanEntry?.rupDefault && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void resetToRup()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-400/60 bg-white px-3 py-1.5 text-xs font-bold text-[#1B2A41] hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Вернуть как в РУП
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-[#DCF7E6] px-4 py-3 text-xs text-[#1B2A41] flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#14532D] shrink-0" />
                  <span>
                    <strong>Заполнено по РУП.</strong> Модуль, РО, часы и семестры можно изменить.
                  </span>
                </div>
              )}

              {/* 4 & 5. Module select + Semesters pills */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">Модуль</label>
                  <select
                    value={draftModuleId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setDraftModuleId(nextId);
                      // Per Section 3.6: changing module clears previous ROs and shows new module's ROs
                      setDraftSelectedRos([]);
                      setDraftHours({});
                      setShowAllModuleRos(true);
                      setIsDirty(true);
                    }}
                    className="h-11 sm:h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#1B2A41]"
                  >
                    <option value="">— Выберите модуль —</option>
                    {(activePlanObj?.modules || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {moduleDropdownLabel(m)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600">
                    Семестры, когда идёт предмет
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: activePlanObj?.maxSemester || 8 }, (_, i) => i + 1).map(
                      (sem) => {
                        const active = draftSemesters.includes(sem);
                        return (
                          <button
                            key={sem}
                            type="button"
                            onClick={() => {
                              if (active) {
                                const semHrs = cardTotals.bySem[sem] || 0;
                                if (
                                  semHrs > 0 &&
                                  !window.confirm(
                                    `В ${sem} семестре указано ${semHrs} ч. Убрать этот семестр? Оценки в БД не удаляются.`
                                  )
                                ) {
                                  return;
                                }
                                setDraftSemesters((prev) => prev.filter((x) => x !== sem));
                              } else {
                                setDraftSemesters((prev) => [...prev, sem].sort((a, b) => a - b));
                                setDraftControls((prev) => ({
                                  ...prev,
                                  [sem]: prev[sem] || 'CREDIT',
                                }));
                              }
                              setIsDirty(true);
                            }}
                            className={`h-11 w-11 sm:h-10 sm:w-10 rounded-lg border text-xs font-bold transition ${
                              active
                                ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                                : 'border-slate-300 bg-white text-[#1B2A41] hover:bg-slate-50'
                            }`}
                          >
                            {sem}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              </div>

              {/* 6, 7, 8. RO x Semesters Hours Table (Desktop) + Vertical Cards (Mobile < 768px) */}
              {activeModuleObj && (
                <div className="space-y-3">
                  {/* DESKTOP TABLE */}
                  <div className="hidden md:block rounded-xl border border-slate-200 overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#EEF2F7] text-[#1B2A41] border-b border-slate-200">
                          <th className="px-4 py-3 text-left font-bold">
                            РО / ОН, которые входят в предмет
                          </th>
                          {sortedDraftSems.map((sem) => (
                            <th key={sem} className="px-2 py-2.5 text-center font-bold w-28">
                              <div>{sem} сем.</div>
                              <div className="text-[10px] font-normal text-slate-500">
                                {rupSemesterToCourseAndTerm(sem).course} курс
                              </div>
                            </th>
                          ))}
                          <th className="px-4 py-3 text-right font-bold w-20">Часы</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleOutcomes.map((o) => {
                          const checked = draftSelectedRos.includes(o.code);
                          const roTotal = cardTotals.byRo[o.code] || 0;
                          return (
                            <tr key={o.code} className={checked ? 'bg-white' : 'bg-slate-50/50'}>
                              <td className="px-4 py-3 align-top">
                                <label className="flex items-start gap-2.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setDraftSelectedRos((prev) => [...prev, o.code]);
                                      } else {
                                        setDraftSelectedRos((prev) =>
                                          prev.filter((c) => c !== o.code)
                                        );
                                      }
                                      setIsDirty(true);
                                    }}
                                    className="mt-0.5 h-4 w-4 rounded accent-[#1B2A41]"
                                  />
                                  <div className="leading-snug">
                                    <p className="text-[#1B2A41]">
                                      <strong className="font-bold">{o.code}.</strong> {o.titleRu}
                                    </p>
                                    {o.titleKk && (
                                      <p className="text-[11px] text-slate-500 mt-0.5">
                                        <strong>{o.codeKk}.</strong> {o.titleKk}
                                      </p>
                                    )}
                                  </div>
                                </label>
                              </td>
                              {sortedDraftSems.map((sem) => (
                                <td key={sem} className="px-2 py-2.5 text-center align-middle">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    disabled={!checked}
                                    value={checked ? draftHours[o.code]?.[sem] ?? '' : ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDraftHours((prev) => ({
                                        ...prev,
                                        [o.code]: { ...(prev[o.code] || {}), [sem]: val },
                                      }));
                                      setIsDirty(true);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                        e.preventDefault();
                                      }
                                    }}
                                    aria-label={`${o.code}, ${sem} семестр, часы`}
                                    className="h-9 w-20 mx-auto rounded-lg border border-slate-300 bg-white text-center font-semibold text-[#1B2A41] tabular-nums disabled:bg-slate-100 disabled:border-slate-200 focus:outline-none focus:border-[#1B2A41]"
                                  />
                                </td>
                              ))}
                              <td className="px-4 py-3 text-right font-extrabold text-[#1B2A41] tabular-nums align-middle">
                                {checked ? roTotal : ''}
                              </td>
                            </tr>
                          );
                        })}

                        {/* Control Row */}
                        <tr className="bg-white border-t border-slate-200">
                          <td className="px-4 py-3 font-bold text-[#1B2A41]">Контроль</td>
                          {sortedDraftSems.map((sem) => (
                            <td key={sem} className="px-2 py-2.5 text-center">
                              <select
                                value={draftControls[sem] || 'CREDIT'}
                                onChange={(e) => {
                                  setDraftControls((prev) => ({
                                    ...prev,
                                    [sem]: e.target.value as SubjectControlKind,
                                  }));
                                  setIsDirty(true);
                                }}
                                className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-[#1B2A41]"
                              >
                                <option value="CREDIT">Зачёт</option>
                                <option value="EXAM">Экзамен</option>
                                <option value="NONE">Нет</option>
                              </select>
                            </td>
                          ))}
                          <td />
                        </tr>

                        {/* Grand Total Row */}
                        <tr className="bg-[#EEF2F7] font-extrabold text-[#1B2A41]">
                          <td className="px-4 py-3">Академических часов всего</td>
                          {sortedDraftSems.map((sem) => (
                            <td key={sem} className="px-2 py-3 text-center tabular-nums">
                              {cardTotals.bySem[sem] || 0}
                            </td>
                          ))}
                          <td className="px-4 py-3 text-right text-base tabular-nums">
                            {cardTotals.grandTotal}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* MOBILE CARDS (< 768px — matches 4-kartochka-telefon.png, zero horizontal scroll!) */}
                  <div className="md:hidden space-y-3">
                    {visibleOutcomes.map((o) => {
                      const checked = draftSelectedRos.includes(o.code);
                      const roTotal = cardTotals.byRo[o.code] || 0;
                      return (
                        <div
                          key={o.code}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3"
                        >
                          <label className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setDraftSelectedRos((prev) => [...prev, o.code]);
                                } else {
                                  setDraftSelectedRos((prev) => prev.filter((c) => c !== o.code));
                                }
                                setIsDirty(true);
                              }}
                              className="mt-0.5 h-5 w-5 rounded accent-[#1B2A41]"
                            />
                            <div className="text-xs leading-snug">
                              <p className="text-[#1B2A41]">
                                <strong>{o.code}.</strong> {o.titleRu}
                              </p>
                              {o.titleKk && (
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  <strong>{o.codeKk}.</strong> {o.titleKk}
                                </p>
                              )}
                            </div>
                          </label>
                          {checked && (
                            <div className="flex flex-wrap items-end gap-2.5 pl-7">
                              {sortedDraftSems.map((sem) => (
                                <div key={sem} className="space-y-1">
                                  <label className="block text-[11px] text-slate-500">
                                    {sem} сем.
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={draftHours[o.code]?.[sem] ?? ''}
                                    onChange={(e) => {
                                      setDraftHours((prev) => ({
                                        ...prev,
                                        [o.code]: { ...(prev[o.code] || {}), [sem]: e.target.value },
                                      }));
                                      setIsDirty(true);
                                    }}
                                    className="h-11 w-20 rounded-lg border border-slate-300 text-center text-sm font-bold text-[#1B2A41] tabular-nums"
                                  />
                                </div>
                              ))}
                              <div className="pb-2 pl-1 text-xs">
                                <p className="text-[11px] text-slate-500">Всего</p>
                                <p className="font-extrabold text-[#1B2A41] text-sm tabular-nums">
                                  {roTotal}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                      <p className="text-xs font-bold text-[#1B2A41]">Контроль</p>
                      <div className="flex flex-wrap gap-2.5">
                        {sortedDraftSems.map((sem) => (
                          <div key={sem} className="space-y-1">
                            <label className="block text-[11px] text-slate-500">{sem} сем.</label>
                            <select
                              value={draftControls[sem] || 'CREDIT'}
                              onChange={(e) => {
                                setDraftControls((prev) => ({
                                  ...prev,
                                  [sem]: e.target.value as SubjectControlKind,
                                }));
                                setIsDirty(true);
                              }}
                              className="h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
                            >
                              <option value="CREDIT">Зачёт</option>
                              <option value="EXAM">Экзамен</option>
                              <option value="NONE">Нет</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#EEF2F7] p-3.5 space-y-2">
                      <p className="text-xs font-bold text-[#1B2A41]">Академических часов всего</p>
                      <div className="flex flex-wrap gap-5 text-xs">
                        {sortedDraftSems.map((sem) => (
                          <div key={sem}>
                            <p className="text-[11px] text-slate-500">{sem} сем.</p>
                            <p className="font-extrabold text-[#1B2A41] text-sm tabular-nums">
                              {cardTotals.bySem[sem] || 0}
                            </p>
                          </div>
                        ))}
                        <div>
                          <p className="text-[11px] text-slate-500">Всего</p>
                          <p className="font-extrabold text-[#1B2A41] text-base tabular-nums">
                            {cardTotals.grandTotal}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Toggle extra module ROs */}
                  {allModOutcomes.length > draftSelectedRos.length && (
                    <button
                      type="button"
                      onClick={() => setShowAllModuleRos((v) => !v)}
                      className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-[#1B2A41] hover:bg-slate-50"
                    >
                      {showAllModuleRos
                        ? 'Показать только выбранные РО'
                        : `Добавить РО (в модуле ещё ${hiddenOutcomesCount})`}
                    </button>
                  )}
                </div>
              )}

              {/* 9. Live Preview: Как увидят преподаватели и студенты */}
              <div className="space-y-2.5 pt-1">
                <p className="text-xs font-extrabold text-[#1B2A41]">
                  Как увидят преподаватели и студенты
                </p>
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-[#FAFBFD] px-4">
                  {sortedDraftSems.map((sem) => {
                    // Show ROs that have hours in this semester (or all selected ROs if none explicitly assigned)
                    const semRos = draftSelectedRos.filter(
                      (ro) => (numericDraftHours[ro]?.[sem] || 0) > 0
                    );
                    const effectiveRos = semRos.length > 0 ? semRos : draftSelectedRos;
                    const ruPreview = formatSubjectDisplayByLang({
                      moduleKind: activeModuleObj?.kind || null,
                      moduleNum: activeModuleObj?.num ?? null,
                      roCodes: effectiveRos,
                      nameRu: draftNameRu,
                      nameKk: draftNameKk,
                      lang: 'ru',
                    });
                    const kkPreview = formatSubjectDisplayByLang({
                      moduleKind: activeModuleObj?.kind || null,
                      moduleNum: activeModuleObj?.num ?? null,
                      roCodes: effectiveRos,
                      nameRu: draftNameRu,
                      nameKk: draftNameKk,
                      lang: 'kk',
                    });
                    return (
                      <div key={sem} className="grid gap-3 py-3 sm:grid-cols-2 text-xs">
                        <div>
                          <p className="text-[11px] text-slate-500">{sem} семестр, русские группы</p>
                          <p className="font-semibold text-[#1B2A41] mt-0.5 leading-snug">
                            {ruPreview}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">
                            {sem} семестр, казахские группы
                          </p>
                          <p className="font-semibold text-[#1B2A41] mt-0.5 leading-snug">
                            {kkPreview}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 10. Footer */}
            <div className="border-t border-slate-200 bg-white px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-500 leading-snug">
                {activePlanObj && (activePlanObj.ruGroups.length > 0 || activePlanObj.kkGroups.length > 0) ? (
                  <>
                    Изменится у групп:{' '}
                    {[...activePlanObj.ruGroups, ...activePlanObj.kkGroups]
                      .map((g) => g.name)
                      .join(', ')}
                    . Утверждённые ведомости тоже обновятся.
                  </>
                ) : (
                  <>Утверждённые ведомости предмета тоже обновятся без изменения оценок.</>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void toggleArchiveSubject(activeSubject)}
                  className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <Archive className="h-3.5 w-3.5" />
                  {activeSubject.archived ? 'Из архива' : 'В архив'}
                </button>
                <button
                  type="button"
                  onClick={requestCloseCard}
                  className="min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white px-4 text-xs font-bold text-[#1B2A41] hover:bg-slate-50"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveCard()}
                  className="min-h-[44px] sm:min-h-[38px] rounded-lg bg-[#BF5420] hover:bg-[#A64619] px-5 text-xs font-bold text-white shadow-xs transition disabled:opacity-60"
                >
                  {saving ? 'Сохранение...' : 'Сохранить'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
