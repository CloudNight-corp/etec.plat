'use client';

import { Download, Table2 } from 'lucide-react';
import * as React from 'react';
import { CourseGroupPicker } from '@/components/course-group-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cleanSubjectDisplayName } from '@/lib/labels';

type SummaryPeriod = 'SEM1' | 'SEM2' | 'YEAR_1' | 'YEARS_3' | 'YEARS_4' | 'ALL';

const PERIOD_OPTIONS: Array<{ value: SummaryPeriod; label: string }> = [
  { value: 'SEM1', label: '1 семестр' },
  { value: 'SEM2', label: '2 семестр' },
  { value: 'YEAR_1', label: 'За 1 учебный год' },
  { value: 'ALL', label: 'За весь период' },
];

interface SummaryMatrixData {
  academicYear: string;
  period: SummaryPeriod;
  periodLabel: string;
  group: { id: string; name: string; course: number };
  subjects: Array<{
    streamId: string;
    subjectCode: string;
    subjectName: string;
    hoursTotal: number;
    isExam?: boolean;
    controlFormLabel?: string;
  }>;
  students: Array<{
    index: number;
    studentId: string;
    fullName: string;
    fundingType: 'STATE_GRANT' | 'PAID';
    tuitionDebt: number;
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
      avgScore: number | null;
      debtAlert: boolean;
    };
  }>;
  stats: {
    totalStudents: number;
    enhancedCount: number;
    standardCount: number;
    lostCount: number;
  };
}

/**
 * TZ Section 5.1: Сводные ведомости групп (Director)
 * Color-coding per row:
 * - All 5 -> green (повышенная стипендия)
 * - 4 and 5 -> white/normal (обычная стипендия)
 * - Has 3 -> yellow (без стипендии)
 * - Has 2 or debt -> red (задолженность / неуд.)
 */
function getStudentRowStyle(st: SummaryMatrixData['students'][number]): {
  rowClass: string;
  badgeLabel: string;
  badgeClass: string;
} {
  const scores = Object.values(st.scoresByStream)
    .map((x) => x.trad5)
    .filter((n): n is number => n !== null);

  const has2 = scores.some((n) => n <= 2) || st.evaluation.tier === 'FAILED' || st.evaluation.debtAlert;
  if (has2) {
    return {
      rowClass: 'bg-red-50 hover:brightness-[0.97]',
      badgeLabel: 'Долг / «2»',
      badgeClass: 'bg-red-100 text-red-700 border-red-200',
    };
  }
  const has3 = scores.some((n) => n === 3) || st.evaluation.count3 > 0;
  if (has3) {
    return {
      rowClass: 'bg-amber-50 hover:brightness-[0.97]',
      badgeLabel: 'Без стипендии',
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    };
  }
  if (scores.length > 0 && scores.every((n) => n === 5)) {
    return {
      rowClass: 'bg-emerald-50 hover:brightness-[0.97]',
      badgeLabel: 'Повыш. стипендия',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
  }
  if (scores.length > 0) {
    return {
      rowClass: 'bg-white hover:bg-slate-50',
      badgeLabel: 'Обычная стипендия',
      badgeClass: 'bg-slate-100 text-[#182840] border-slate-200',
    };
  }
  return {
    rowClass: 'bg-white hover:bg-slate-50',
    badgeLabel: 'Оценок пока нет',
    badgeClass: 'bg-slate-50 text-slate-500 border-slate-200',
  };
}

export default function SummaryStatementsPage() {
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string; course?: number }>>([]);
  const [groupId, setGroupId] = React.useState('');
  const [period, setPeriod] = React.useState<SummaryPeriod>('YEAR_1');
  const [summary, setSummary] = React.useState<SummaryMatrixData | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    void (async () => {
      const res = await fetch('/api/statements', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        const gList = j.groups || [];
        setGroups(gList);
        if (gList[0]) setGroupId(gList[0].id);
      }
    })();
  }, []);

  const loadSummary = React.useCallback(async (gId: string, per: SummaryPeriod) => {
    if (!gId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/statements/summary?groupId=${encodeURIComponent(gId)}&period=${encodeURIComponent(per)}`,
        { cache: 'no-store' }
      );
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сформировать сводную ведомость');
        setSummary(null);
        return;
      }
      setSummary(j);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (groupId) void loadSummary(groupId, period);
  }, [groupId, period, loadSummary]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <Table2 className="h-6 w-6 text-[#EA580C]" />
            Сводные ведомости групп
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Выберите курс и группу для просмотра сводной ведомости успеваемости и расчёта стипендий
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as SummaryPeriod)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-[#182840]"
          >
            {PERIOD_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          {groupId && (
            <Button size="sm" variant="outline" asChild>
              <a
                href={`/api/statements/summary?groupId=${encodeURIComponent(groupId)}&period=${encodeURIComponent(period)}&format=xlsx`}
              >
                <Download className="h-4 w-4 text-emerald-600" />
                Выгрузить в Excel
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* Course -> Group Picker */}
      <CourseGroupPicker groups={groups} value={groupId} onChange={setGroupId} />

      {/* Color Legend above table (TZ 5.1) */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs">
        <span className="font-bold text-[#182840]">Легенда строк:</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-100" />
          Все «5» — повышенная стипендия
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-slate-300 bg-white" />
          «4» и «5» — обычная стипендия
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-amber-300 bg-amber-100" />
          Есть «3» — без стипендии
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-red-300 bg-red-100" />
          Есть «2» или долг
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-xs text-slate-500">
            Формирование сводной ведомости...
          </CardContent>
        </Card>
      ) : summary ? (
        <Card className="border-slate-200 overflow-hidden">
          <CardHeader className="border-b bg-[#F7F9FC] py-3.5 px-5 flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base text-[#182840]">
              Группа {summary.group.name} · {summary.periodLabel} ({summary.academicYear})
            </CardTitle>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="outline">Студентов: {summary.students.length}</Badge>
              <Badge variant="outline">Дисциплин: {summary.subjects.length}</Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0 max-h-[70vh] overflow-auto relative">
            <table className="w-full text-xs border-separate border-spacing-0 min-w-[760px]">
              <thead>
                <tr className="text-[11px] text-slate-600">
                  <th className="p-2.5 text-left sticky top-0 left-0 bg-slate-100 z-30 min-w-[210px] border-b border-r border-slate-300 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.1)]">
                    ФИО обучающегося
                  </th>
                  {summary.subjects.map((sub) => {
                    const isExamSubj = Boolean(sub.isExam) || sub.controlFormLabel === 'Э';
                    return (
                    <th
                      key={sub.streamId}
                      className="p-2 text-center sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 min-w-[110px] max-w-[160px] font-semibold"
                      title={`${cleanSubjectDisplayName(sub.subjectName)} (${sub.hoursTotal}ч${isExamSubj ? ' • Экзамен' : ''})`}
                    >
                      <span className="line-clamp-2 leading-tight">
                        {cleanSubjectDisplayName(sub.subjectName)}
                      </span>
                      <div className="mt-1 flex items-center justify-center gap-1.5 text-[10px] text-slate-500 font-normal">
                        <span>{sub.hoursTotal}ч</span>
                        {isExamSubj && (
                          <span
                            title="Экзамен"
                            className="inline-flex h-4 min-w-[18px] items-center justify-center rounded bg-yellow-300 px-1 text-[10px] font-black text-slate-900 border border-yellow-400"
                          >
                            Э
                          </span>
                        )}
                      </div>
                    </th>
                    );
                  })}
                  <th className="p-2.5 text-center sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 whitespace-nowrap">Средний</th>
                  <th className="p-2.5 text-left sticky top-0 z-20 bg-slate-50 border-b border-slate-200 whitespace-nowrap">Статус стипендии</th>
                </tr>
              </thead>
              <tbody>
                {summary.students.length === 0 ? (
                  <tr>
                    <td
                      colSpan={summary.subjects.length + 3}
                      className="p-8 text-center text-slate-400"
                    >
                      В выбранной группе нет обучающихся.
                    </td>
                  </tr>
                ) : (
                  summary.students.map((st) => {
                    const style = getStudentRowStyle(st);
                    const stickyBg = style.rowClass.split(' ')[0] || 'bg-white';
                    return (
                      <tr key={st.studentId} className={style.rowClass}>
                        <td className={`p-2.5 font-semibold text-[#182840] border-b border-r border-slate-300 sticky left-0 ${stickyBg} z-10 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)]`}>
                          {st.index}. {st.fullName}
                        </td>
                        {summary.subjects.map((sub) => {
                          const cell = st.scoresByStream[sub.streamId];
                          return (
                            <td
                              key={sub.streamId}
                              title={`${st.fullName} — ${cleanSubjectDisplayName(sub.subjectName)}`}
                              className="p-2 text-center border-b border-r border-slate-200/70 tabular-nums font-semibold"
                            >
                              {cell?.score !== null && cell?.score !== undefined ? (
                                <span>
                                  {Math.round(cell.score)}
                                  {cell.trad5 ? (
                                    <span className="ml-1 text-[10px] text-slate-500">
                                      ({cell.trad5})
                                    </span>
                                  ) : null}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="p-2.5 text-center font-bold border-b border-r border-slate-200/70 tabular-nums">
                          {st.evaluation.avgScore !== null
                            ? st.evaluation.avgScore.toFixed(1)
                            : '—'}
                        </td>
                        <td className="p-2.5 border-b border-slate-200/70 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold ${style.badgeClass}`}
                          >
                            {style.badgeLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
