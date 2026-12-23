'use client';

import {
  BookOpenCheck,
  ChevronDown,
  ChevronRight,
  Search,
  Upload,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { RupCohort, RupPlan } from '@/lib/rup-outcomes';

interface RupOutcomesResponse {
  canManage: boolean;
  updatedAt: string | null;
  summary: {
    plansCount: number;
    modulesCount: number;
    outcomesCount: number;
    cohorts: RupCohort[];
  };
  plans: RupPlan[];
}

export function RupOutcomesBrowser() {
  const [data, setData] = React.useState<RupOutcomesResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [cohortFilter, setCohortFilter] = React.useState<'ALL' | RupCohort>('ALL');
  const [dualFilter, setDualFilter] = React.useState<'ALL' | 'DUAL' | 'NONDUAL'>('ALL');
  const [selectedPlanId, setSelectedPlanId] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [expandedModIds, setExpandedModIds] = React.useState<Record<string, boolean>>({});

  // Upload form (Admin / Registrar / Dept Head)
  const [showUpload, setShowUpload] = React.useState(false);
  const [uploadFile, setUploadFile] = React.useState<File | null>(null);
  const [uploadCohort, setUploadCohort] = React.useState<RupCohort>('2025-2026');
  const [uploadDual, setUploadDual] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/rup/outcomes', { cache: 'no-store' });
      if (res.ok) {
        const j: RupOutcomesResponse = await res.json();
        setData(j);
        if (!selectedPlanId && j.plans[0]) {
          setSelectedPlanId(j.plans[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [selectedPlanId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const filteredPlans = React.useMemo(() => {
    return (data?.plans || []).filter((p) => {
      if (cohortFilter !== 'ALL' && p.cohort !== cohortFilter) return false;
      if (dualFilter === 'DUAL' && !p.isDual) return false;
      if (dualFilter === 'NONDUAL' && p.isDual) return false;
      return true;
    });
  }, [data, cohortFilter, dualFilter]);

  const activePlan = React.useMemo(() => {
    return (
      filteredPlans.find((p) => p.id === selectedPlanId) ||
      filteredPlans[0] ||
      null
    );
  }, [filteredPlans, selectedPlanId]);

  const filteredModules = React.useMemo(() => {
    if (!activePlan) return [];
    const q = search.trim().toLowerCase();
    if (!q) return activePlan.modules;
    return activePlan.modules.filter((m) => {
      if (
        m.code.toLowerCase().includes(q) ||
        m.altCode.toLowerCase().includes(q) ||
        m.titleRu.toLowerCase().includes(q) ||
        m.titleKk.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (m.disciplines.some((d) => d.toLowerCase().includes(q))) return true;
      return m.outcomes.some(
        (o) =>
          o.code.toLowerCase().includes(q) ||
          o.codeKk.toLowerCase().includes(q) ||
          o.titleRu.toLowerCase().includes(q) ||
          o.titleKk.toLowerCase().includes(q) ||
          o.disciplines.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [activePlan, search]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) return;
    setUploading(true);
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('cohort', uploadCohort);
      fd.append('isDual', String(uploadDual));
      fd.append('mode', 'MERGE');
      const res = await fetch('/api/rup/outcomes', { method: 'POST', body: fd });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось загрузить файл РУП');
        return;
      }
      setNotice(
        `Загружено планов: ${j.importedPlans}, модулей: ${j.importedModules}, результатов обучения (РО): ${j.importedOutcomes}.`
      );
      setUploadFile(null);
      setShowUpload(false);
      await load();
    } finally {
      setUploading(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="py-10 text-center text-xs text-slate-500">
        Загрузка каталога модулей (КМ/ООМ) и результатов обучения (РО/ОН)...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Header bar + KPI summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpenCheck className="h-5 w-5 text-[#EA580C]" />
            <h2 className="text-sm sm:text-base font-extrabold text-[#182840]">
              Каталог модулей (ООМ / КМ) и результатов обучения (ОН / РО) по РУП
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Планов РУП: <strong>{data?.summary.plansCount || 0}</strong> • Модулей:{' '}
            <strong>{data?.summary.modulesCount || 0}</strong> • Результатов обучения (РО/ОН):{' '}
            <strong>{data?.summary.outcomesCount || 0}</strong>. Автоматически связываются с Зачётными ведомостями по году поступления группы (24–25 / 25–26).
          </p>
        </div>

        {data?.canManage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowUpload((v) => !v)}
          >
            <Upload className="h-3.5 w-3.5 mr-1 text-[#EA580C]" />
            {showUpload ? 'Скрыть импорт' : 'Загрузить РУП (.xlsx)'}
          </Button>
        )}
      </div>

      {/* Optional Excel RUP Upload Panel */}
      {showUpload && data?.canManage && (
        <Card className="border-etec-200 bg-etec-50/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Импорт официального файла РУП (.xlsx)</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Набор (год поступления)
                </label>
                <select
                  value={uploadCohort}
                  onChange={(e) => setUploadCohort(e.target.value as RupCohort)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                >
                  <option value="2025-2026">2025–2026 (поступившие в 2025 г.)</option>
                  <option value="2024-2025">2024–2025 (поступившие в 2024 г.)</option>
                  <option value="2023-2024">2023–2024 (поступившие в 2023 г.)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Форма обучения
                </label>
                <select
                  value={uploadDual ? 'true' : 'false'}
                  onChange={(e) => setUploadDual(e.target.value === 'true')}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                >
                  <option value="true">Дуальное обучение</option>
                  <option value="false">Недуальное обучение</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Файл РУП (.xlsx / .docx)
                </label>
                <Input
                  type="file"
                  accept=".xlsx,.docx"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="h-9 bg-white text-xs"
                  required
                />
              </div>
              <Button type="submit" size="sm" disabled={uploading || !uploadFile}>
                <Upload className="h-3.5 w-3.5 mr-1" />
                {uploading ? 'Разбор РУП...' : 'Импортировать модули и РО'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs">
          {(
            [
              ['ALL', 'Все наборы'],
              ['2025-2026', '25–26 (пост. 2025)'],
              ['2024-2025', '24–25 (пост. 2024)'],
              ['2023-2024', '23–24 (пост. 2023)'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setCohortFilter(val)}
              className={`rounded-md px-2.5 py-1 font-semibold transition ${
                cohortFilter === val
                  ? 'bg-[#182840] text-white'
                  : 'text-slate-600 hover:text-[#182840]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs">
          {(
            [
              ['ALL', 'Все формы'],
              ['DUAL', 'Дуальное'],
              ['NONDUAL', 'Недуальное'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setDualFilter(val)}
              className={`rounded-md px-2.5 py-1 font-semibold transition ${
                dualFilter === val
                  ? 'bg-[#EA580C] text-white'
                  : 'text-slate-600 hover:text-[#182840]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск модуля (КМ 7), РО (РО 7.1) или дисциплины..."
            className="h-9 pl-9 bg-white text-xs"
          />
        </div>
      </div>

      {/* Plan selector chips + Active Plan Modules Tree */}
      {filteredPlans.length === 0 ? (
        <Card className="border-dashed border-slate-300">
          <CardContent className="py-10 text-center text-xs text-slate-500">
            Каталог РУП по выбранным фильтрам пуст. Загрузите файлы РУП (.xlsx).
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left: Specialty Plans list */}
          <div className="lg:col-span-4 space-y-1.5 max-h-[680px] overflow-y-auto pr-1">
            {filteredPlans.map((p) => {
              const selected = activePlan?.id === p.id;
              const roTotal = p.modules.reduce((a, m) => a + m.outcomes.length, 0);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlanId(p.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selected
                      ? 'border-[#EA580C] bg-orange-50/50 ring-1 ring-[#EA580C]/30'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant={p.cohort === '2025-2026' ? 'default' : 'secondary'}
                      className="text-[10px]"
                    >
                      {p.cohort}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {p.isDual ? 'Дуальное' : 'Недуальное'}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs font-extrabold text-[#182840]">
                    {p.label.replace(/\s*\([^)]*\)$/, '')}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                    {p.specialtyCode ? `${p.specialtyCode} · ` : ''}
                    {p.specialtyNameRu}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Модулей: <strong>{p.modules.length}</strong> • РО/ОН: <strong>{roTotal}</strong>
                    {p.groupPrefixes.length > 0 && ` • Группы: ${p.groupPrefixes.slice(0, 3).join(', ')}`}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right: Modules & RO Tree */}
          <div className="lg:col-span-8 space-y-2.5">
            {activePlan && (
              <Card className="border-slate-200">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm sm:text-base text-[#182840]">
                        {activePlan.label}
                      </CardTitle>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {activePlan.specialtyCode} {activePlan.specialtyNameRu}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      Модулей: {filteredModules.length}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {filteredModules.map((mod) => {
                    const key = `${activePlan.id}:${mod.id}`;
                    const isOpen =
                      expandedModIds[key] !== undefined
                        ? expandedModIds[key]
                        : Boolean(search.trim()) || mod.kind === 'PRO';
                    return (
                      <div
                        key={mod.id}
                        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedModIds((prev) => ({ ...prev, [key]: !isOpen }))
                          }
                          className="w-full flex items-start justify-between gap-3 p-3 text-left hover:bg-slate-50/70 transition"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4 mt-0.5 text-[#EA580C] shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 mt-0.5 text-slate-400 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant={mod.kind === 'PRO' ? 'default' : 'secondary'}
                                  className="text-[10px]"
                                >
                                  {mod.code} / {mod.altCode}
                                </Badge>
                                <span className="text-xs font-bold text-[#182840]">
                                  {mod.titleRu}
                                </span>
                              </div>
                              {mod.titleKk && mod.titleKk !== mod.titleRu && (
                                <p className="text-[11px] text-slate-400 mt-0.5">{mod.titleKk}</p>
                              )}
                            </div>
                          </div>
                          <Badge variant="outline" className="text-[10px] shrink-0">
                            {mod.outcomes.length} РО
                          </Badge>
                        </button>

                        {isOpen && mod.outcomes.length > 0 && (
                          <div className="border-t border-slate-100 bg-slate-50/50 divide-y divide-slate-100">
                            {mod.outcomes.map((o) => (
                              <div key={o.code} className="px-4 py-2.5 flex items-start gap-2.5 text-xs">
                                <span className="inline-flex shrink-0 rounded bg-[#182840] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                  {o.code}
                                </span>
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="font-medium text-slate-800">{o.titleRu}</p>
                                  {o.titleKk && o.titleKk !== o.titleRu && (
                                    <p className="text-[11px] text-slate-500">
                                      {o.codeKk}. {o.titleKk}
                                    </p>
                                  )}
                                  {o.disciplines.length > 0 && (
                                    <div className="flex flex-wrap gap-1 pt-0.5">
                                      {o.disciplines.map((d) => (
                                        <span
                                          key={d}
                                          className="rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800"
                                        >
                                          {d}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
