'use client';

import { ArrowLeft, Download, Search, X } from 'lucide-react';
import * as React from 'react';
import { compareKzRu } from '@/lib/kz-sort';
import { createPortal } from 'react-dom';
import { cleanSubjectDisplayName } from '@/lib/labels';

export type SummaryPeriod = 'SEM1' | 'SEM2' | 'YEAR_1' | 'YEARS_3' | 'YEARS_4' | 'ALL';

export interface SummaryStatementSubject {
  streamId: string;
  subjectCode: string;
  subjectName: string;
  hoursTotal: number;
  isExam?: boolean;
  hasAnyScore?: boolean;
  controlFormLabel: string;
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
    { score: number | null; letter: string | null; trad5: number | null }
  >;
  evaluation: {
    tier: string;
    labelRu: string;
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
}

function shortFio(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 2) return fullName.trim();
  return `${parts[0]} ${parts[1]}`;
}

function getOpaqueRowBg(tier: string): string {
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
  const [activeStudent, setActiveStudent] = React.useState<SummaryStatementStudent | null>(null);

  React.useEffect(() => {
    if (!activeStudent) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setActiveStudent(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeStudent]);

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
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#1B2A41] leading-tight">
            Сводная ведомость, {summary.group.name}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {summary.group.course} курс, {summary.academicYear} учебный год • {summary.periodLabel}
          </p>
        </div>
        <a
          href={downloadUrl}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#C9511B] hover:bg-[#B24414] px-4 text-xs font-bold text-white shadow-xs transition shrink-0"
        >
          <Download className="h-4 w-4" />
          Скачать .xlsx
        </a>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        {groups && onChangeGroup && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500">Группа</span>
            <select
              value={selectedGroupId || summary.group.id}
              onChange={(e) => onChangeGroup(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-[#1B2A41]"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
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
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2.5 py-3 text-center font-bold text-white min-w-[68px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      Ср. балл
                    </th>
                    <th
                      className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-3 py-3 text-left font-bold text-white min-w-[120px]"
                      style={{ backgroundColor: '#1B2A41' }}
                    >
                      Стипендия
                    </th>
                    {visibleSubjects.map((sub) => {
                      const clean = cleanSubjectDisplayName(sub.subjectName);
                      const isExam = Boolean(sub.isExam) || sub.controlFormLabel === 'Э';
                      return (
                        <th
                          key={sub.streamId}
                          title={`${clean} (${sub.hoursTotal}ч${isExam ? ' • Экзамен' : ` • ${sub.controlFormLabel}`})`}
                          className="sticky top-0 z-20 border-b border-r border-slate-600/40 px-2.5 py-2.5 text-center font-bold text-white min-w-[115px] max-w-[165px]"
                          style={{ backgroundColor: '#1B2A41' }}
                        >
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
                          {st.evaluation.labelRu}
                        </td>
                        {visibleSubjects.map((sub) => {
                          const sc = st.scoresByStream[sub.streamId];
                          const isLow = sc && sc.trad5 !== null && sc.trad5 <= 3;
                          return (
                            <td
                              key={sub.streamId}
                              title={`${st.fullName} — ${cleanSubjectDisplayName(sub.subjectName)}`}
                              className="border-b border-r border-slate-200/80 px-2 py-2 text-center tabular-nums"
                              style={{ backgroundColor: bg }}
                            >
                              {sc && sc.score !== null ? (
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
                          {st.evaluation.labelRu}
                        </td>
                        {visibleSubjects.map((sub) => {
                          const sc = st.scoresByStream[sub.streamId];
                          const isLow = sc && sc.trad5 !== null && sc.trad5 <= 3;
                          return (
                            <td
                              key={sub.streamId}
                              title={`${st.fullName} — ${cleanSubjectDisplayName(sub.subjectName)}`}
                              className="border-b border-r border-slate-200/80 px-2 py-2 text-center tabular-nums"
                              style={{ backgroundColor: bg }}
                            >
                              {sc && sc.score !== null ? (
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
    </div>
  );
}
