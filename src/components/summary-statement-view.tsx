'use client';

import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Search, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';

import type { ScoreBreakdown } from '@/lib/grade-scale';
import type { GroupRupReadinessResult } from '@/lib/rup-readiness';

export type SummaryPeriod = 'SEM1' | 'SEM2' | 'YEAR_1' | 'YEARS_3' | 'YEARS_4' | 'ALL';

export interface SummaryStatementSubject {
  streamId: string;
  subjectCode: string;
  subjectName: string;
  hoursTotal: number;
  isExam?: boolean;
  hasAnyScore?: boolean;
  controlFormLabel: string;
  submissionStatus?: 'APPROVED' | 'SUBMITTED' | 'DRAFT' | 'NOT_CREATED';
  statementNumbers?: string[];
  teacherName?: string | null;
  moduleCode?: string | null;
  roLabel?: string | null;
  continuesNextSemester?: boolean;
}

export interface SummaryReconciliation {
  totalSubjects: number;
  submittedCount: number;
  approvedCount: number;
  draftCount: number;
  notCreatedCount: number;
  isPreliminary: boolean;
  publishedStatementsTotal: number;
  publishedStatementsInSummary: number;
  missingPublishedStatements: Array<{
    id: string;
    number: string;
    status: string;
    type: string;
    subjectName: string;
  }>;
}

export interface SummaryStatementStudent {
  index: number;
  studentId: string;
  fullName: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  fundingSource?: string;
  tuitionDebt: number;
  isDistance?: boolean;
  scoresByStream: Record<
    string,
    {
      score: number | null;
      letter: string | null;
      trad5: number | null;
      breakdown?: ScoreBreakdown;
    }
  >;
  evaluation: {
    tier: string;
    labelRu: string;
    preliminaryTier?: string;
    preliminaryLabelRu?: string;
    count5: number;
    count4: number;
    count3: number;
    passPercent: number;
    qualityPercent: number;
    avgScore: number | null;
    debtAlert: boolean;
  };
}

export interface SummaryStatementPayload {
  academicYear: string;
  period: SummaryPeriod;
  periodLabel: string;
  group: { id: string; name: string; course: number };
  semester: number;
  subjects: SummaryStatementSubject[];
  students: SummaryStatementStudent[];
  stats: {
    totalStudents: number;
    budgetCount?: number;
    paidCount?: number;
    enhancedCount: number;
    standardCount: number;
    lostCount: number;
    paidDebtCount: number;
    debtThreshold: number;
  };
  reconciliation?: SummaryReconciliation;
  rupReadiness?: GroupRupReadinessResult | null;
  excludedStatements?: Array<{
    statementId: string;
    number: string;
    type: 'CREDIT' | 'EXAM';
    subjectName: string;
    teacherName: string;
    groupName: string;
    streamSemester: number;
    status: string;
    scoredRows: number;
    reason: 'черновик' | 'не сдана' | 'другое полугодие';
  }>;
}

function shortFio(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 2) return fullName.trim();
  return `${parts[0]} ${parts[1]}`;
}

function getOpaqueRowBg(tier: string): string {
  if (tier === 'EARLY') return '#F8FAFC';
  if (tier === 'ENHANCED') return '#DCF7E6';
  if (tier === 'LOST') return '#FFF0B8';
  if (tier === 'PAID_DEBT') return '#FFDCDC';
  if (tier === 'PAID_OK') return '#ECEFF4';
  return '#FFFFFF';
}

function getStatusPillStyle(tier: string): { bg: string; text: string; border: string } {
  if (tier === 'ENHANCED') return { bg: '#DCF7E6', text: '#14532D', border: '#86EFAC' };
  if (tier === 'LOST') return { bg: '#FFF0B8', text: '#713F12', border: '#FCD34D' };
  if (tier === 'PAID_DEBT') return { bg: '#FFDCDC', text: '#991B1B', border: '#FCA5A5' };
  if (tier === 'PAID_OK') return { bg: '#ECEFF4', text: '#334155', border: '#CBD5E1' };
  return { bg: '#F8FAFC', text: '#1E293B', border: '#CBD5E1' };
}

export function SummaryStatementView({
  summary,
  downloadUrl,
  groups,
  selectedGroupId,
  onChangeGroup,
  selectedPeriod,
  onChangePeriod,
}: {
  summary: SummaryStatementPayload;
  downloadUrl: string;
  groups?: Array<{ id: string; name: string; course?: number }>;
  selectedGroupId?: string;
  onChangeGroup?: (groupId: string) => void;
  selectedPeriod?: SummaryPeriod;
  onChangePeriod?: (period: SummaryPeriod) => void;
}) {
  const [search, setSearch] = React.useState('');
  const [showEmptySubjects, setShowEmptySubjects] = React.useState(false);
  const [showPreliminaryStipend, setShowPreliminaryStipend] = React.useState(false);
  const [activeCellDetail, setActiveCellDetail] = React.useState<{
    studentName: string;
    subjectName: string;
    breakdown: ScoreBreakdown;
  } | null>(null);
  const [activeStudent, setActiveStudent] = React.useState<SummaryStatementStudent | null>(null);
  const [confirmPreliminaryDownload, setConfirmPreliminaryDownload] = React.useState(false);

  const reconciliation = summary.reconciliation;
  const rupReadiness = summary.rupReadiness || null;
  const isEarlyGroup = rupReadiness?.status === 'EARLY';
  const isPreliminary = Boolean(reconciliation?.isPreliminary || isEarlyGroup);

  React.useEffect(() => {
    if (!activeStudent && !activeCellDetail) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setActiveStudent(null);
        setActiveCellDetail(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeStudent, activeCellDetail]);

  // Determine empty vs populated subjects
  const subjectsMeta = React.useMemo(
    () =>
      summary.subjects.map((sub) => {
        const hasScore =
          sub.hasAnyScore !== undefined
            ? sub.hasAnyScore
            : summary.students.some(
                (st) =>
                  st.scoresByStream[sub.streamId]?.score !== null &&
                  st.scoresByStream[sub.streamId]?.score !== undefined
              );
        return { ...sub, hasScore };
      }),
    [summary.subjects, summary.students]
  );

  const emptySubjectsCount = subjectsMeta.filter((s) => !s.hasScore).length;
  const visibleSubjects = React.useMemo(() => {
    if (showEmptySubjects || emptySubjectsCount === subjectsMeta.length) {
      return subjectsMeta;
    }
    return subjectsMeta.filter((s) => s.hasScore);
  }, [subjectsMeta, showEmptySubjects, emptySubjectsCount]);

  // Б-44 «Файл как на экране»: Excel download reflects exact visible columns toggle
  const effectiveDownloadUrl = React.useMemo(() => {
    const sep = downloadUrl.includes('?') ? '&' : '?';
    return `${downloadUrl}${sep}showEmpty=${showEmptySubjects ? '1' : '0'}`;
  }, [downloadUrl, showEmptySubjects]);

  const excelCountHint =
    emptySubjectsCount > 0 && !showEmptySubjects
      ? `В файле будет ${visibleSubjects.length} предметов. Пустых ${emptySubjectsCount}, они не войдут.`
      : `В файле будет ${visibleSubjects.length} предметов${
          emptySubjectsCount > 0 ? ` (включая ${emptySubjectsCount} пустых)` : ''
        }.`;

  // Filter students by search & split into 2 blocks: Budget vs Paid
  const { budgetStudents, paidStudents } = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? summary.students.filter((st) => st.fullName.toLowerCase().includes(q))
      : summary.students;

    const budget = list
      .filter((s) => s.fundingType !== 'PAID')
      .sort((a, b) => compareKzRu(a.fullName, b.fullName));
    const paid = list
      .filter((s) => s.fundingType === 'PAID')
      .sort((a, b) => compareKzRu(a.fullName, b.fullName));
    return { budgetStudents: budget, paidStudents: paid };
  }, [summary.students, search]);

  const totalBudget =
    summary.stats.budgetCount ??
    summary.students.filter((s) => s.fundingType !== 'PAID').length;
  const totalPaid =
    summary.stats.paidCount ??
    summary.students.filter((s) => s.fundingType === 'PAID').length;

  const isEmptySearchResult =
    search.trim().length > 0 && budgetStudents.length === 0 && paidStudents.length === 0;

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#1B2A41] leading-tight">
              Сводная ведомость, {summary.group.name}
            </h2>
            {isPreliminary && (
              <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                Предварительная
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {summary.group.course} курс, {summary.academicYear} учебный год • {summary.periodLabel}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[11px] font-semibold text-slate-500">{excelCountHint}</span>
          {isPreliminary ? (
            <button
              type="button"
              onClick={() => setConfirmPreliminaryDownload(true)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#C9511B] hover:bg-[#B24414] px-4 text-xs font-bold text-white shadow-xs transition shrink-0"
            >
              <Download className="h-4 w-4" />
              Скачать .xlsx (предвар.)
            </button>
          ) : (
            <a
              href={effectiveDownloadUrl}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#C9511B] hover:bg-[#B24414] px-4 text-xs font-bold text-white shadow-xs transition shrink-0"
            >
              <Download className="h-4 w-4" />
              Скачать .xlsx
            </a>
          )}
        </div>
      </div>

      {/* Б-35 Reconciliation & Б-33 Preliminary Banners */}
      {reconciliation && (
        <div className="space-y-2">
          {reconciliation.missingPublishedStatements.length > 0 ? (
            <div className="rounded-xl border-2 border-red-400 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold">
                  Сверка (Б-35): не попали в сводную {reconciliation.missingPublishedStatements.length} сданных/утверждённых ведомостей!
                </p>
                <p className="text-red-800">
                  {reconciliation.missingPublishedStatements
                    .map((m) => `№ ${m.number} (${m.subjectName})`)
                    .join('; ')}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Утверждено {reconciliation.approvedCount} из {reconciliation.totalSubjects} предметов. Все сданные ведомости ({reconciliation.publishedStatementsInSummary}/{reconciliation.publishedStatementsTotal}) есть в сводной.
              </span>
              {reconciliation.draftCount > 0 || reconciliation.notCreatedCount > 0 ? (
                <span className="text-[11px] font-semibold text-amber-800">
                  В черновике: {reconciliation.draftCount} · Не создано: {reconciliation.notCreatedCount}
                </span>
              ) : null}
            </div>
          )}

          {isPreliminary && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <p className="leading-snug">
                    <strong>
                      {rupReadiness?.earlyLabel ||
                        `Сдано ${reconciliation.submittedCount}, утверждено ${reconciliation.approvedCount} из ${reconciliation.totalSubjects} предметов.`}
                    </strong>{' '}
                    Пока закрыты не все предметы по РУП, официальный статус стипендии скрыт (в список на стипендию группа не попадает).
                  </p>
                </div>
                {isEarlyGroup && (
                  <button
                    type="button"
                    onClick={() => setShowPreliminaryStipend((v) => !v)}
                    className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold transition shrink-0 ${
                      showPreliminaryStipend
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
                    }`}
                  >
                    {showPreliminaryStipend
                      ? 'Скрыть предварительный расчёт'
                      : 'Показать предварительно'}
                  </button>
                )}
              </div>
              {rupReadiness && rupReadiness.missingStatements.length > 0 && (
                <div className="pl-6 text-[11px] text-amber-900 space-y-0.5">
                  <p className="font-bold">Чего не хватает по РУП ({rupReadiness.missingStatements.length}):</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {rupReadiness.missingStatements.slice(0, 8).map((m, idx) => (
                      <li key={`${m.reqKey}-${m.missingType}-${idx}`}>
                        {m.label}
                        {m.state === 'DRAFT_ONLY' ? ' (есть черновик, не сдан)' : ''}
                        {m.teacherName ? ` — ${m.teacherName}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {rupReadiness &&
                rupReadiness.duplicateSubgroupConflicts.some((d) => !d.resolved) && (
                  <div className="pl-6 text-[11px] text-red-800 font-semibold">
                    Найдены две зачётные ведомости на одну подгруппу (физкультура) — выберите главную на странице «Стипендия».
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        {groups && onChangeGroup && (
          <div className="flex items-center gap-1.5 min-w-[200px]">
            <span className="text-xs font-medium text-slate-500">Группа</span>
            <SearchableSelect
              value={selectedGroupId || summary.group.id}
              onChange={(val) => onChangeGroup(val)}
              options={groups.map((g) => ({
                value: g.id,
                label: g.name,
                group: g.course ? `${g.course} курс` : 'Группы',
                badge: g.course ? `${g.course} к.` : undefined,
              }))}
              groupOrder={['1 курс', '2 курс', '3 курс', '4 курс', 'Группы']}
              placeholder="Выберите группу..."
              searchPlaceholder="Поиск группы (МПО, КПО, МОПУАТО)..."
              className="w-52"
              buttonClassName="h-9 text-xs font-bold"
            />
          </div>
        )}

        {onChangePeriod && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
            {(
              [
                ['SEM1', '1 семестр'],
                ['SEM2', '2 семестр'],
                ['YEAR_1', 'Учебный год'],
                ['YEARS_3', '3 года'],
                ['YEARS_4', '4 года'],
                ['ALL', 'Весь период'],
              ] as const
            ).map(([val, lbl]) => {
              const active = (selectedPeriod || summary.period) === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChangePeriod(val)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#1B2A41] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#1B2A41]'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>
        )}

        <div className="relative flex-1 min-w-[180px] max-w-[260px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Найти студента"
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-7 text-xs text-[#1B2A41] placeholder:text-slate-400 focus:outline-none focus:border-[#1B2A41]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              aria-label="Очистить поиск"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {emptySubjectsCount > 0 && emptySubjectsCount < subjectsMeta.length && (
          <button
            type="button"
            onClick={() => setShowEmptySubjects((v) => !v)}
            className="text-xs font-semibold text-[#1B2A41] underline decoration-slate-400 underline-offset-2 hover:text-[#C9511B] transition"
          >
            {showEmptySubjects
              ? `Скрыть пустые предметы (${emptySubjectsCount})`
              : `Показать пустые предметы (${emptySubjectsCount})`}
          </button>
        )}
      </div>

      {/* 4 KPI Summary Cards with exact palette */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div
          className="rounded-xl border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2"
          style={{ backgroundColor: '#DCF7E6' }}
        >
          <span className="text-xs font-medium text-slate-800 leading-snug">
            Повышенная стипендия (все «5»)
          </span>
          <span className="text-2xl font-extrabold text-[#1B2A41] tabular-nums">
            {summary.stats.enhancedCount}
          </span>
        </div>
        <div
          className="rounded-xl border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-2"
          style={{ backgroundColor: '#FFFFFF' }}
        >
          <span className="text-xs font-medium text-slate-800 leading-snug">
            Обычная стипендия (без «3»)
          </span>
          <span className="text-2xl font-extrabold text-[#1B2A41] tabular-nums">
            {summary.stats.standardCount}
          </span>
        </div>
        <div
          className="rounded-xl border border-amber-300 px-3.5 py-2.5 flex items-center justify-between gap-2"
          style={{ backgroundColor: '#FFF0B8' }}
        >
          <span className="text-xs font-medium text-slate-800 leading-snug">
            Лишение стипендии (есть «3» или долг)
          </span>
          <span className="text-2xl font-extrabold text-[#1B2A41] tabular-nums">
            {summary.stats.lostCount}
          </span>
        </div>
        <div
          className="rounded-xl border border-red-200 px-3.5 py-2.5 flex items-center justify-between gap-2"
          style={{ backgroundColor: '#FFDCDC' }}
        >
          <span className="text-xs font-medium text-slate-800 leading-snug">
            Платники с долгом больше {summary.stats.debtThreshold.toLocaleString('ru-RU')} ₸
          </span>
          <span className="text-2xl font-extrabold text-[#1B2A41] tabular-nums">
            {summary.stats.paidDebtCount}
          </span>
        </div>
      </div>

      {/* Empty Search Notice */}
      {isEmptySearchResult ? (
        <div className="rounded-xl border border-slate-200 bg-white py-10 text-center text-sm font-medium text-slate-600">
          Студент не найден. Проверьте фамилию.
        </div>
      ) : (
        <>
          {/* DESKTOP TABLE (>= 768px) */}
          <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div
              className="overflow-auto relative"
              style={{ maxHeight: 'calc(100vh - 160px)' }}
            >
              <table className="w-full text-xs border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th
                      className="sticky top-0 left-0 z-30 border-b border-r border-slate-600/40 px-2.5 py-3 text-center font-bold text-white w-[44px] min-w-[44px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      №
                    </th>
                    <th
                      className="sticky top-0 left-[44px] z-30 border-b border-r border-slate-600/40 px-3 py-3 text-left font-bold text-white min-w-[185px] max-w-[215px] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.2)]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      ФИО
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2.5 py-3 text-center font-bold text-white min-w-[74px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      <div>Ср. балл</div>
                      {isPreliminary && (
                        <div className="text-[9px] font-semibold text-amber-300">предвар.</div>
                      )}
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-3 py-3 text-left font-bold text-white min-w-[126px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      <div>Стипендия</div>
                      {isPreliminary && (
                        <div className="text-[9px] font-semibold text-amber-300">предварительно</div>
                      )}
                    </th>
                    {visibleSubjects.map((sub) => {
                      const clean = cleanSubjectDisplayName(sub.subjectName);
                      const isExam = Boolean(sub.isExam) || sub.controlFormLabel === 'Э';
                      const roMeta = [sub.moduleCode, sub.roLabel].filter(Boolean).join(' · ');
                      return (
                        <th
                          key={sub.streamId}
                          title={`${roMeta ? `${roMeta} — ` : ''}${clean} (${sub.hoursTotal}ч${isExam ? ' • Экзамен' : ` • ${sub.controlFormLabel}`})${sub.teacherName ? ` • ${sub.teacherName}` : ''}`}
                          className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2.5 py-2.5 text-center font-bold text-white min-w-[115px] max-w-[165px]"
                          style={{ backgroundColor: '#1B2A41' }}
                        >
                          {roMeta && (
                            <p className="truncate text-[9px] font-bold text-amber-300 mb-0.5">
                              {roMeta}
                            </p>
                          )}
                          <p className="line-clamp-3 leading-tight text-[11px] font-bold text-white">
                            {clean}
                          </p>
                          <div className="mt-1 flex items-center justify-center gap-1.5 text-[10px] font-normal text-slate-300">
                            <span>{sub.hoursTotal}ч</span>
                            {isExam ? (
                              <span
                                title="Экзамен"
                                className="inline-flex h-4 min-w-[18px] items-center justify-center rounded bg-yellow-300 px-1 text-[10px] font-black text-slate-900"
                              >
                                Э
                              </span>
                            ) : (
                              <span>{sub.controlFormLabel}</span>
                            )}
                            {sub.continuesNextSemester && (
                              <span
                                title="Предмет продолжается во 2 полугодии"
                                className="inline-flex rounded bg-sky-500/25 px-1 text-[9px] font-semibold text-sky-200"
                              >
                                продолжается
                              </span>
                            )}
                          </div>
                        </th>
                      );
                    })}
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2 py-3 text-center font-bold text-white min-w-[44px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      «5»
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2 py-3 text-center font-bold text-white min-w-[44px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      «4»
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2 py-3 text-center font-bold text-white min-w-[44px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      «3»
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2 py-3 text-center font-bold text-white min-w-[70px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      % Успев.
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-slate-600/40 px-2 py-3 text-center font-bold text-white min-w-[66px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      % Кач.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {budgetStudents.map((st, idx) => {
                    const bg = getOpaqueRowBg(st.evaluation.tier);
                    return (
                      <tr key={st.studentId} className="group">
                        <td
                          className="sticky left-0 z-10 border-b border-r border-slate-200 px-2.5 py-2.5 text-center text-slate-500 font-semibold w-[44px] min-w-[44px]"
                          style={{ backgroundColor: bg }}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className="sticky left-[44px] z-10 border-b border-r border-slate-300 px-3 py-2.5 font-bold text-[#1B2A41] whitespace-nowrap shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)]"
                          style={{ backgroundColor: bg }}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveStudent(st)}
                            className="text-left hover:text-[#C9511B] hover:underline transition inline-flex items-center gap-1.5"
                            title={st.fullName}
                          >
                            <span>{shortFio(st.fullName)}</span>
                            {st.isDistance && (
                              <span className="rounded bg-blue-100 px-1 py-0.5 text-[9px] font-extrabold text-blue-800">
                                ДО
                              </span>
                            )}
                          </button>
                        </td>
                        <td
                          className="border-b border-r border-slate-200 px-2.5 py-2.5 text-center font-extrabold text-[#1B2A41] tabular-nums"
                          style={{ backgroundColor: bg }}
                        >
                          {st.evaluation.avgScore !== null
                            ? st.evaluation.avgScore.toFixed(1)
                            : '—'}
                        </td>
                        <td
                          className="border-b border-r border-slate-200 px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap"
                          style={{ backgroundColor: bg }}
                        >
                          {st.evaluation.tier === 'EARLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="inline-block rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">
                                {st.evaluation.labelRu}
                              </span>
                              {showPreliminaryStipend && st.evaluation.preliminaryLabelRu && (
                                <span className="inline-block rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">
                                  Предв.: {st.evaluation.preliminaryLabelRu}
                                </span>
                              )}
                            </div>
                          ) : (
                            st.evaluation.labelRu
                          )}
                        </td>
                        {visibleSubjects.map((sub) => {
                          const sc = st.scoresByStream[sub.streamId];
                          const isLow = sc && sc.trad5 !== null && sc.trad5 <= 3;
                          const isBrokenExam =
                            sc?.breakdown?.source === 'EXAM_EMPTY' ||
                            sc?.breakdown?.source === 'EXAM_NO_CREDIT';
                          return (
                            <td
                              key={sub.streamId}
                              title={
                                sc?.breakdown?.formulaText ||
                                `${st.fullName} — ${cleanSubjectDisplayName(sub.subjectName)}`
                              }
                              onClick={() => {
                                if (sc?.breakdown) {
                                  setActiveCellDetail({
                                    studentName: st.fullName,
                                    subjectName: cleanSubjectDisplayName(sub.subjectName),
                                    breakdown: sc.breakdown,
                                  });
                                }
                              }}
                              className={`border-b border-r border-slate-200/80 px-2 py-2 text-center tabular-nums ${
                                sc?.breakdown ? 'cursor-pointer hover:ring-1 hover:ring-[#C9511B]/50' : ''
                              }`}
                              style={{ backgroundColor: bg }}
                            >
                              {isBrokenExam ? (
                                <span className="inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800 whitespace-nowrap">
                                  {sc?.breakdown?.source === 'EXAM_NO_CREDIT' ? 'Нет зачётной' : 'Пустой экзамен'}
                                </span>
                              ) : sc && sc.score !== null ? (
                                isLow ? (
                                  <span
                                    className="inline-block rounded-md px-2 py-0.5 font-extrabold"
                                    style={{ backgroundColor: '#FFC999', color: '#6B2503' }}
                                  >
                                    {Math.round(sc.score)} ({sc.trad5})
                                  </span>
                                ) : (
                                  <span className="font-semibold text-slate-800">
                                    {Math.round(sc.score)}{' '}
                                    <span className="text-slate-500">({sc.trad5})</span>
                                  </span>
                                )
                              ) : sub.submissionStatus === 'DRAFT' ? (
                                <span className="text-[10px] font-semibold text-amber-700 bg-amber-100/80 rounded px-1.5 py-0.5 whitespace-nowrap">
                                  Не сдана
                                </span>
                              ) : sub.submissionStatus === 'NOT_CREATED' ? (
                                <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
                                  Не создана
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center font-bold tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.count5}
                        </td>
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center font-bold tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.count4}
                        </td>
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center font-bold tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.count3}
                        </td>
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.passPercent}%
                        </td>
                        <td className="border-b border-slate-200/80 px-2 py-2.5 text-center tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.qualityPercent}%
                        </td>
                      </tr>
                    );
                  })}

                  {/* Divider Row for Paid Department (only shown when paid students > 0) */}
                  {paidStudents.length > 0 && (
                    <tr>
                      <td
                        className="sticky left-0 z-10 border-t-2 border-b border-r border-t-[#1B2A41] border-slate-300 px-2.5 py-2.5"
                        style={{ backgroundColor: '#D3DAE5' }}
                      />
                      <td
                        className="sticky left-[44px] z-10 border-t-2 border-b border-r border-t-[#1B2A41] border-slate-300 px-3 py-2.5 font-extrabold text-[#1B2A41] whitespace-nowrap shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)]"
                        style={{ backgroundColor: '#D3DAE5' }}
                      >
                        Платное отделение
                      </td>
                      <td
                        className="border-t-2 border-b border-r border-t-[#1B2A41] border-slate-300 px-2.5 py-2.5"
                        style={{ backgroundColor: '#D3DAE5' }}
                      />
                      <td
                        className="border-t-2 border-b border-r border-t-[#1B2A41] border-slate-300 px-3 py-2.5 font-bold text-[#1B2A41] whitespace-nowrap"
                        style={{ backgroundColor: '#D3DAE5' }}
                      >
                        Без стипендии
                      </td>
                      <td
                        colSpan={visibleSubjects.length + 5}
                        className="border-t-2 border-b border-t-[#1B2A41] border-slate-300 px-3 py-2.5"
                        style={{ backgroundColor: '#D3DAE5' }}
                      />
                    </tr>
                  )}

                  {paidStudents.map((st, idx) => {
                    const bg = getOpaqueRowBg(st.evaluation.tier);
                    return (
                      <tr key={st.studentId} className="group">
                        <td
                          className="sticky left-0 z-10 border-b border-r border-slate-200 px-2.5 py-2.5 text-center text-slate-500 font-semibold w-[44px] min-w-[44px]"
                          style={{ backgroundColor: bg }}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className="sticky left-[44px] z-10 border-b border-r border-slate-300 px-3 py-2.5 font-bold text-[#1B2A41] whitespace-nowrap shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)]"
                          style={{ backgroundColor: bg }}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveStudent(st)}
                            className="text-left hover:text-[#C9511B] hover:underline transition inline-flex items-center gap-1.5"
                            title={st.fullName}
                          >
                            <span>{shortFio(st.fullName)}</span>
                            {st.isDistance && (
                              <span className="rounded bg-blue-100 px-1 py-0.5 text-[9px] font-extrabold text-blue-800">
                                ДО
                              </span>
                            )}
                          </button>
                        </td>
                        <td
                          className="border-b border-r border-slate-200 px-2.5 py-2.5 text-center font-extrabold text-[#1B2A41] tabular-nums"
                          style={{ backgroundColor: bg }}
                        >
                          {st.evaluation.avgScore !== null
                            ? st.evaluation.avgScore.toFixed(1)
                            : '—'}
                        </td>
                        <td
                          className="border-b border-r border-slate-200 px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap"
                          style={{ backgroundColor: bg }}
                        >
                          {st.evaluation.tier === 'EARLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="inline-block rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">
                                {st.evaluation.labelRu}
                              </span>
                              {showPreliminaryStipend && st.evaluation.preliminaryLabelRu && (
                                <span className="inline-block rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">
                                  Предв.: {st.evaluation.preliminaryLabelRu}
                                </span>
                              )}
                            </div>
                          ) : (
                            st.evaluation.labelRu
                          )}
                        </td>
                        {visibleSubjects.map((sub) => {
                          const sc = st.scoresByStream[sub.streamId];
                          const isLow = sc && sc.trad5 !== null && sc.trad5 <= 3;
                          const isBrokenExam =
                            sc?.breakdown?.source === 'EXAM_EMPTY' ||
                            sc?.breakdown?.source === 'EXAM_NO_CREDIT';
                          return (
                            <td
                              key={sub.streamId}
                              title={
                                sc?.breakdown?.formulaText ||
                                `${st.fullName} — ${cleanSubjectDisplayName(sub.subjectName)}`
                              }
                              onClick={() => {
                                if (sc?.breakdown) {
                                  setActiveCellDetail({
                                    studentName: st.fullName,
                                    subjectName: cleanSubjectDisplayName(sub.subjectName),
                                    breakdown: sc.breakdown,
                                  });
                                }
                              }}
                              className={`border-b border-r border-slate-200/80 px-2 py-2 text-center tabular-nums ${
                                sc?.breakdown ? 'cursor-pointer hover:ring-1 hover:ring-[#C9511B]/50' : ''
                              }`}
                              style={{ backgroundColor: bg }}
                            >
                              {isBrokenExam ? (
                                <span className="inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800 whitespace-nowrap">
                                  {sc?.breakdown?.source === 'EXAM_NO_CREDIT' ? 'Нет зачётной' : 'Пустой экзамен'}
                                </span>
                              ) : sc && sc.score !== null ? (
                                isLow ? (
                                  <span
                                    className="inline-block rounded-md px-2 py-0.5 font-extrabold"
                                    style={{ backgroundColor: '#FFC999', color: '#6B2503' }}
                                  >
                                    {Math.round(sc.score)} ({sc.trad5})
                                  </span>
                                ) : (
                                  <span className="font-semibold text-slate-800">
                                    {Math.round(sc.score)}{' '}
                                    <span className="text-slate-500">({sc.trad5})</span>
                                  </span>
                                )
                              ) : sub.submissionStatus === 'DRAFT' ? (
                                <span className="text-[10px] font-semibold text-amber-700 bg-amber-100/80 rounded px-1.5 py-0.5 whitespace-nowrap">
                                  Не сдана
                                </span>
                              ) : sub.submissionStatus === 'NOT_CREATED' ? (
                                <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
                                  Не создана
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center font-bold tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.count5}
                        </td>
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center font-bold tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.count4}
                        </td>
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center font-bold tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.count3}
                        </td>
                        <td className="border-b border-r border-slate-200/80 px-2 py-2.5 text-center tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.passPercent}%
                        </td>
                        <td className="border-b border-slate-200/80 px-2 py-2.5 text-center tabular-nums" style={{ backgroundColor: bg }}>
                          {st.evaluation.qualityPercent}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* MOBILE CARD LIST (< 768px, zero horizontal scroll!) */}
          <div className="md:hidden rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-200 bg-white">
            {budgetStudents.map((st, idx) => {
              const bg = getOpaqueRowBg(st.evaluation.tier);
              return (
                <button
                  key={st.studentId}
                  type="button"
                  onClick={() => setActiveStudent(st)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition active:brightness-95"
                  style={{ backgroundColor: bg }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1B2A41] truncate">
                      {idx + 1}. {shortFio(st.fullName)}
                      {st.isDistance ? ' (ДО)' : ''}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Стипендия: {st.evaluation.labelRu.toLowerCase()}
                    </p>
                  </div>
                  <span className="text-base font-extrabold text-[#1B2A41] tabular-nums shrink-0">
                    {st.evaluation.avgScore !== null ? st.evaluation.avgScore.toFixed(1) : '—'}
                  </span>
                </button>
              );
            })}

            {paidStudents.length > 0 && (
              <div
                className="px-4 py-2 text-xs font-extrabold text-[#1B2A41] border-t-2 border-t-[#1B2A41]"
                style={{ backgroundColor: '#D3DAE5' }}
              >
                Платное отделение
              </div>
            )}

            {paidStudents.map((st, idx) => {
              const bg = getOpaqueRowBg(st.evaluation.tier);
              return (
                <button
                  key={st.studentId}
                  type="button"
                  onClick={() => setActiveStudent(st)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition active:brightness-95"
                  style={{ backgroundColor: bg }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1B2A41] truncate">
                      {idx + 1}. {shortFio(st.fullName)}
                      {st.isDistance ? ' (ДО)' : ''}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {st.evaluation.debtAlert
                        ? `Без стипендии, долг больше ${summary.stats.debtThreshold.toLocaleString('ru-RU')} ₸`
                        : 'Без стипендии'}
                    </p>
                  </div>
                  <span className="text-base font-extrabold text-[#1B2A41] tabular-nums shrink-0">
                    {st.evaluation.avgScore !== null ? st.evaluation.avgScore.toFixed(1) : '—'}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-500">
            Бюджет: <strong>{totalBudget}</strong>, платное отделение: <strong>{totalPaid}</strong>. Нажмите на фамилию, чтобы увидеть все оценки.
          </p>
        </>
      )}

      {/* STUDENT DETAIL SLIDE-OVER DRAWER (Desktop right drawer / Mobile full-screen) */}
      {activeStudent &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setActiveStudent(null)}
          >
            <div
              className="w-full md:max-w-md h-full bg-white shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 border-b border-slate-200 px-5 py-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => setActiveStudent(null)}
                      className="md:hidden inline-flex items-center gap-1 text-xs font-bold text-[#C9511B] mb-2"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Назад к списку
                    </button>
                    <h3 className="text-lg font-extrabold text-[#1B2A41] leading-snug">
                      {activeStudent.fullName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {summary.group.name} • {activeStudent.fundingType === 'PAID' ? 'Платное отделение' : 'Бюджет (грант)'}
                      {activeStudent.isDistance ? ' • Дистанционное обучение' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStudent(null)}
                    aria-label="Закрыть карточку"
                    className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-6 pt-1">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Средний балл</p>
                    <p className="text-2xl font-extrabold text-[#1B2A41] tabular-nums">
                      {activeStudent.evaluation.avgScore !== null
                        ? activeStudent.evaluation.avgScore.toFixed(1)
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 mb-1">Стипендия</p>
                    {(() => {
                      const ps = getStatusPillStyle(activeStudent.evaluation.tier);
                      return (
                        <span
                          className="inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold"
                          style={{ backgroundColor: ps.bg, color: ps.text, borderColor: ps.border }}
                        >
                          {activeStudent.evaluation.labelRu}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-5">
                {summary.subjects.map((sub) => {
                  const sc = activeStudent.scoresByStream[sub.streamId];
                  const isLow = sc && sc.trad5 !== null && sc.trad5 <= 3;
                  const isExam = Boolean(sub.isExam) || sub.controlFormLabel === 'Э';
                  return (
                    <div
                      key={sub.streamId}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1B2A41] leading-snug">
                          {cleanSubjectDisplayName(sub.subjectName)}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <span>{sub.hoursTotal} ч</span>
                          {isExam ? (
                            <span className="inline-flex h-4 min-w-[18px] items-center justify-center rounded bg-yellow-300 px-1 text-[10px] font-black text-slate-900">
                              Э
                            </span>
                          ) : (
                            <span>• {sub.controlFormLabel}</span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 tabular-nums text-sm">
                        {sc && sc.score !== null ? (
                          isLow ? (
                            <span
                              className="inline-block rounded-lg px-2.5 py-1 font-extrabold"
                              style={{ backgroundColor: '#FFC999', color: '#6B2503' }}
                            >
                              {Math.round(sc.score)} ({sc.trad5})
                            </span>
                          ) : (
                            <span className="font-bold text-[#1B2A41]">
                              {Math.round(sc.score)} ({sc.trad5})
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400 font-semibold">—</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
      {/* Score Formula Breakdown Modal (1.3 / Б-39) */}
      {activeCellDetail &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
            onClick={() => setActiveCellDetail(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Расшифровка итоговой оценки
                  </p>
                  <h3 className="text-base font-extrabold text-[#1B2A41] mt-0.5">
                    {activeCellDetail.studentName}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">{activeCellDetail.subjectName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCellDetail(null)}
                  aria-label="Закрыть расшифровку"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                <p className="text-sm font-bold text-[#1B2A41]">
                  {activeCellDetail.breakdown.formulaText}
                </p>
                {activeCellDetail.breakdown.statementRefs.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] text-slate-500">Ведомости:</span>
                    {activeCellDetail.breakdown.statementRefs.map((ref) => (
                      <span
                        key={ref}
                        className="inline-flex rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#1B2A41]"
                      >
                        {ref}
                      </span>
                    ))}
                  </div>
                )}
                {activeCellDetail.breakdown.hasMismatch6040 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                    <strong>Внимание:</strong> сохранённый итог ({activeCellDetail.breakdown.finalScore})
                    расходится с формулой 60/40 (ожидается{' '}
                    <strong>{activeCellDetail.breakdown.expectedFinal6040}</strong>).
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveCellDetail(null)}
                  className="h-9 rounded-xl bg-[#1B2A41] px-4 text-xs font-bold text-white hover:bg-[#243754]"
                >
                  Понятно
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Preliminary Excel Download Confirmation Modal */}
      {confirmPreliminaryDownload &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
            onClick={() => setConfirmPreliminaryDownload(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-[#1B2A41]">
                    Скачать предварительную сводную?
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    По группе <strong>{summary.group.name}</strong> сейчас сдано{' '}
                    <strong>{reconciliation?.submittedCount ?? 0}</strong>, утверждено{' '}
                    <strong>{reconciliation?.approvedCount ?? 0}</strong> из{' '}
                    <strong>{reconciliation?.totalSubjects ?? summary.subjects.length}</strong>{' '}
                    предметов. В Excel будет указана отметка «ПРЕДВАРИТЕЛЬНАЯ», а по не сданным предметам — «Не сдана».
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmPreliminaryDownload(false)}
                  className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Отмена
                </button>
                <a
                  href={effectiveDownloadUrl}
                  onClick={() => setConfirmPreliminaryDownload(false)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#C9511B] hover:bg-[#B24414] px-4 text-xs font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Скачать .xlsx
                </a>
              </div>
            </div>
          </div>,
          document.body
        )}
      {/* Б-62: «Не вошли в сводную» (черновики, не сданные, другое полугодие — без показа оценок из черновиков) */}
      {summary.excludedStatements && summary.excludedStatements.length > 0 && (
        <details className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs">
          <summary className="cursor-pointer font-bold text-amber-900 select-none">
            Не вошли в сводную ({summary.excludedStatements.length}) — нажмите, чтобы посмотреть список
          </summary>
          <div className="mt-2.5 overflow-x-auto rounded-lg border border-amber-200/80 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-amber-50 text-amber-900">
                <tr>
                  <th className="p-2 text-left">№ ведомости</th>
                  <th className="p-2 text-left">Предмет</th>
                  <th className="p-2 text-left">Преподаватель</th>
                  <th className="p-2 text-left">Причина</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.excludedStatements.map((ex) => (
                  <tr key={ex.statementId}>
                    <td className="p-2 font-mono font-semibold text-slate-800">{ex.number}</td>
                    <td className="p-2 text-slate-800">{ex.subjectName}</td>
                    <td className="p-2 text-slate-600">{ex.teacherName}</td>
                    <td className="p-2 font-semibold text-amber-800">
                      {ex.reason}
                      {ex.reason === 'черновик' && ex.scoredRows > 0
                        ? ` (заполнено ${ex.scoredRows} стр., оценки скрыты)`
                        : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
