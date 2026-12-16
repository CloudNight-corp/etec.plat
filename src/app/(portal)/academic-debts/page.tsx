'use client';

import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  Search,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { CourseGroupPicker } from '@/components/course-group-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { GroupedStudentDebt } from '@/lib/metrics';

interface DebtsResponse {
  role: string;
  canCreateIndividual: boolean;
  curatedGroups: Array<{ id: string; name: string }>;
  groupedStudents: GroupedStudentDebt[];
  stats: {
    totalDebtItems: number;
    uniqueStudentsCount: number;
    failedExamsCount: number;
    failedMidtermsCount: number;
    failedCreditsCount: number;
  };
  groups: Array<{ id: string; name: string; course?: number }>;
}

const TYPE_FILTERS = [
  { key: '', label: 'Все задолженности' },
  { key: 'EXAM', label: 'Не сданы экзамены' },
  { key: 'MIDTERM', label: 'РК1 / РК2 / Недопуск' },
  { key: 'CREDIT', label: 'Не сданы зачёты' },
];

export default function AcademicDebtsPage() {
  const [data, setData] = React.useState<DebtsResponse | null>(null);
  const [groupId, setGroupId] = React.useState('');
  const [debtType, setDebtType] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const [loading, setLoading] = React.useState(true);
  const [notice, setNotice] = React.useState('');
  const [creatingFor, setCreatingFor] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (groupId) params.set('groupId', groupId);
      if (debtType) params.set('debtType', debtType);
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/academic-debts?${params.toString()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [groupId, debtType, search]);

  React.useEffect(() => {
    const t = setTimeout(() => void load(), 160);
    return () => clearTimeout(t);
  }, [load]);

  async function createIndividualStatement(streamId: string, studentName: string, subjectName: string) {
    if (
      !window.confirm(
        `Создать индивидуальную ведомость пересдачи для ${studentName} по дисциплине «${subjectName}»?`
      )
    ) {
      return;
    }
    setCreatingFor(`${streamId}-${studentName}`);
    setNotice('');
    try {
      const res = await fetch('/api/statements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ streamId, type: 'EXAM' }),
      });
      const j = await res.json();
      if (res.ok) {
        setNotice(
          `Индивидуальная ведомость для ${studentName} (${subjectName}) сформирована и доступна в разделе «Ведомости».`
        );
      } else {
        setNotice(j.error || 'Не удалось создать индивидуальную ведомость');
      }
    } finally {
      setCreatingFor(null);
    }
  }

  const exportUrl = React.useMemo(() => {
    const params = new URLSearchParams({ format: 'xlsx' });
    if (groupId) params.set('groupId', groupId);
    if (debtType) params.set('debtType', debtType);
    if (search.trim()) params.set('search', search.trim());
    return `/api/academic-debts?${params.toString()}`;
  }, [groupId, debtType, search]);

  const stats = data?.stats ?? {
    totalDebtItems: 0,
    uniqueStudentsCount: 0,
    failedExamsCount: 0,
    failedMidtermsCount: 0,
    failedCreditsCount: 0,
  };

  const curatedIds = new Set((data?.curatedGroups || []).map((g) => g.id));
  const groupedStudents = data?.groupedStudents || [];
  const curatedStudents = groupedStudents.filter((s) => curatedIds.has(s.groupId));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <AlertTriangle className="h-6 w-6 text-red-600" />
            Академические задолженности
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Одна строка на обучающегося — виды долгов метками (РК1, РК2, Сессия, Недопуск). Кликните по строке для полной детализации.
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <a href={exportUrl}>
            <Download className="h-4 w-4 text-emerald-600" />
            Экспорт в Excel
          </a>
        </Button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <Link href="/statements" className="text-[#EA580C] underline shrink-0">
            Открыть ведомости →
          </Link>
        </div>
      )}

      {/* Teacher Curator Block (TZ 5.5) */}
      {data?.role === 'TEACHER' && data.curatedGroups.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#182840] inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[#EA580C]" />
              Мои кураторские группы (должников: {curatedStudents.length})
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setGroupId('')}
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                  groupId === ''
                    ? 'border-[#182840] bg-[#182840] text-white'
                    : 'border-slate-200 bg-white text-[#182840]'
                }`}
              >
                Все мои группы
              </button>
              {data.curatedGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGroupId(g.id)}
                  className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                    groupId === g.id
                      ? 'border-[#EA580C] bg-[#FDF2EA] text-[#C25314]'
                      : 'border-slate-200 bg-white text-[#182840]'
                  }`}
                >
                  {g.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* KPI Tiles */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Студентов с долгами</p>
            <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
              {stats.uniqueStudentsCount}
            </p>
            <p className="text-[11px] text-slate-400">Позиций: {stats.totalDebtItems}</p>
          </CardContent>
        </Card>
        <Card
          onClick={() => setDebtType(debtType === 'EXAM' ? '' : 'EXAM')}
          className={`border-slate-200 cursor-pointer transition ${
            debtType === 'EXAM' ? 'ring-1 ring-red-500 border-red-300' : ''
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Сессия / Экзамены</p>
            <p className="text-2xl font-extrabold text-red-600 mt-1 tabular-nums">
              {stats.failedExamsCount}
            </p>
          </CardContent>
        </Card>
        <Card
          onClick={() => setDebtType(debtType === 'MIDTERM' ? '' : 'MIDTERM')}
          className={`border-slate-200 cursor-pointer transition ${
            debtType === 'MIDTERM' ? 'ring-1 ring-amber-500 border-amber-300' : ''
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">РК1 / РК2 / Недопуск</p>
            <p className="text-2xl font-extrabold text-amber-600 mt-1 tabular-nums">
              {stats.failedMidtermsCount}
            </p>
          </CardContent>
        </Card>
        <Card
          onClick={() => setDebtType(debtType === 'CREDIT' ? '' : 'CREDIT')}
          className={`border-slate-200 cursor-pointer transition ${
            debtType === 'CREDIT' ? 'ring-1 ring-[#EA580C] border-[#EA580C]' : ''
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Зачёты</p>
            <p className="text-2xl font-extrabold text-[#EA580C] mt-1 tabular-nums">
              {stats.failedCreditsCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {TYPE_FILTERS.map((f) => (
            <Button
              key={f.key || 'ALL'}
              size="sm"
              variant={debtType === f.key ? 'default' : 'outline'}
              onClick={() => setDebtType(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && data.groups.length > 0 && (
            <CourseGroupPicker
              groups={data.groups}
              value={groupId}
              onChange={setGroupId}
              allowAll
              allLabel="Все группы"
              mode="select"
              className="h-9 text-xs"
            />
          )}
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск ФИО, ИИН, предмет..."
              className="h-9 pl-8 bg-white text-xs"
            />
          </div>
        </div>
      </div>

      {/* Grouped 1-row-per-student table (TZ 5.1 & 5.4 + responsive wrap for mobile!) */}
      <Card className="border-slate-200 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <p className="p-8 text-center text-xs text-slate-500">Загрузка реестра...</p>
          ) : groupedStudents.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Академических задолженностей по заданным фильтрам не найдено.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {groupedStudents.map((st) => {
                const isOpen = Boolean(expanded[st.studentId]);
                return (
                  <div key={st.studentId}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [st.studentId]: !prev[st.studentId] }))
                      }
                      className="w-full text-left flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 hover:bg-slate-50/80 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 text-[#EA580C] shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#182840] truncate">
                            {st.studentName}{' '}
                            <span className="font-normal text-xs text-slate-500">
                              ({st.groupName})
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Задолженностей по предметам: {st.items.length}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1 shrink-0">
                        {st.tags.map((tag) => (
                          <Badge
                            key={tag}
                            variant={
                              tag === 'Сессия' || tag === 'Недопуск' ? 'destructive' : 'warning'
                            }
                            className="text-[10px]"
                          >
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="bg-[#F7F9FC] border-t border-slate-100 px-4 sm:px-6 py-3 space-y-2">
                        {st.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-[#182840]">{item.subjectName}</p>
                              <p className="text-slate-500 mt-0.5">
                                {item.debtLabel} · {item.details} · Преподаватель: {item.teacherName}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {item.score !== null && (
                                <Badge variant="destructive">
                                  {item.score} / {item.threshold}
                                </Badge>
                              )}
                              {data?.canCreateIndividual && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={creatingFor === `${item.streamId}-${st.studentName}`}
                                  onClick={() =>
                                    void createIndividualStatement(
                                      item.streamId,
                                      st.studentName,
                                      item.subjectName
                                    )
                                  }
                                  className="h-7 text-[11px]"
                                >
                                  <FilePlus2 className="h-3.5 w-3.5 text-[#EA580C]" />
                                  Создать индивидуальную ведомость
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
