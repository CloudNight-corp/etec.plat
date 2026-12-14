'use client';

import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  Search,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { AcademicDebtItem } from '@/lib/academic-debts';

interface DebtsResponse {
  items: AcademicDebtItem[];
  stats: {
    totalDebtItems: number;
    uniqueStudentsCount: number;
    failedExamsCount: number;
    failedMidtermsCount: number;
    failedCreditsCount: number;
  };
  groups: Array<{ id: string; name: string }>;
}

const TYPE_FILTERS = [
  { key: '', label: 'Все задолженности' },
  { key: 'EXAM', label: 'Не сданы экзамены' },
  { key: 'MIDTERM', label: 'РК1 / РК2 / Недопуск' },
  { key: 'CREDIT', label: 'Не сданы зачёты (ОН)' },
];

export default function AcademicDebtsPage() {
  const [data, setData] = React.useState<DebtsResponse | null>(null);
  const [groupId, setGroupId] = React.useState('');
  const [debtType, setDebtType] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);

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
    const t = setTimeout(() => void load(), 180);
    return () => clearTimeout(t);
  }, [load]);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="h-6 w-6 text-red-600" />
            Академические задолженности
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Реестр обучающихся, не сдавших экзамены, рубежные контроли (РК1 / РК2), недопущенных к сессии (РД &lt; 50) и не закрывших зачёты
          </p>
        </div>

        <Button asChild variant="outline" size="sm">
          <a href={exportUrl}>
            <Download className="h-4 w-4 text-emerald-600" />
            Экспорт в Excel (.xlsx)
          </a>
        </Button>
      </div>

      {/* KPI Summary Tiles */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Студентов с долгами</p>
              <p className="text-3xl font-extrabold text-slate-900 mt-1">
                {stats.uniqueStudentsCount}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Всего позиций: {stats.totalDebtItems}
              </p>
            </div>
            <Users className="h-7 w-7 text-slate-300" />
          </CardContent>
        </Card>

        <Card
          onClick={() => setDebtType(debtType === 'EXAM' ? '' : 'EXAM')}
          className={`border-slate-200 cursor-pointer transition hover:border-red-300 ${
            debtType === 'EXAM' ? 'ring-2 ring-red-400/50 border-red-300' : ''
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Не сданы экзамены</p>
            <p className="text-3xl font-extrabold text-red-600 mt-1">
              {stats.failedExamsCount}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Балл &lt; 50 / оценка F</p>
          </CardContent>
        </Card>

        <Card
          onClick={() => setDebtType(debtType === 'MIDTERM' ? '' : 'MIDTERM')}
          className={`border-slate-200 cursor-pointer transition hover:border-amber-300 ${
            debtType === 'MIDTERM' ? 'ring-2 ring-amber-400/50 border-amber-300' : ''
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">РК1 / РК2 / Недопуск</p>
            <p className="text-3xl font-extrabold text-amber-600 mt-1">
              {stats.failedMidtermsCount}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">РК1, РК2 или РД &lt; 50</p>
          </CardContent>
        </Card>

        <Card
          onClick={() => setDebtType(debtType === 'CREDIT' ? '' : 'CREDIT')}
          className={`border-slate-200 cursor-pointer transition hover:border-etec-300 ${
            debtType === 'CREDIT' ? 'ring-2 ring-etec-400/50 border-etec-300' : ''
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Не сданы зачёты</p>
            <p className="text-3xl font-extrabold text-etec-600 mt-1">
              {stats.failedCreditsCount}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Модули ОН 1–5 &lt; 50</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters Toolbar */}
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
          <div className="relative min-w-[220px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск ФИО, ИИН, дисциплины..."
              className="pl-9 h-9 bg-white"
            />
          </div>

          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <option value="">Все группы</option>
            {(data?.groups || []).map((g) => (
              <option key={g.id} value={g.id}>
                Группа {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Debts Table */}
      <Card className="border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">Обучающийся</th>
                <th className="p-3 text-left">Группа</th>
                <th className="p-3 text-left">Дисциплина и преподаватель</th>
                <th className="p-3 text-left">Вид задолженности</th>
                <th className="p-3 text-center">Балл</th>
                <th className="p-3 text-left">Детализация</th>
                <th className="p-3 text-right">Ведомость</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500 text-xs">
                    Загрузка реестра академических задолженностей...
                  </td>
                </tr>
              ) : (data?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500 text-sm">
                    По выбранным фильтрам академических задолженностей не найдено.
                  </td>
                </tr>
              ) : (
                data!.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-3">
                      <p className="font-bold text-slate-900">{item.studentName}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        ИИН: {item.iin} • {item.fundingType === 'STATE_GRANT' ? 'Грант' : 'Платно'}
                      </p>
                    </td>
                    <td className="p-3">
                      <Badge variant="outline" className="whitespace-nowrap">
                        {item.groupName}
                      </Badge>
                      <p className="text-[11px] text-slate-400 mt-0.5">{item.course} курс</p>
                    </td>
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">
                        <span className="text-slate-400 mr-1">[{item.subjectCode}]</span>
                        {item.subjectName}
                      </p>
                      <p className="text-xs text-slate-500">{item.teacherName}</p>
                    </td>
                    <td className="p-3">
                      <Badge
                        variant={item.severity === 'critical' ? 'destructive' : 'warning'}
                        className="whitespace-nowrap"
                      >
                        {item.debtLabel}
                      </Badge>
                    </td>
                    <td className="p-3 text-center">
                      <span className="font-mono font-extrabold text-red-600">
                        {item.score !== null ? item.score : '—'}
                      </span>
                      <span className="text-[11px] text-slate-400"> / {item.threshold}</span>
                    </td>
                    <td className="p-3 text-xs text-slate-600">{item.details}</td>
                    <td className="p-3 text-right">
                      <Link
                        href="/statements"
                        className="inline-flex items-center gap-1 text-xs font-bold text-etec-600 hover:underline whitespace-nowrap"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Ведомости
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
