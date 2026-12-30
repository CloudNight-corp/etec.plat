'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PeriodSelector, type PeriodMonthTile } from '@/components/period-selector';

interface MonthlyPreviewBlock {
  monthKey: string;
  monthLabelTitle: string;
  docDate: string;
  status: 'APPROVED' | 'DRAFT';
  sourceLabel: string | null;
  studentsCount: number;
  totalAmount: number;
  byKind: {
    standard: number;
    enhanced: number;
    orphan: number;
    disability: number;
  };
  unresolvedGroups: Array<{ groupName: string; reason: string }>;
  recipients: Array<{
    studentId: string;
    fullName: string;
    iin: string;
    groupName: string;
    course: number;
    kind: string;
    markupPct: number;
    note?: string;
    amount: number;
  }>;
}

interface ExportLogItem {
  id: string;
  actorName: string;
  actorRole: string;
  createdAt: string;
  details: {
    format?: string;
    months?: string[];
    grandTotalKzt?: number;
  } | null;
}

interface MonthlyApiData {
  academicYear: string;
  viewerRole: string;
  canEdit: boolean;
  canEditApprovedMonth?: boolean;
  tiles: PeriodMonthTile[];
  selectedKeys: string[];
  selectedTotalKzt: number;
  summaryCounters?: {
    totalGrantInSummary: number;
    inStipendList: number;
    excludedCount: number;
  };
  excludedStudents?: Array<{
    studentId: string;
    fullName: string;
    groupName: string;
    status: string;
    summaryKind: string;
    reason: string;
  }>;
  reconciliation?: {
    totalInSummary: number;
    totalInStipend: number;
    matchedCount: number;
    discrepancyCount: number;
    canApprove: boolean;
    discrepancies: Array<{
      matchKey: string;
      studentId: string;
      fullName: string;
      groupName: string;
      summaryLabel: string;
      stipendLabel: string;
      reason: string;
    }>;
  } | null;
  iinReport: {
    ok: boolean;
    checkedCount: number;
    issues: Array<{ fullName: string; groupName?: string; iin: string; message: string }>;
  };
  groupsList: Array<{ groupName: string; course: number; tariff: '4S' | '3W' }>;
  previewBlocks: MonthlyPreviewBlock[];
  exportHistory: ExportLogItem[];
}

function pluralMonths(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} месяц`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} месяца`;
  return `${n} месяцев`;
}

export function StipendMonthlyPanel() {
  const [selectedKeys, setSelectedKeys] = React.useState<string[]>([]);
  const [initialized, setInitialized] = React.useState(false);
  const [courseFilter, setCourseFilter] = React.useState<string>('ALL');
  const [groupFilter, setGroupFilter] = React.useState<string>('ALL');
  const [kindFilter, setKindFilter] = React.useState<string>('ALL');
  const [tariffFilter, setTariffFilter] = React.useState<string>('ALL');
  const [showPreview, setShowPreview] = React.useState(false);
  const [showHistory, setShowHistory] = React.useState(false);
  const [showExcluded, setShowExcluded] = React.useState(false);
  const [showReconcile, setShowReconcile] = React.useState(false);

  const [data, setData] = React.useState<MonthlyApiData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const buildQuery = React.useCallback(
    (keys: string[], exportFmt?: 'excel' | 'pdf') => {
      const qs = new URLSearchParams();
      qs.set('academicYear', '2026-2027');
      if (keys.length > 0) qs.set('months', keys.join(','));
      if (courseFilter !== 'ALL') qs.set('course', courseFilter);
      if (groupFilter !== 'ALL') qs.set('group', groupFilter);
      if (kindFilter !== 'ALL') qs.set('kind', kindFilter);
      if (tariffFilter !== 'ALL') qs.set('tariff', tariffFilter);
      if (exportFmt) qs.set('export', exportFmt);
      return `/api/stipend/monthly?${qs.toString()}`;
    },
    [courseFilter, groupFilter, kindFilter, tariffFilter]
  );

  const load = React.useCallback(
    async (keysOverride?: string[]) => {
      setLoading(true);
      setError(null);
      try {
        const keys = keysOverride !== undefined ? keysOverride : initialized ? selectedKeys : [];
        const res = await fetch(buildQuery(keys), { cache: 'no-store' });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || 'Не удалось загрузить помесячные данные.');
        } else {
          const payload = json as MonthlyApiData;
          setData(payload);
          if (!initialized) {
            setSelectedKeys(payload.selectedKeys);
            setInitialized(true);
          }
        }
      } catch {
        setError('Ошибка сети при загрузке помесячной стипендии.');
      } finally {
        setLoading(false);
      }
    },
    [buildQuery, initialized, selectedKeys]
  );

  React.useEffect(() => {
    void load();
  }, [load]);

  function handleSelectionChange(next: string[]) {
    setSelectedKeys(next);
    void load(next);
  }

  function triggerDownload(fmt: 'excel' | 'pdf') {
    if (selectedKeys.length === 0) return;
    window.open(buildQuery(selectedKeys, fmt), '_blank');
    // Refresh export history shortly after download starts
    setTimeout(() => void load(selectedKeys), 1200);
  }

  return (
    <Card className="border-slate-200 shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold text-slate-900">
              Стипендия: список по сводной (1 полугодие) и выплаты сентябрь – декабрь 2026
            </CardTitle>
            <p className="mt-0.5 text-xs text-slate-500">
              Выплаты сентябрь – декабрь 2026 (по летней сессии 2026) ·{' '}
              <span className="font-medium text-slate-700">
                Январь – июнь 2027: строго по сводной ведомости 1 полугодия
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={loading}
              onClick={() => {
                window.location.href = buildQuery(['2027-01'], 'excel');
              }}
              className="gap-1.5 bg-[#182840] text-white hover:bg-[#0f1c2e]"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Скачать список по сводной (1 полугодие)
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={selectedKeys.length === 0 || loading}
              onClick={() => triggerDownload('excel')}
              className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Скачать Excel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={selectedKeys.length === 0 || loading}
              onClick={() => triggerDownload('pdf')}
              className="gap-1.5"
            >
              <FileText className="h-4 w-4" />
              Скачать PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={selectedKeys.length === 0}
              onClick={() => setShowPreview((v) => !v)}
              className="gap-1.5"
            >
              <Eye className="h-4 w-4" />
              {showPreview ? 'Скрыть просмотр' : 'Посмотреть'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Б-62 & Б-63: Никто не пропадает молча + Сверка со сводной */}
        {data?.summaryCounters && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-800">
                  В сводной <strong>{data.summaryCounters.totalGrantInSummary}</strong> грантников, в списке{' '}
                  <strong className="text-emerald-700">{data.summaryCounters.inStipendList}</strong>, не вошли{' '}
                  <strong className="text-amber-700">{data.summaryCounters.excludedCount}</strong>
                </span>
                {data.reconciliation && (
                  <Badge variant={data.reconciliation.discrepancyCount === 0 ? 'success' : 'warning'}>
                    Сверка со сводной: совпало {data.reconciliation.matchedCount} из {data.reconciliation.totalInSummary}
                    {data.reconciliation.discrepancyCount > 0
                      ? ` · расхождений ${data.reconciliation.discrepancyCount}`
                      : ''}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                {(data.excludedStudents?.length || 0) > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => setShowExcluded((v) => !v)}
                  >
                    {showExcluded ? 'Скрыть «Не вошли»' : `Не вошли в список (${data.excludedStudents?.length})`}
                  </Button>
                )}
                {data.reconciliation && data.reconciliation.discrepancyCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs border-amber-300 text-amber-900"
                    onClick={() => setShowReconcile((v) => !v)}
                  >
                    {showReconcile ? 'Скрыть расхождения' : `Расхождения (${data.reconciliation.discrepancyCount})`}
                  </Button>
                )}
              </div>
            </div>

            {showExcluded && data.excludedStudents && data.excludedStudents.length > 0 && (
              <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-600 sticky top-0">
                    <tr>
                      <th className="p-2 text-left">ФИО</th>
                      <th className="p-2 text-left">Группа</th>
                      <th className="p-2 text-left">Причина</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.excludedStudents.map((ex) => (
                      <tr key={ex.studentId}>
                        <td className="p-2 font-medium text-slate-800">{ex.fullName}</td>
                        <td className="p-2 text-slate-600">{ex.groupName}</td>
                        <td className="p-2 text-amber-800">{ex.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {showReconcile && data.reconciliation && data.reconciliation.discrepancies.length > 0 && (
              <div className="max-h-56 overflow-y-auto rounded-md border border-amber-200 bg-white">
                <table className="w-full text-xs">
                  <thead className="bg-amber-50 text-amber-900 sticky top-0">
                    <tr>
                      <th className="p-2 text-left">ФИО</th>
                      <th className="p-2 text-left">Группа</th>
                      <th className="p-2 text-left">Сводная</th>
                      <th className="p-2 text-left">Список</th>
                      <th className="p-2 text-left">Причина</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.reconciliation.discrepancies.map((d) => (
                      <tr key={d.matchKey}>
                        <td className="p-2 font-medium text-slate-800">{d.fullName}</td>
                        <td className="p-2 text-slate-600">{d.groupName}</td>
                        <td className="p-2">{d.summaryLabel}</td>
                        <td className="p-2">{d.stipendLabel}</td>
                        <td className="p-2 text-red-700">{d.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Block Б-55: PeriodSelector */}
        <PeriodSelector
          tiles={data?.tiles || []}
          selectedKeys={selectedKeys}
          onChange={handleSelectionChange}
          currentMonthKey="2026-12"
          summaryLine={
            selectedKeys.length > 0 && data ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Выбрано <strong>{pluralMonths(selectedKeys.length)}</strong>, сумма{' '}
                  <strong className="text-blue-900">
                    {data.selectedTotalKzt.toLocaleString('ru-RU')} ₸
                  </strong>
                  {data.previewBlocks.some((b) => b.status === 'DRAFT') && (
                    <Badge className="ml-2 bg-amber-100 text-amber-800 hover:bg-amber-100">
                      ЧЕРНОВИК / Предварительно
                    </Badge>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-xs">
                  {data.iinReport.ok ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      ИИН проверены ({data.iinReport.checkedCount})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-700">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Ошибки ИИН: {data.iinReport.issues.length}
                    </span>
                  )}
                </span>
              </div>
            ) : (
              <span className="text-slate-500">Выберите один или несколько месяцев для выгрузки.</span>
            )
          }
        />

        {/* Filters: Курс, Группа, Вид стипендии, Тариф */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Курс</label>
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
            >
              <option value="ALL">Все курсы</option>
              <option value="2">2 курс</option>
              <option value="3">3 курс</option>
              <option value="4">4 курс</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Группа</label>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
            >
              <option value="ALL">Все группы</option>
              {(data?.groupsList || []).map((g) => (
                <option key={g.groupName} value={g.groupName}>
                  {g.groupName} ({g.tariff})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Вид стипендии</label>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
            >
              <option value="ALL">Все виды</option>
              <option value="Обычная">Обычная</option>
              <option value="Повышенная">Повышенная (+15%)</option>
              <option value="Сирота">Сирота (+30%)</option>
              <option value="Инвалид">Инвалид (+75%)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Тариф</label>
            <select
              value={tariffFilter}
              onChange={(e) => setTariffFilter(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs"
            >
              <option value="ALL">Все тарифы (4S и 3W)</option>
              <option value="4S">4S — спец. среднего звена</option>
              <option value="3W">3W — рабочие квалификации</option>
            </select>
          </div>
        </div>

        {/* Inline Preview */}
        {showPreview && data && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {data.previewBlocks.map((b) => (
                <div key={b.monthKey} className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{b.monthLabelTitle}</span>
                    <Badge
                      variant="outline"
                      className={
                        b.status === 'APPROVED'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }
                    >
                      {b.status === 'APPROVED' ? 'Утверждён' : 'ЧЕРНОВИК'}
                    </Badge>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Дата: {b.docDate} {b.sourceLabel ? `· ${b.sourceLabel}` : ''}
                  </div>
                  <div className="mt-2 text-sm font-bold text-slate-900">
                    {b.totalAmount.toLocaleString('ru-RU')} ₸
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    Студентов: <strong>{b.studentsCount}</strong> (об: {b.byKind.standard}, пов:{' '}
                    {b.byKind.enhanced}, сир: {b.byKind.orphan}, инв: {b.byKind.disability})
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Export audit log toggle */}
        <div className="flex items-center justify-between border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <History className="h-3.5 w-3.5" />
            История выгрузок ({data?.exportHistory.length || 0})
          </button>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Каждая выгрузка фиксируется в журнале аудита
          </span>
        </div>

        {showHistory && data && (
          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white text-xs">
            {data.exportHistory.length === 0 ? (
              <div className="p-3 text-slate-500">Выгрузок пока нет.</div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-[11px] text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5">Дата</th>
                    <th className="px-2.5 py-1.5">Кто выгрузил</th>
                    <th className="px-2.5 py-1.5">Формат</th>
                    <th className="px-2.5 py-1.5">Месяцы</th>
                    <th className="px-2.5 py-1.5 text-right">Сумма</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.exportHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="px-2.5 py-1.5 text-slate-500">
                        {new Date(h.createdAt).toLocaleString('ru-RU')}
                      </td>
                      <td className="px-2.5 py-1.5 font-medium text-slate-800">{h.actorName}</td>
                      <td className="px-2.5 py-1.5 uppercase">{h.details?.format || '—'}</td>
                      <td className="px-2.5 py-1.5">
                        {(h.details?.months || []).join(', ') || '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-medium">
                        {typeof h.details?.grandTotalKzt === 'number'
                          ? `${h.details.grandTotalKzt.toLocaleString('ru-RU')} ₸`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
