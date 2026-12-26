'use client';

import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SearchableSelect } from '@/components/ui/searchable-select';

export interface PracticeItemDto {
  id: string;
  code: string;
  kind: 'PRODUCTION' | 'EDUCATIONAL';
  academicYear: string;
  semester: number;
  rupSemester: number;
  course: number;
  groupId: string;
  groupName: string;
  groupLanguage: 'kk' | 'ru';
  moduleNum: number;
  moduleCode: string;
  moduleTitleRu: string | null;
  moduleTitleKk: string | null;
  title: string;
  titleRu: string;
  titleKk: string;
  roCodesText: string;
  roLabel: string;
  hoursTotal: number;
  hoursManual: boolean;
  checkHoursFlag: boolean;
  controlRaw: string | null;
  controlLabel: string;
  isMixedControl: boolean;
  startDate: string | null;
  endDate: string | null;
  dateAccuracy: string | null;
  dateRange: string;
  note: string | null;
  teacherId: string | null;
  teacherName: string | null;
  streamId: string | null;
  importBatchId: string | null;
  statements: Array<{ id: string; number: string; type: string; status: string }>;
  gradesCount: number;
  outcomes: Array<{
    id: string;
    roCode: string;
    hours: number | null;
    textKk: string | null;
    textRu: string | null;
  }>;
}

interface ImportPreview {
  totalInExcel: number;
  productionCount: number;
  educationalCount: number;
  productionHoursSum: number;
  sem1ProductionCount: number;
  sem2ProductionCount: number;
  totalOutcomes: number;
  newCount: number;
  existingCount: number;
  missingGroups: string[];
  emptyControlRows: Array<{ code: string; groupName: string; title: string }>;
  mixedControlRows: Array<{ code: string; groupName: string; title: string; control: string }>;
  checkHoursRows: Array<{ code: string; groupName: string; title: string; hours: number; note: string }>;
}

const PRACTICE_UI_TEXT = {
  ru: {
    heading: 'Практики групп (Б-37)',
    subtitle:
      'Производственная и учебная практика по РУП 2026–2027. Каждая практика закреплена за своей группой и не прибавляется к ставке преподавателя.',
    uploadExcel: 'Загрузить Excel практик',
    rollback: 'Отменить последнюю загрузку',
    loading: 'Загрузка практик групп...',
    kpiTotal: 'Всего практик',
    kpiProdHours: 'Часов производственной',
    kpiAssigned: 'Назначен преподаватель',
    kpiUnassigned: 'Практики без преподавателя',
    kpiControl: 'Разный / не указ. контроль',
  },
  kk: {
    heading: 'Топтардың тәжірибелері (Б-37)',
    subtitle:
      '2026–2027 ОЖЖ бойынша өндірістік және оқу тәжірибесі. Әр тәжірибе өз тобына бекітілген және оқытушының мөлшерлемесіне қосылмайды.',
    uploadExcel: 'Тәжірибе Excel жүктеу',
    rollback: 'Соңғы жүктеуді болдырмау',
    loading: 'Топтардың тәжірибелері жүктелуде...',
    kpiTotal: 'Барлық тәжірибе',
    kpiProdHours: 'Өндірістік сағаттар',
    kpiAssigned: 'Оқытушы тағайындалған',
    kpiUnassigned: 'Оқытушысыз тәжірибелер',
    kpiControl: 'Әртүрлі / көрсетілмеген бақылау',
  },
  en: {
    heading: 'Group Practices (B-37)',
    subtitle:
      'Production and educational practices for 2026–2027. Each practice belongs to a single group and is tracked separately from teaching rate.',
    uploadExcel: 'Upload Practices Excel',
    rollback: 'Rollback Last Import',
    loading: 'Loading group practices...',
    kpiTotal: 'Total Practices',
    kpiProdHours: 'Production Hours',
    kpiAssigned: 'Teacher Assigned',
    kpiUnassigned: 'Unassigned Practices',
    kpiControl: 'Mixed / Unspecified Control',
  },
} as const;

function detectClientLocale(): 'ru' | 'kk' | 'en' {
  if (typeof document === 'undefined') return 'ru';
  const cookieMatch = document.cookie.match(/(?:^|;\s*)etec_locale=(kk|ru|en)/);
  const raw = cookieMatch?.[1] || document.documentElement.lang || 'ru';
  if (raw === 'kk' || raw === 'en') return raw;
  return 'ru';
}

/**
 * Reusable Block Б-37 «Практика группы»
 * Parameterized by `groupId` / `readOnly` / `locale` so it can be embedded in Admin, Teacher, Student, or Dispatcher pages.
 */
export function AdminPracticesPanel({
  fixedGroupId,
  readOnly = false,
  locale,
  onAssignedChange,
}: {
  fixedGroupId?: string;
  readOnly?: boolean;
  locale?: 'ru' | 'kk' | 'en';
  onAssignedChange?: () => void;
}) {
  const [resolvedLocale, setResolvedLocale] = React.useState<'ru' | 'kk' | 'en'>(locale || 'ru');
  React.useEffect(() => {
    setResolvedLocale(locale || detectClientLocale());
  }, [locale]);
  const t = PRACTICE_UI_TEXT[resolvedLocale];
  const [practices, setPractices] = React.useState<PracticeItemDto[]>([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string; course: number }>>([]);
  const [teachers, setTeachers] = React.useState<Array<{ id: string; fullName: string }>>([]);
  const [batches, setBatches] = React.useState<string[]>([]);
  const [stats, setStats] = React.useState<{
    total: number;
    productionCount: number;
    educationalCount: number;
    productionHoursSum: number;
    sem1ProductionCount: number;
    sem2ProductionCount: number;
    assignedCount: number;
    unassignedCount: number;
    mixedControlCount: number;
    unspecifiedControlCount: number;
    checkHoursCount: number;
  } | null>(null);
  const [canManage, setCanManage] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Filters
  const [groupFilter, setGroupFilter] = React.useState(fixedGroupId || 'ALL');
  const [semesterFilter, setSemesterFilter] = React.useState('ALL');
  const [kindFilter, setKindFilter] = React.useState('ALL');
  const [assignFilter, setAssignFilter] = React.useState<'ALL' | 'UNASSIGNED' | 'ASSIGNED' | 'CHECK_HOURS'>('ALL');
  const [search, setSearch] = React.useState('');

  // Import preview modal
  const [importBase64, setImportBase64] = React.useState('');
  const [importPreview, setImportPreview] = React.useState<ImportPreview | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Assign / Edit hours modals
  const [assignTarget, setAssignTarget] = React.useState<PracticeItemDto | null>(null);
  const [selectedTeacherId, setSelectedTeacherId] = React.useState('');
  const [hoursTarget, setHoursTarget] = React.useState<PracticeItemDto | null>(null);
  const [hoursInput, setHoursInput] = React.useState('');
  const [controlInput, setControlInput] = React.useState('');

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = fixedGroupId ? `?groupId=${encodeURIComponent(fixedGroupId)}` : '';
      const res = await fetch(`/api/admin/practices${qs}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось загрузить практики');
        return;
      }
      setPractices(j.practices || []);
      setGroups(j.groups || []);
      setTeachers(j.teachers || []);
      setBatches(j.batches || []);
      setStats(j.stats || null);
      setCanManage(Boolean(j.canManage) && !readOnly);
    } finally {
      setLoading(false);
    }
  }, [fixedGroupId, readOnly]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return practices.filter((p) => {
      if (groupFilter !== 'ALL' && p.groupId !== groupFilter) return false;
      if (semesterFilter !== 'ALL' && String(p.semester) !== semesterFilter) return false;
      if (kindFilter !== 'ALL' && p.kind !== kindFilter) return false;
      if (assignFilter === 'UNASSIGNED' && p.teacherId) return false;
      if (assignFilter === 'ASSIGNED' && !p.teacherId) return false;
      if (assignFilter === 'CHECK_HOURS' && !p.checkHoursFlag) return false;
      if (q) {
        const hay = `${p.code} ${p.groupName} ${p.title} ${p.titleRu} ${p.titleKk} ${p.moduleCode} ${p.roLabel} ${p.teacherName || ''} ${p.controlLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [practices, groupFilter, semesterFilter, kindFilter, assignFilter, search]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const arr = await file.arrayBuffer();
      const bytes = new Uint8Array(arr);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const base64 = btoa(binary);
      setImportBase64(base64);

      const res = await fetch('/api/admin/practices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PREVIEW_IMPORT', fileBase64: base64 }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось прочитать файл Excel');
        return;
      }
      setImportPreview(j.preview);
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function commitImport() {
    if (!importBase64) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/practices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'COMMIT_IMPORT', fileBase64: importBase64 }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка загрузки практик');
        return;
      }
      setImportPreview(null);
      setImportBase64('');
      setNotice(`Загружено практик: создано ${j.created}, обновлено ${j.updated}.`);
      await loadData();
      onAssignedChange?.();
    } finally {
      setBusy(false);
    }
  }

  async function rollbackBatch(batchId: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/practices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ROLLBACK_IMPORT', batchId }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось отменить загрузку');
        return;
      }
      setNotice(
        `Откат выполнен: удалено ${j.deletedCount}${
          j.skippedWithGrades?.length ? `, сохранено с оценками: ${j.skippedWithGrades.length}` : ''
        }.`
      );
      await loadData();
      onAssignedChange?.();
    } finally {
      setBusy(false);
    }
  }

  async function submitAssign() {
    if (!assignTarget || !selectedTeacherId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const isTransfer = Boolean(assignTarget.teacherId && assignTarget.teacherId !== selectedTeacherId);
      const res = await fetch('/api/admin/practices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ASSIGN_TEACHER',
          practiceId: assignTarget.id,
          teacherId: selectedTeacherId,
          transfer: isTransfer,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось назначить преподавателя');
        return;
      }
      setNotice(
        `${isTransfer ? 'Практика передана' : 'Назначен преподаватель'}: ${j.teacherName}${
          j.mixedControlWarning ? ` · ${j.mixedControlWarning}` : ''
        }`
      );
      setAssignTarget(null);
      await loadData();
      onAssignedChange?.();
    } finally {
      setBusy(false);
    }
  }

  async function submitHours() {
    if (!hoursTarget) return;
    const h = Number(hoursInput.replace(/[^\d]/g, ''));
    if (!h || h <= 0) {
      setError('Укажите корректное число часов.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/practices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_HOURS',
          practiceId: hoursTarget.id,
          hoursTotal: h,
          controlRaw: controlInput,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось обновить часы');
        return;
      }
      setNotice(`Часы практики ${hoursTarget.code} обновлены (${h} ч, отмечено «Изменено вручную»).`);
      setHoursTarget(null);
      await loadData();
      onAssignedChange?.();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        {t.loading}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#1B2A41] flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-[#C9511B]" />
            {t.heading}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                onChange={handleFileSelect}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
              >
                <Upload className="h-3.5 w-3.5 mr-1.5" />
                {t.uploadExcel}
              </Button>
              {batches.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void rollbackBatch(batches[0])}
                  className="text-red-700 border-red-200 hover:bg-red-50"
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />
                  {t.rollback}
                </Button>
              )}
            </>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => void loadData()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <p className="text-[11px] text-slate-500">{t.kpiTotal}</p>
            <p className="text-xl font-extrabold text-[#1B2A41] tabular-nums">{stats.total}</p>
            <p className="text-[10px] text-slate-400">
              Произв.: {stats.productionCount} · Учебн.: {stats.educationalCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
            <p className="text-[11px] text-slate-500">{t.kpiProdHours}</p>
            <p className="text-xl font-extrabold text-[#1B2A41] tabular-nums">
              {stats.productionHoursSum.toLocaleString('ru-RU')}
            </p>
            <p className="text-[10px] text-slate-400">
              1 сем: {stats.sem1ProductionCount} · 2 сем: {stats.sem2ProductionCount}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <p className="text-[11px] text-emerald-800">{t.kpiAssigned}</p>
            <p className="text-xl font-extrabold text-emerald-900 tabular-nums">
              {stats.assignedCount}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
            <p className="text-[11px] text-amber-900">{t.kpiUnassigned}</p>
            <p className="text-xl font-extrabold text-amber-950 tabular-nums">
              {stats.unassignedCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <p className="text-[11px] text-slate-600">{t.kpiControl}</p>
            <p className="text-xl font-extrabold text-[#1B2A41] tabular-nums">
              {stats.mixedControlCount} / {stats.unspecifiedControlCount}
            </p>
            {stats.checkHoursCount > 0 && (
              <p className="text-[10px] font-bold text-[#C9511B]">
                Проверить часы: {stats.checkHoursCount}
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {!fixedGroupId && groups.length > 0 && (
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
            className="w-48"
            buttonClassName="h-9 text-xs"
          />
        )}
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
        >
          <option value="ALL">Вид: все</option>
          <option value="PRODUCTION">Производственная</option>
          <option value="EDUCATIONAL">Учебная</option>
        </select>
        <select
          value={semesterFilter}
          onChange={(e) => setSemesterFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
        >
          <option value="ALL">Полугодие: все</option>
          <option value="1">1 полугодие</option>
          <option value="2">2 полугодие</option>
        </select>
        <select
          value={assignFilter}
          onChange={(e) => setAssignFilter(e.target.value as typeof assignFilter)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#1B2A41]"
        >
          <option value="ALL">Статус: все</option>
          <option value="UNASSIGNED">Без преподавателя</option>
          <option value="ASSIGNED">Назначен преподаватель</option>
          <option value="CHECK_HOURS">Проверить часы</option>
        </select>
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск: ПП-013, КМ 2, ОН 2.5, тәжірибе..."
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs text-[#1B2A41] focus:border-[#C9511B] focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Practices Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-auto max-h-[540px]">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#1B2A41] text-white text-left">
                <th className="px-3 py-3 font-bold whitespace-nowrap">Код / Группа</th>
                <th className="px-3 py-3 font-bold">Практика / Модуль / РО</th>
                <th className="px-2.5 py-3 font-bold text-center whitespace-nowrap">Сем.</th>
                <th className="px-2.5 py-3 font-bold text-center whitespace-nowrap">Часы</th>
                <th className="px-2.5 py-3 font-bold whitespace-nowrap">Контроль</th>
                <th className="px-3 py-3 font-bold whitespace-nowrap">Даты</th>
                <th className="px-3 py-3 font-bold whitespace-nowrap">Преподаватель</th>
                {canManage && (
                  <th className="sticky right-0 z-20 bg-[#1B2A41] px-3 py-3 font-bold text-right border-l border-slate-700/80 shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.28)]">
                    Действия
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 8 : 7} className="px-4 py-10 text-center text-slate-400">
                    Практики не найдены. Нажмите «Загрузить Excel практик», чтобы импортировать 177 практик.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="group hover:bg-slate-50/70 align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-bold text-[#1B2A41]">{p.groupName}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {p.code} · {p.groupLanguage === 'kk' ? 'ҚАЗ' : 'РУС'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={p.kind === 'PRODUCTION' ? 'secondary' : 'outline'}
                          className="text-[10px]"
                        >
                          {p.kind === 'PRODUCTION' ? 'Произв.' : 'Учебн.'}
                        </Badge>
                        <span className="font-bold text-[#1B2A41]">{p.title}</span>
                      </div>
                      <p className="text-[11px] font-semibold text-[#C9511B] mt-0.5">
                        {p.moduleCode}
                        {p.roLabel ? ` · ${p.roLabel}` : ''}
                      </p>
                      {(p.groupLanguage === 'kk' ? p.moduleTitleKk || p.moduleTitleRu : p.moduleTitleRu || p.moduleTitleKk) && (
                        <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                          {p.groupLanguage === 'kk'
                            ? p.moduleTitleKk || p.moduleTitleRu
                            : p.moduleTitleRu || p.moduleTitleKk}
                        </p>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 text-center font-bold text-[#1B2A41] whitespace-nowrap">
                      {p.semester} сем.
                      <div className="text-[10px] font-normal text-slate-400">РУП {p.rupSemester}</div>
                    </td>
                    <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                      {canManage ? (
                        <button
                          type="button"
                          title="Нажмите, чтобы открыть карточку (часы и контроль)"
                          onClick={() => {
                            setHoursTarget(p);
                            setHoursInput(String(p.hoursTotal));
                            setControlInput(p.controlRaw || '');
                          }}
                          className="inline-flex flex-col items-center rounded-md px-1.5 py-0.5 hover:bg-orange-50 hover:ring-1 hover:ring-[#C9511B]/40 transition cursor-pointer"
                        >
                          <span className="font-extrabold text-[#1B2A41] tabular-nums inline-flex items-center gap-1">
                            {p.hoursTotal} ч
                            <Pencil className="h-2.5 w-2.5 text-slate-400 group-hover:text-[#C9511B]" />
                          </span>
                          {p.hoursManual && (
                            <span className="text-[9px] font-bold text-blue-700">Изменено вручную</span>
                          )}
                          {p.checkHoursFlag && (
                            <span className="text-[9px] font-bold text-amber-700">Проверить часы</span>
                          )}
                        </button>
                      ) : (
                        <>
                          <span className="font-extrabold text-[#1B2A41] tabular-nums">{p.hoursTotal} ч</span>
                          {p.hoursManual && (
                            <div className="text-[9px] font-bold text-blue-700">Изменено вручную</div>
                          )}
                          {p.checkHoursFlag && (
                            <div className="text-[9px] font-bold text-amber-700">Проверить часы</div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      {canManage ? (
                        <button
                          type="button"
                          title="Нажмите, чтобы изменить вид контроля"
                          onClick={() => {
                            setHoursTarget(p);
                            setHoursInput(String(p.hoursTotal));
                            setControlInput(p.controlRaw || '');
                          }}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold transition cursor-pointer hover:ring-1 hover:ring-[#C9511B]/50 ${
                            p.isMixedControl
                              ? 'bg-amber-100 text-amber-900'
                              : !p.controlRaw
                              ? 'bg-slate-100 text-slate-500'
                              : 'bg-slate-100 text-[#1B2A41]'
                          }`}
                        >
                          {p.controlLabel}
                          <Pencil className="h-2.5 w-2.5 opacity-60" />
                        </button>
                      ) : (
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            p.isMixedControl
                              ? 'bg-amber-100 text-amber-900'
                              : !p.controlRaw
                              ? 'bg-slate-100 text-slate-500'
                              : 'bg-slate-100 text-[#1B2A41]'
                          }`}
                        >
                          {p.controlLabel}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                      {p.dateRange || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {p.teacherName ? (
                        <span className="font-semibold text-emerald-800">{p.teacherName}</span>
                      ) : (
                        <span className="text-slate-400">Не назначен</span>
                      )}
                    </td>
                    {canManage && (
                      <td className="sticky right-0 z-10 bg-white group-hover:bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap border-l border-slate-200/80 shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.1)]">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => {
                              setAssignTarget(p);
                              setSelectedTeacherId(p.teacherId || teachers[0]?.id || '');
                            }}
                          >
                            <UserPlus className="h-3 w-3 mr-1" />
                            {p.teacherId ? 'Передать' : 'Назначить'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            title="Изменить часы / контроль"
                            onClick={() => {
                              setHoursTarget(p);
                              setHoursInput(String(p.hoursTotal));
                              setControlInput(p.controlRaw || '');
                            }}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Import Modal (Б-10) */}
      {importPreview &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
            onClick={() => setImportPreview(null)}
          >
            <div
              className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#1B2A41]">
                  Проверьте загрузку практик перед сохранением
                </h3>
                <button type="button" onClick={() => setImportPreview(null)} className="text-slate-400">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-lg bg-slate-50 p-2.5 border">
                    <div className="text-slate-500">Всего в Excel</div>
                    <div className="text-lg font-extrabold text-[#1B2A41]">{importPreview.totalInExcel}</div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 p-2.5 border border-emerald-200">
                    <div className="text-emerald-700">Новых</div>
                    <div className="text-lg font-extrabold text-emerald-900">{importPreview.newCount}</div>
                  </div>
                  <div className="rounded-lg bg-blue-50 p-2.5 border border-blue-200">
                    <div className="text-blue-700">Уже есть (обновятся)</div>
                    <div className="text-lg font-extrabold text-blue-900">{importPreview.existingCount}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 border">
                    <div className="text-slate-500">Часов произв.</div>
                    <div className="text-lg font-extrabold text-[#1B2A41]">
                      {importPreview.productionHoursSum.toLocaleString('ru-RU')}
                    </div>
                  </div>
                </div>
                <p className="text-slate-600">
                  Производственных: <strong>{importPreview.productionCount}</strong> (1 сем.:{' '}
                  {importPreview.sem1ProductionCount}, 2 сем.: {importPreview.sem2ProductionCount}) · Учебных:{' '}
                  <strong>{importPreview.educationalCount}</strong> · Записей РО:{' '}
                  <strong>{importPreview.totalOutcomes}</strong>.
                </p>
                {importPreview.missingGroups.length > 0 && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                    <strong>Не найдены группы ({importPreview.missingGroups.length}):</strong>{' '}
                    {importPreview.missingGroups.join(', ')}
                  </div>
                )}
                {importPreview.checkHoursRows.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    <strong>Отметка «Проверить часы» ({importPreview.checkHoursRows.length}):</strong>{' '}
                    {importPreview.checkHoursRows.map((r) => `${r.groupName} (${r.code}, ${r.hours}ч)`).join('; ')}
                  </div>
                )}
                {importPreview.mixedControlRows.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    <strong>Разный контроль по РО ({importPreview.mixedControlRows.length}) — ведомость не создаётся автоматически:</strong>{' '}
                    {importPreview.mixedControlRows.map((r) => `${r.groupName} ${r.code} (${r.control})`).join('; ')}
                  </div>
                )}
                {importPreview.emptyControlRows.length > 0 && (
                  <p className="text-slate-500">
                    Вид контроля не указан в РУП у {importPreview.emptyControlRows.length} карточек (будет «Не указан»).
                  </p>
                )}
              </div>
              <div className="border-t border-slate-200 bg-[#F7F9FC] px-5 py-3 flex justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setImportPreview(null)} disabled={busy}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void commitImport()}
                  className="bg-[#1B2A41] hover:bg-[#132033] text-white font-bold"
                >
                  {busy ? 'Загрузка...' : 'Подтвердить и загрузить'}
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Assign / Transfer Teacher Modal */}
      {assignTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
            onClick={() => setAssignTarget(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-extrabold text-[#1B2A41]">
                {assignTarget.teacherId ? 'Передать практику преподавателю' : 'Назначить преподавателя на практику'}
              </h3>
              <div className="rounded-xl bg-slate-50 border p-3 text-xs space-y-1">
                <p className="font-bold text-[#1B2A41]">
                  {assignTarget.groupName} · {assignTarget.title}
                </p>
                <p className="text-slate-600">
                  {assignTarget.moduleCode} · {assignTarget.roLabel} · {assignTarget.semester} сем. ·{' '}
                  <strong>{assignTarget.hoursTotal} ч</strong> · {assignTarget.controlLabel}
                </p>
                {assignTarget.teacherName && (
                  <p className="text-amber-800 font-semibold">
                    Сейчас назначен: {assignTarget.teacherName} (новая запись не создаётся — практика будет передана).
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Преподаватель</label>
                <SearchableSelect
                  value={selectedTeacherId}
                  onChange={setSelectedTeacherId}
                  options={teachers.map((t) => ({
                    value: t.id,
                    label: t.fullName,
                    group: 'Преподаватели',
                  }))}
                  placeholder="Выберите преподавателя..."
                  searchPlaceholder="Поиск по фамилии..."
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setAssignTarget(null)}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !selectedTeacherId}
                  onClick={() => void submitAssign()}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                >
                  {assignTarget.teacherId ? 'Передать' : 'Назначить'}
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Edit Hours Modal */}
      {hoursTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
            onClick={() => setHoursTarget(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-extrabold text-[#1B2A41]">
                Изменить часы и контроль ({hoursTarget.code})
              </h3>
              <p className="text-xs text-slate-600">
                {hoursTarget.groupName} — {hoursTarget.title}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Часы</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={hoursInput}
                    onChange={(e) => setHoursInput(e.target.value.replace(/[^\d]/g, ''))}
                    className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm font-bold text-[#1B2A41]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Вид контроля</label>
                  <input
                    type="text"
                    value={controlInput}
                    onChange={(e) => setControlInput(e.target.value)}
                    placeholder="зачёт / экзамен"
                    className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs text-[#1B2A41]"
                  />
                  <div className="flex gap-1.5 pt-0.5">
                    {(['зачёт', 'экзамен'] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setControlInput(preset)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setHoursTarget(null)}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void submitHours()}
                  className="bg-[#1B2A41] text-white font-bold"
                >
                  Сохранить (Изменено вручную)
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
