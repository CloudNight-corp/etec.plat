'use client';

import {
  BookOpenCheck,
  Check,
  Link2,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  ResolvedStatementOutcomes,
  RupModule,
  RupPlan,
} from '@/lib/rup-outcomes';

interface StatementRoPanelProps {
  statementId: string;
  resolved: ResolvedStatementOutcomes | null;
  canEdit: boolean;
  onUpdated: (notice: string) => Promise<void>;
}

const MATCH_SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'Привязано вручную',
  AUTO_OUTCOME: 'Автосвязь по коду РО/ОН',
  AUTO_MODULE_CODE: 'Автосвязь по индексу модуля (КМ/ООМ)',
  AUTO_DISCIPLINE: 'Автосвязь по дисциплине РУП',
  AUTO_TITLE: 'Автосвязь по названию модуля',
  AMBIGUOUS: 'Требуется выбор модуля (совпало несколько)',
  PLAN_ONLY: 'РУП найден — выберите модуль',
  NONE: 'Модуль РУП не привязан',
};

export function StatementRoPanel({
  statementId,
  resolved,
  canEdit,
  onUpdated,
}: StatementRoPanelProps) {
  const [editing, setEditing] = React.useState(false);
  const [catalogPlans, setCatalogPlans] = React.useState<RupPlan[]>([]);
  const [loadingCatalog, setLoadingCatalog] = React.useState(false);

  const [selectedPlanId, setSelectedPlanId] = React.useState('');
  const [selectedModuleId, setSelectedModuleId] = React.useState('');
  const [selectedCodes, setSelectedCodes] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [localError, setLocalError] = React.useState('');

  React.useEffect(() => {
    setSelectedPlanId(resolved?.plan?.id || '');
    setSelectedModuleId(resolved?.module?.id || '');
    setSelectedCodes((resolved?.activeOutcomes || []).map((o) => o.code));
  }, [resolved?.plan?.id, resolved?.module?.id, resolved?.activeOutcomes]);

  async function openEditor() {
    setLocalError('');
    setEditing(true);
    if (catalogPlans.length === 0) {
      setLoadingCatalog(true);
      try {
        const res = await fetch('/api/rup/outcomes', { cache: 'no-store' });
        if (res.ok) {
          const j = await res.json();
          const plans: RupPlan[] = j.plans || [];
          setCatalogPlans(plans);
          if (!selectedPlanId && plans[0]) {
            setSelectedPlanId(plans[0].id);
            if (plans[0].modules[0]) {
              setSelectedModuleId(plans[0].modules[0].id);
              setSelectedCodes(plans[0].modules[0].outcomes.slice(0, 5).map((o) => o.code));
            }
          }
        }
      } finally {
        setLoadingCatalog(false);
      }
    }
  }

  const activePlanObj: RupPlan | undefined = React.useMemo(
    () => catalogPlans.find((p) => p.id === selectedPlanId),
    [catalogPlans, selectedPlanId]
  );

  const activeModuleObj: RupModule | undefined = React.useMemo(
    () => activePlanObj?.modules.find((m) => m.id === selectedModuleId),
    [activePlanObj, selectedModuleId]
  );

  function handlePlanChange(newPlanId: string) {
    setSelectedPlanId(newPlanId);
    const pl = catalogPlans.find((p) => p.id === newPlanId);
    const firstMod = pl?.modules[0];
    setSelectedModuleId(firstMod?.id || '');
    setSelectedCodes(firstMod ? firstMod.outcomes.slice(0, 5).map((o) => o.code) : []);
  }

  function handleModuleChange(newModId: string) {
    setSelectedModuleId(newModId);
    const mod = activePlanObj?.modules.find((m) => m.id === newModId);
    setSelectedCodes(mod ? mod.outcomes.slice(0, 5).map((o) => o.code) : []);
  }

  function toggleOutcomeCode(code: string) {
    setLocalError('');
    setSelectedCodes((prev) => {
      if (prev.includes(code)) {
        return prev.filter((c) => c !== code);
      }
      if (prev.length >= 5) {
        setLocalError('В форме Зачётной ведомости (Приказ №130) предусмотрено до 5 колонок ОН/РО.');
        return prev;
      }
      return [...prev, code];
    });
  }

  async function handleSave(reset = false) {
    setLocalError('');
    if (!reset && (!selectedPlanId || !selectedModuleId)) {
      setLocalError('Выберите РУП и модуль (КМ/ООМ).');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          reset
            ? { statementId, action: 'BIND_RO_MODULE', reset: true }
            : {
                statementId,
                action: 'BIND_RO_MODULE',
                planId: selectedPlanId,
                moduleId: selectedModuleId,
                selectedOutcomeCodes: selectedCodes,
              }
        ),
      });
      const j = await res.json();
      if (!res.ok) {
        setLocalError(j.error || 'Не удалось сохранить привязку РО');
        return;
      }
      setEditing(false);
      await onUpdated(
        reset
          ? 'Привязка РО сброшена к автоматическому подбору по РУП.'
          : 'Модуль РУП и результаты обучения (РО/ОН) связаны с ведомостью.'
      );
    } finally {
      setSaving(false);
    }
  }

  if (!resolved || (resolved.availablePlans.length === 0 && !resolved.module)) {
    return null;
  }

  const activeOutcomes = resolved.activeOutcomes || [];

  return (
    <div className="border-b border-slate-200 bg-gradient-to-r from-[#F7F9FC] via-white to-[#FFF7ED]/50 px-5 py-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#182840]">
              <BookOpenCheck className="h-4 w-4 text-[#EA580C]" />
              Связь с РУП — Результаты обучения (ОН / РО)
            </span>
            {resolved.plan && (
              <Badge variant="outline" className="bg-white text-[10px] font-bold text-[#182840]">
                РУП {resolved.plan.cohort} • {resolved.plan.label.replace(/\s*\([^)]*\)$/, '')}
              </Badge>
            )}
            <Badge
              variant={resolved.module ? 'success' : 'warning'}
              className="text-[10px]"
            >
              {MATCH_SOURCE_LABELS[resolved.matchSource] || resolved.matchSource}
            </Badge>
          </div>

          {resolved.module ? (
            <p className="text-xs text-slate-700">
              <strong className="text-[#182840]">
                {resolved.module.code} / {resolved.module.altCode}:
              </strong>{' '}
              {resolved.module.titleRu}
            </p>
          ) : resolved.matchSource === 'AMBIGUOUS' && resolved.ambiguousModules?.length ? (
            <p className="text-xs text-amber-900 font-medium">
              Код РО подходит к нескольким модулям РУП (
              {resolved.ambiguousModules.map((m) => `${m.code}`).join(', ')}) — выберите нужный модуль вручную кнопкой «Выбрать модуль / РО».
            </p>
          ) : (
            <p className="text-xs text-amber-800">
              Модуль для этого предмета не определился автоматически — нажмите «Выбрать модуль / РО», чтобы связать нужные результаты обучения.
            </p>
          )}
        </div>

        {canEdit && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs border-slate-300 bg-white shrink-0"
            onClick={() => (editing ? setEditing(false) : void openEditor())}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 mr-1 text-[#EA580C]" />
            {editing ? 'Скрыть настройку' : resolved.module ? 'Изменить модуль / РО' : 'Выбрать модуль / РО'}
          </Button>
        )}
      </div>

      {/* Active RO Chips Legend mapped 1-to-1 to table columns */}
      {activeOutcomes.length > 0 && !editing && (
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {activeOutcomes.map((o, idx) => (
            <div
              key={o.code}
              className="flex items-start gap-2 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1.5 text-[11px] leading-snug"
            >
              <span className="inline-flex h-5 shrink-0 items-center rounded bg-[#182840] px-1.5 font-bold text-[10px] text-white">
                {idx + 1} · {o.code}
              </span>
              <span className="text-slate-700" title={`${o.codeKk}. ${o.titleKk}`}>
                {o.titleRu}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Interactive Binding Editor */}
      {editing && (
        <div className="rounded-xl border border-etec-200 bg-white p-4 space-y-3 shadow-sm">
          {loadingCatalog ? (
            <p className="text-xs text-slate-500">Загрузка каталога официальных РУП (24–25 / 25–26)...</p>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    1. Рабочий учебный план (по году поступления и специальности)
                  </label>
                  <select
                    value={selectedPlanId}
                    onChange={(e) => handlePlanChange(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#182840]"
                  >
                    <option value="">— Выберите РУП —</option>
                    {['2025-2026', '2024-2025', '2023-2024'].map((cohort) => {
                      const items = catalogPlans.filter((p) => p.cohort === cohort);
                      if (items.length === 0) return null;
                      return (
                        <optgroup
                          key={cohort}
                          label={
                            cohort === '2025-2026'
                              ? 'РУП 2025–2026 (поступившие в 2025 г.)'
                              : cohort === '2024-2025'
                              ? 'РУП 2024–2025 (поступившие в 2024 г.)'
                              : 'РУП 2023–2024 (поступившие в 2023 г.)'
                          }
                        >
                          {items.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label} ({p.modules.length} мод.)
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    2. Модуль (ООМ / БМ / КМ / ПМ)
                  </label>
                  <select
                    value={selectedModuleId}
                    onChange={(e) => handleModuleChange(e.target.value)}
                    disabled={!activePlanObj}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#182840]"
                  >
                    <option value="">— Выберите модуль —</option>
                    {(activePlanObj?.modules || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} / {m.altCode} — {m.titleRu.slice(0, 75)} ({m.outcomes.length} РО)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeModuleObj && activeModuleObj.outcomes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-600">
                      3. Результаты обучения для колонок таблицы (выбрано {selectedCodes.length} из 5 макс.):
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedCodes(activeModuleObj.outcomes.slice(0, 5).map((o) => o.code))
                      }
                      className="text-[11px] font-semibold text-[#EA580C] hover:underline"
                    >
                      Выбрать первые {Math.min(5, activeModuleObj.outcomes.length)}
                    </button>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {activeModuleObj.outcomes.map((o) => {
                      const idx = selectedCodes.indexOf(o.code);
                      const checked = idx !== -1;
                      return (
                        <button
                          key={o.code}
                          type="button"
                          onClick={() => toggleOutcomeCode(o.code)}
                          className={`flex items-start gap-2 rounded-lg border p-2 text-left text-[11px] transition ${
                            checked
                              ? 'border-[#EA580C] bg-orange-50/60 text-[#182840]'
                              : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span
                            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              checked
                                ? 'border-[#EA580C] bg-[#EA580C] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-bold">
                              {o.code} / {o.codeKk}
                              {checked && (
                                <span className="ml-1.5 text-[10px] font-semibold text-[#EA580C]">
                                  → колонка {idx + 1}
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-600 leading-snug">{o.titleRu}</p>
                            {o.disciplines.length > 0 && (
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                Дисциплина: {o.disciplines.join(', ')}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {localError && (
                <p className="text-xs font-semibold text-red-600">{localError}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {resolved.isManualBinding ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-xs text-slate-600"
                    disabled={saving}
                    onClick={() => void handleSave(true)}
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1" />
                    Сбросить к автоподбору
                  </Button>
                ) : (
                  <span className="text-[11px] text-slate-500 flex items-center gap-1">
                    <Link2 className="h-3.5 w-3.5" />
                    Привязка автоматически отобразится и в выгружаемом Excel (Приказ №130)
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditing(false)}
                  >
                    Отмена
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving || !selectedPlanId || !selectedModuleId}
                    onClick={() => void handleSave(false)}
                  >
                    <Save className="h-3.5 w-3.5 mr-1" />
                    {saving ? 'Сохранение...' : 'Сохранить привязку РО'}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
