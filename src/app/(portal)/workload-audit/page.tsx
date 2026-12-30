'use client';

import { buildPortalFileName } from '@/lib/file-name';

import { ChevronDown, ChevronRight, Clock, Download, FileSpreadsheet, Loader2, Search } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AuditTeacherRow {
  teacherId: string;
  fullName: string;
  hoursByDay: Record<number, number>;
  weeklyPairs: number;
  weeklyHours: number;
  monthlyHours: number;
  lessons: Array<{
    id: string;
    dayOfWeek: number;
    dayLabel: string;
    startTime: string;
    endTime: string;
    subjectName: string;
    groupName: string;
    room: string;
    hours: number;
  }>;
}

interface AuditResponse {
  hoursPerPair: number;
  isTeacherView?: boolean;
  summary: {
    activeTeachersCount: number;
    totalWeeklyHours: number;
    totalMonthlyHours: number;
    totalPairsPerWeek: number;
  };
  teachers: AuditTeacherRow[];
}

export default function WorkloadAuditPage() {
  const [data, setData] = React.useState<AuditResponse | null>(null);
  const [search, setSearch] = React.useState('');
  const [onlyWithHours, setOnlyWithHours] = React.useState(true);
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);

  async function downloadTeacherRegister(teacherId: string, fullName: string) {
    setDownloadingId(teacherId);
    try {
      const res = await fetch(
        `/api/workload-audit/export?teacherId=${encodeURIComponent(teacherId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildPortalFileName({
        kind: 'WORKLOAD_TEACHER',
        ext: 'xlsx',
        personName: fullName,
        period: '2026-2027',
      });
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingId(null);
    }
  }

  React.useEffect(() => {
    void (async () => {
      const res = await fetch('/api/workload-audit', { cache: 'no-store' });
      if (res.ok) {
        const payload: AuditResponse = await res.json();
        setData(payload);
        if (payload.isTeacherView && payload.teachers[0]) {
          setOnlyWithHours(false);
          setExpanded({ [payload.teachers[0].teacherId]: true });
        }
      }
    })();
  }, []);

  const rows = React.useMemo(() => {
    const list = data?.teachers || [];
    const q = search.trim().toLowerCase();
    return list.filter((t) => {
      if (onlyWithHours && t.weeklyHours === 0) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        t.lessons.some(
          (l) =>
            l.subjectName.toLowerCase().includes(q) ||
            l.groupName.toLowerCase().includes(q)
        )
      );
    });
  }, [data, search, onlyWithHours]);

  function exportCsv() {
    const header = ['Преподаватель', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Часов в неделю', 'Часов в месяц'];
    const lines = [
      header.join(';'),
      ...rows.map((r) =>
        [
          `"${r.fullName}"`,
          r.hoursByDay[1] || 0,
          r.hoursByDay[2] || 0,
          r.hoursByDay[3] || 0,
          r.hoursByDay[4] || 0,
          r.hoursByDay[5] || 0,
          r.hoursByDay[6] || 0,
          r.weeklyHours,
          r.monthlyHours,
        ].join(';')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildPortalFileName({
      kind: 'WORKLOAD_AUDIT',
      ext: 'csv',
      date: new Date(),
    });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <Clock className="h-6 w-6 text-[#EA580C]" />
            {data?.isTeacherView ? 'Моя вычитка часов' : 'Вычитка преподавателей'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Фактические часы по расписанию (1 пара = 2 ак. ч.): разбивка по дням, итог за неделю/месяц и выгрузка ведомости по Приказу №130 (Приложение 7) для каждого педагога. Замены на учёт часов не влияют.
          </p>
        </div>

        <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
          <Download className="h-4 w-4 text-emerald-600" />
          Выгрузить ведомость часов (.csv)
        </Button>
      </div>

      {data && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <Card className="border-slate-200">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Педагогов с часами</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {data.summary.activeTeachersCount}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Пар в неделю</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {data.summary.totalPairsPerWeek}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Вычитка за неделю</p>
              <p className="text-2xl font-extrabold text-[#EA580C] mt-1 tabular-nums">
                {data.summary.totalWeeklyHours} ч
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200">
            <CardContent className="p-4">
              <p className="text-xs text-slate-500">Вычитка за месяц (4 нед.)</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {data.summary.totalMonthlyHours} ч
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск: ФИО преподавателя, группа, предмет..."
            className="pl-9 bg-white"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyWithHours}
            onChange={(e) => setOnlyWithHours(e.target.checked)}
            className="h-3.5 w-3.5 accent-[#182840]"
          />
          Только преподаватели с часами в расписании
        </label>
      </div>

      <Card className="border-slate-200 overflow-hidden">
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs sm:text-sm min-w-[700px]">
            <thead>
              <tr className="border-b bg-[#F7F9FC] text-[11px] uppercase text-slate-500">
                <th className="p-3 w-8" />
                <th className="p-3 text-left">Преподаватель</th>
                <th className="p-3 text-center">Пн</th>
                <th className="p-3 text-center">Вт</th>
                <th className="p-3 text-center">Ср</th>
                <th className="p-3 text-center">Чт</th>
                <th className="p-3 text-center">Пт</th>
                <th className="p-3 text-center">Сб</th>
                <th className="p-3 text-right">Неделя</th>
                <th className="p-3 text-right">Месяц</th>
                <th className="p-3 text-right">Ведомость (Приказ №130)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-xs text-slate-400">
                    Занятий по заданным условиям не найдено.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const isOpen = Boolean(expanded[r.teacherId]);
                  return (
                    <React.Fragment key={r.teacherId}>
                      <tr
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [r.teacherId]: !prev[r.teacherId] }))
                        }
                        className="hover:bg-slate-50 cursor-pointer transition"
                      >
                        <td className="p-3 text-slate-400">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-[#EA580C]" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </td>
                        <td className="p-3 font-bold text-[#182840]">{r.fullName}</td>
                        {[1, 2, 3, 4, 5, 6].map((d) => (
                          <td key={d} className="p-3 text-center tabular-nums text-slate-600">
                            {r.hoursByDay[d] ? `${r.hoursByDay[d]} ч` : '—'}
                          </td>
                        ))}
                        <td className="p-3 text-right font-extrabold text-[#EA580C] tabular-nums">
                          {r.weeklyHours} ч
                        </td>
                        <td className="p-3 text-right font-extrabold text-[#182840] tabular-nums">
                          {r.monthlyHours} ч
                        </td>
                        <td
                          className="p-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={downloadingId === r.teacherId}
                            onClick={() => void downloadTeacherRegister(r.teacherId, r.fullName)}
                            className="h-8 gap-1.5 border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 hover:text-emerald-900 font-semibold text-xs"
                          >
                            {downloadingId === r.teacherId ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                            )}
                            Скачать
                          </Button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#F7F9FC]">
                          <td colSpan={11} className="p-4">
                            {r.lessons.length === 0 ? (
                              <p className="text-xs text-slate-400">Занятий в расписании нет.</p>
                            ) : (
                              <div className="rounded-md border border-slate-200 bg-white overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-50 border-b text-[10px] uppercase text-slate-500">
                                    <tr>
                                      <th className="p-2 text-left">День недели</th>
                                      <th className="p-2 text-left">Время</th>
                                      <th className="p-2 text-left">Группа</th>
                                      <th className="p-2 text-left">Дисциплина</th>
                                      <th className="p-2 text-left">Ауд.</th>
                                      <th className="p-2 text-right">Часы</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {r.lessons.map((l) => (
                                      <tr key={l.id}>
                                        <td className="p-2 font-semibold text-[#182840]">
                                          {l.dayLabel}
                                        </td>
                                        <td className="p-2 tabular-nums text-slate-600">
                                          {l.startTime}–{l.endTime}
                                        </td>
                                        <td className="p-2 font-semibold">{l.groupName}</td>
                                        <td className="p-2">{l.subjectName}</td>
                                        <td className="p-2 text-slate-500">{l.room}</td>
                                        <td className="p-2 text-right font-bold tabular-nums">
                                          {l.hours} ч
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
