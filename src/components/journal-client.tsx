'use client';

import {
  AlertTriangle,
  BarChart3,
  Calculator,
  Download,
  FileSpreadsheet,
  Lock,
  LockOpen,
  Table2,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Dictionary } from '@/lib/i18n';
import { AppLocale, pickLocalized } from '@/lib/utils';

interface GradeCell {
  id: string;
  weekNumber: number;
  gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM';
  score: number | null;
  attendance: 'PRESENT' | 'NU' | 'NP';
  isLocked: boolean;
  lockStatus: { locked: boolean; reason: string | null };
}

interface GradeSummary {
  pk1: number | null;
  pk2: number | null;
  rd: number | null;
  admittedToExam: boolean;
  exam: number | null;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
}

interface StaffStream {
  id: string;
  code: string;
  semester: number;
  academicYear: string;
  pk1Closed: boolean;
  pk2Closed: boolean;
  examClosed: boolean;
  subject: {
    code: string;
    nameRu: string;
    nameKk: string;
    nameEn: string;
    credits: number;
    controlForm: string;
  };
  group: { name: string };
  teacher: { fullName: string };
}

interface StaffRow {
  studentId: string;
  fullName: string;
  iin: string;
  subgroup: number;
  grades: GradeCell[];
  summary: GradeSummary;
}

interface StudentStream {
  id: string;
  code: string;
  semester: number;
  academicYear: string;
  subject: {
    code: string;
    nameRu: string;
    nameKk: string;
    nameEn: string;
    credits: number;
  };
  teacherName: string;
  grades: GradeCell[];
  summary: GradeSummary;
}

function renderCellText(cell?: GradeCell) {
  if (!cell) return '·';
  if (cell.attendance === 'NU') return 'н.у.';
  if (cell.attendance === 'NP') return 'н.п.';
  return cell.score !== null ? String(cell.score) : '·';
}

export function JournalClient({
  role,
  locale,
  dict,
  initialStreamId,
}: {
  role: string;
  locale: AppLocale;
  dict: Dictionary;
  initialStreamId?: string;
}) {
  const [academicYear, setAcademicYear] = React.useState('2026-2027');
  const [semester, setSemester] = React.useState('1');
  const [streamId, setStreamId] = React.useState(initialStreamId || '');
  const [loading, setLoading] = React.useState(true);
  const [viewMode, setViewMode] = React.useState<'table' | 'chart'>('table');
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Staff state
  const [streams, setStreams] = React.useState<StaffStream[]>([]);
  const [activeStream, setActiveStream] = React.useState<StaffStream | null>(null);
  const [staffRows, setStaffRows] = React.useState<StaffRow[]>([]);
  const [lockHours, setLockHours] = React.useState(48);

  // Student state
  const [studentStreams, setStudentStreams] = React.useState<StudentStream[]>([]);

  // Cell editor / Unlock dialog state
  const [editingCell, setEditingCell] = React.useState<{
    studentId: string;
    studentName: string;
    weekNumber: number;
    gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM';
    existing?: GradeCell;
  } | null>(null);
  const [scoreInput, setScoreInput] = React.useState('');
  const [attendanceInput, setAttendanceInput] = React.useState<'PRESENT' | 'NU' | 'NP'>('PRESENT');
  const [unlockReason, setUnlockReason] = React.useState('');
  const [documentRef, setDocumentRef] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const canEdit = ['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const isStudentOrParent = role === 'STUDENT' || role === 'PARENT';

  const loadJournal = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ academicYear });
      if (semester !== 'ALL') qs.set('semester', semester);
      if (streamId) qs.set('streamId', streamId);

      const res = await fetch(`/api/journal?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не удалось загрузить журнал');
        return;
      }

      setLockHours(data.lockHours ?? 48);
      if (data.mode === 'STUDENT') {
        setStudentStreams(data.streams || []);
      } else {
        setStreams(data.streams || []);
        setActiveStream(data.activeStream || null);
        setStaffRows(data.rows || []);
        if (data.activeStream && !streamId) {
          setStreamId(data.activeStream.id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [academicYear, semester, streamId]);

  React.useEffect(() => {
    void loadJournal();
  }, [loadJournal]);

  function openCellModal(
    studentId: string,
    studentName: string,
    weekNumber: number,
    gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM',
    existing?: GradeCell
  ) {
    if (!canEdit) return;
    setEditingCell({ studentId, studentName, weekNumber, gradeType, existing });
    setScoreInput(
      existing?.score !== null && existing?.score !== undefined
        ? String(existing.score)
        : ''
    );
    setAttendanceInput(existing?.attendance || 'PRESENT');
    setUnlockReason('');
    setDocumentRef('');
  }

  async function saveGradeCell(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell || !activeStream) return;
    setSaving(true);
    setError('');
    setNotice('');

    try {
      const numericScore =
        attendanceInput === 'PRESENT' && scoreInput !== ''
          ? Number(scoreInput)
          : null;

      if (editingCell.existing?.lockStatus.locked) {
        // Submit GradeUnlockRequest
        const res = await fetch('/api/unlock-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gradeId: editingCell.existing.id,
            newScore: numericScore,
            newAttendance: attendanceInput,
            reason: unlockReason,
            documentRef,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Ошибка отправки заявки');
          return;
        }
        setNotice(
          'Заявка на разблокировку отправлена заведующему отделением (DEPT_HEAD).'
        );
        setEditingCell(null);
      } else {
        const res = await fetch('/api/journal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'UPSERT_GRADE',
            streamId: activeStream.id,
            studentId: editingCell.studentId,
            weekNumber: editingCell.weekNumber,
            gradeType: editingCell.gradeType,
            score: numericScore,
            attendance: attendanceInput,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Не удалось сохранить оценку');
          return;
        }
        setEditingCell(null);
        await loadJournal();
      }
    } finally {
      setSaving(false);
    }
  }

  async function triggerStreamAction(
    action: 'AUTO_CALC_PK' | 'CLOSE_PERIOD',
    period?: 'PK1' | 'PK2' | 'EXAM'
  ) {
    if (!activeStream) return;
    setError('');
    setNotice('');
    const res = await fetch('/api/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, streamId: activeStream.id, period }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Ошибка операции');
      return;
    }
    setNotice(
      action === 'AUTO_CALC_PK'
        ? 'РК1 и РК2 пересчитаны по текущим оценкам (без учета н.п.).'
        : `Ведомость ${period} закрыта и заблокирована (Grade-Lock).`
    );
    await loadJournal();
  }

  const weeks = Array.from({ length: 15 }, (_, i) => i + 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {dict.journal.title}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Grade-Lock: автоматическая блокировка через {lockHours} ч. • {dict.journal.nuDesc} • {dict.journal.npDesc}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={academicYear}
            onChange={(e) => {
              setAcademicYear(e.target.value);
              setStreamId('');
            }}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold"
          >
            <option value="2026-2027">2026–2027</option>
            <option value="2025-2026">2025–2026</option>
            <option value="ALL">{dict.common.all}</option>
          </select>

          <select
            value={semester}
            onChange={(e) => {
              setSemester(e.target.value);
              setStreamId('');
            }}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold"
          >
            <option value="1">1 {dict.common.semester}</option>
            <option value="2">2 {dict.common.semester}</option>
            <option value="ALL">{dict.common.all}</option>
          </select>

          {isStudentOrParent && (
            <div className="inline-flex rounded-xl border border-etec-200 bg-etec-50 p-1">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                  viewMode === 'table'
                    ? 'bg-etec-600 text-white'
                    : 'text-slate-600'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                {dict.journal.tableView}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('chart')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                  viewMode === 'chart'
                    ? 'bg-etec-600 text-white'
                    : 'text-slate-600'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                {dict.journal.chartView}
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {loading ? (
        <Card>
          <CardContent className="py-12 text-center text-slate-500">
            {dict.common.loading}
          </CardContent>
        </Card>
      ) : isStudentOrParent ? (
        viewMode === 'table' ? (
          <div className="space-y-4">
            {studentStreams.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-slate-500">
                  {dict.common.noData}
                </CardContent>
              </Card>
            ) : (
              studentStreams.map((s) => (
                <Card key={s.id} className="overflow-hidden border-etec-200">
                  <CardHeader className="bg-etec-50/70 py-3.5 border-b border-etec-100 flex flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">
                        [{s.subject.code}] {pickLocalized(s.subject, locale)}
                      </CardTitle>
                      <p className="text-xs text-slate-600">
                        {s.teacherName} • {s.subject.credits} кр. • {s.academicYear} ({s.semester} сем.)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">РК1: {s.summary.pk1 ?? '—'}</Badge>
                      <Badge variant="outline">РК2: {s.summary.pk2 ?? '—'}</Badge>
                      <Badge variant={s.summary.admittedToExam ? 'secondary' : 'destructive'}>
                        РД: {s.summary.rd ?? '—'}
                      </Badge>
                      <Badge variant="default">
                        Итог: {s.summary.finalScore ?? '—'} ({s.summary.letter ?? '—'} / {s.summary.gpa?.toFixed(2) ?? '—'})
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 overflow-x-auto">
                    <table className="w-full text-xs text-center border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-600 border-b">
                          {weeks.map((w) => (
                            <th key={w} className="px-2 py-2 font-semibold border-r min-w-[38px]">
                              {w}н
                            </th>
                          ))}
                          <th className="px-2.5 py-2 font-bold bg-orange-50 text-etec-800 border-r">РК1</th>
                          <th className="px-2.5 py-2 font-bold bg-orange-50 text-etec-800 border-r">РК2</th>
                          <th className="px-2.5 py-2 font-bold bg-amber-50 text-amber-900 border-r">РД</th>
                          <th className="px-2.5 py-2 font-bold bg-slate-100 border-r">Экз</th>
                          <th className="px-2.5 py-2 font-bold bg-etec-100 text-etec-900">Итог</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          {weeks.map((w) => {
                            const g = s.grades.find(
                              (x) => x.gradeType === 'CURRENT' && x.weekNumber === w
                            );
                            const txt = renderCellText(g);
                            return (
                              <td
                                key={w}
                                className={`px-2 py-2.5 border-r font-semibold ${
                                  g?.attendance === 'NU'
                                    ? 'bg-red-50 text-red-700'
                                    : g?.attendance === 'NP'
                                    ? 'bg-sky-50 text-sky-700'
                                    : 'text-slate-900'
                                }`}
                              >
                                {txt}
                              </td>
                            );
                          })}
                          <td className="px-2.5 py-2.5 border-r font-bold bg-orange-50/40">
                            {s.summary.pk1 ?? '—'}
                          </td>
                          <td className="px-2.5 py-2.5 border-r font-bold bg-orange-50/40">
                            {s.summary.pk2 ?? '—'}
                          </td>
                          <td className="px-2.5 py-2.5 border-r font-bold bg-amber-50/50">
                            {s.summary.rd ?? '—'}
                          </td>
                          <td className="px-2.5 py-2.5 border-r font-bold">
                            {s.summary.admittedToExam ? (s.summary.exam ?? '—') : 'н/д'}
                          </td>
                          <td className="px-2.5 py-2.5 font-extrabold text-etec-700 bg-etec-50/70">
                            {s.summary.finalScore !== null
                              ? `${s.summary.finalScore} (${s.summary.letter})`
                              : '—'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        ) : (
          /* Graphical Line Chart View */
          <div className="grid gap-4 md:grid-cols-2">
            {studentStreams.map((s) => {
              const points = weeks
                .map((w) => {
                  const g = s.grades.find(
                    (x) => x.gradeType === 'CURRENT' && x.weekNumber === w
                  );
                  const val =
                    g?.attendance === 'NU'
                      ? 0
                      : g?.attendance === 'NP'
                      ? null
                      : g?.score ?? null;
                  return { week: w, val };
                })
                .filter((p): p is { week: number; val: number } => p.val !== null);

              const width = 460;
              const height = 180;
              const pad = 28;
              const coords = points.map((p) => {
                const x = pad + ((p.week - 1) / 14) * (width - pad * 2);
                const y = height - pad - (p.val / 100) * (height - pad * 2);
                return { ...p, x, y };
              });
              const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');

              return (
                <Card key={s.id} className="border-etec-200">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">
                      {pickLocalized(s.subject, locale)}
                    </CardTitle>
                    <p className="text-xs text-slate-500">
                      Динамика оценок (1–15 недели) • Итог: {s.summary.finalScore ?? '—'}
                    </p>
                  </CardHeader>
                  <CardContent>
                    {coords.length === 0 ? (
                      <p className="py-10 text-center text-xs text-slate-400">
                        Недостаточно текущих оценок для графика
                      </p>
                    ) : (
                      <svg
                        viewBox={`0 0 ${width} ${height}`}
                        className="w-full h-44 bg-etec-50/40 rounded-xl border border-etec-100"
                      >
                        {[25, 50, 75, 100].map((mark) => {
                          const y = height - pad - (mark / 100) * (height - pad * 2);
                          return (
                            <g key={mark}>
                              <line
                                x1={pad}
                                y1={y}
                                x2={width - pad}
                                y2={y}
                                stroke={mark === 50 ? '#F97316' : '#E2E8F0'}
                                strokeDasharray={mark === 50 ? '4 4' : undefined}
                              />
                              <text x={6} y={y + 3} fontSize="9" fill="#64748B">
                                {mark}
                              </text>
                            </g>
                          );
                        })}
                        {coords.length > 1 && (
                          <polyline
                            fill="none"
                            stroke="#EA580C"
                            strokeWidth="2.5"
                            points={polyline}
                          />
                        )}
                        {coords.map((c) => (
                          <g key={c.week}>
                            <circle cx={c.x} cy={c.y} r="4.5" fill="#EA580C" stroke="#FFF" strokeWidth="1.5" />
                            <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#0F172A">
                              {c.val}
                            </text>
                            <text x={c.x} y={height - 8} textAnchor="middle" fontSize="9" fill="#64748B">
                              {c.week}н
                            </text>
                          </g>
                        ))}
                      </svg>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : (
        /* Staff Electronic Journal Grid */
        <div className="space-y-4">
          <Card className="border-etec-200">
            <CardContent className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex-1 min-w-[260px]">
                <label className="text-xs font-bold text-slate-500 uppercase block mb-1">
                  Учебный поток / Дисциплина
                </label>
                <select
                  value={activeStream?.id || ''}
                  onChange={(e) => setStreamId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold"
                >
                  {streams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.group.name} • [{s.subject.code}] {pickLocalized(s.subject, locale)} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              {activeStream && (
                <div className="flex flex-wrap items-center gap-2">
                  {canEdit && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void triggerStreamAction('AUTO_CALC_PK')}
                      >
                        <Calculator className="h-4 w-4 text-etec-600" />
                        {dict.journal.autoCalcPk}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={activeStream.pk1Closed}
                        onClick={() => void triggerStreamAction('CLOSE_PERIOD', 'PK1')}
                      >
                        <Lock className="h-3.5 w-3.5" />
                        {activeStream.pk1Closed ? 'РК1 закрыт' : dict.journal.closePk1}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={activeStream.pk2Closed}
                        onClick={() => void triggerStreamAction('CLOSE_PERIOD', 'PK2')}
                      >
                        <Lock className="h-3.5 w-3.5" />
                        {activeStream.pk2Closed ? 'РК2 закрыт' : dict.journal.closePk2}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={activeStream.examClosed}
                        onClick={() => void triggerStreamAction('CLOSE_PERIOD', 'EXAM')}
                      >
                        <Lock className="h-3.5 w-3.5" />
                        {activeStream.examClosed ? 'Экз закрыт' : dict.journal.closeExam}
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="secondary" asChild>
                    <a
                      href={`/api/reports/statement?streamId=${activeStream.id}&format=pdf`}
                      target="_blank"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </a>
                  </Button>
                  <Button size="sm" variant="secondary" asChild>
                    <a
                      href={`/api/reports/statement?streamId=${activeStream.id}&format=xlsx`}
                      target="_blank"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      XLSX
                    </a>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-etec-200">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-etec-50 text-etec-900 border-b border-etec-200">
                    <th className="sticky left-0 z-10 bg-etec-50 px-3 py-3 text-left font-bold min-w-[200px] border-r">
                      {dict.common.student}
                    </th>
                    {weeks.map((w) => (
                      <th key={w} className="px-1.5 py-2 text-center font-semibold border-r min-w-[44px]">
                        {w}н
                      </th>
                    ))}
                    <th className="px-2 py-2 text-center font-bold bg-orange-100/70 border-r min-w-[54px]">РК1</th>
                    <th className="px-2 py-2 text-center font-bold bg-orange-100/70 border-r min-w-[54px]">РК2</th>
                    <th className="px-2 py-2 text-center font-bold bg-amber-100/70 border-r min-w-[54px]">РД</th>
                    <th className="px-2 py-2 text-center font-bold bg-slate-100 border-r min-w-[56px]">Экз</th>
                    <th className="px-2 py-2 text-center font-bold bg-etec-100 border-r min-w-[56px]">Итог</th>
                    <th className="px-2 py-2 text-center font-bold bg-etec-100 min-w-[60px]">GPA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {staffRows.map((row, idx) => (
                    <tr key={row.studentId} className="hover:bg-orange-50/30">
                      <td className="sticky left-0 z-10 bg-white px-3 py-2.5 border-r font-semibold text-slate-900">
                        <div>
                          {idx + 1}. {row.fullName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          ИИН {row.iin} • Пг.{row.subgroup}
                        </div>
                      </td>

                      {weeks.map((w) => {
                        const cell = row.grades.find(
                          (g) => g.gradeType === 'CURRENT' && g.weekNumber === w
                        );
                        const locked = cell?.lockStatus.locked ?? false;
                        return (
                          <td key={w} className="border-r p-0.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                openCellModal(
                                  row.studentId,
                                  row.fullName,
                                  w,
                                  'CURRENT',
                                  cell
                                )
                              }
                              className={`relative w-full h-9 rounded-md font-bold transition flex items-center justify-center ${
                                cell?.attendance === 'NU'
                                  ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                  : cell?.attendance === 'NP'
                                  ? 'bg-sky-50 text-sky-700 hover:bg-sky-100'
                                  : cell
                                  ? 'bg-white text-slate-900 hover:bg-etec-50'
                                  : 'text-slate-300 hover:bg-etec-50 hover:text-etec-600'
                              }`}
                            >
                              {renderCellText(cell)}
                              {locked && (
                                <Lock className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-amber-600" />
                              )}
                            </button>
                          </td>
                        );
                      })}

                      {/* PK1 */}
                      {(() => {
                        const pk1Cell = row.grades.find((g) => g.gradeType === 'PK1');
                        return (
                          <td className="border-r bg-orange-50/40 p-0.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                openCellModal(row.studentId, row.fullName, 7, 'PK1', pk1Cell)
                              }
                              className="relative w-full h-9 rounded font-bold text-slate-900 hover:bg-orange-100 flex items-center justify-center"
                            >
                              {row.summary.pk1 ?? '—'}
                              {pk1Cell?.lockStatus.locked && (
                                <Lock className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-amber-600" />
                              )}
                            </button>
                          </td>
                        );
                      })()}

                      {/* PK2 */}
                      {(() => {
                        const pk2Cell = row.grades.find((g) => g.gradeType === 'PK2');
                        return (
                          <td className="border-r bg-orange-50/40 p-0.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                openCellModal(row.studentId, row.fullName, 15, 'PK2', pk2Cell)
                              }
                              className="relative w-full h-9 rounded font-bold text-slate-900 hover:bg-orange-100 flex items-center justify-center"
                            >
                              {row.summary.pk2 ?? '—'}
                              {pk2Cell?.lockStatus.locked && (
                                <Lock className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-amber-600" />
                              )}
                            </button>
                          </td>
                        );
                      })()}

                      {/* RD */}
                      <td
                        className={`border-r text-center font-extrabold px-1 ${
                          row.summary.rd !== null && !row.summary.admittedToExam
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50/50 text-slate-900'
                        }`}
                      >
                        {row.summary.rd ?? '—'}
                        {row.summary.rd !== null && !row.summary.admittedToExam && (
                          <span className="block text-[9px] font-bold">не доп.</span>
                        )}
                      </td>

                      {/* Exam */}
                      {(() => {
                        const examCell = row.grades.find((g) => g.gradeType === 'EXAM');
                        return (
                          <td className="border-r bg-slate-50 p-0.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                openCellModal(row.studentId, row.fullName, 16, 'EXAM', examCell)
                              }
                              className="relative w-full h-9 rounded font-bold text-slate-900 hover:bg-slate-200 flex items-center justify-center"
                            >
                              {row.summary.admittedToExam
                                ? row.summary.exam ?? '—'
                                : 'н/д'}
                              {examCell?.lockStatus.locked && (
                                <Lock className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-amber-600" />
                              )}
                            </button>
                          </td>
                        );
                      })()}

                      {/* Final */}
                      <td className="border-r bg-etec-50/60 text-center font-extrabold text-etec-800 px-1.5">
                        {row.summary.finalScore ?? '—'}
                      </td>
                      <td className="bg-etec-50/60 text-center font-extrabold text-slate-900 px-1.5">
                        {row.summary.letter ? `${row.summary.letter} (${row.summary.gpa?.toFixed(2)})` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Grade Edit or Grade-Lock Unlock Request Dialog */}
      <Dialog open={Boolean(editingCell)} onOpenChange={(o) => !o && setEditingCell(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingCell?.existing?.lockStatus.locked ? (
                <span className="flex items-center gap-2 text-amber-700">
                  <LockOpen className="h-5 w-5" />
                  {dict.journal.requestUnlock}
                </span>
              ) : (
                'Выставление оценки / посещаемости'
              )}
            </DialogTitle>
          </DialogHeader>

          {editingCell && (
            <form onSubmit={saveGradeCell} className="space-y-4">
              <div className="rounded-xl bg-slate-50 p-3 text-sm space-y-1">
                <p className="font-bold text-slate-900">{editingCell.studentName}</p>
                <p className="text-xs text-slate-600">
                  Тип: {editingCell.gradeType} • Неделя: {editingCell.weekNumber}
                  {editingCell.existing && (
                    <> • Текущее значение: <strong>{renderCellText(editingCell.existing)}</strong></>
                  )}
                </p>
              </div>

              {editingCell.existing?.lockStatus.locked && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Ячейка заблокирована системой Grade-Lock. Прямое изменение невозможно —
                    будет сформирована электронная заявка на рассмотрение зав. отделением (DEPT_HEAD).
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { val: 'PRESENT', label: 'Балл (0–100)' },
                    { val: 'NU', label: 'н.у. (пропуск)' },
                    { val: 'NP', label: 'н.п. (справка)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setAttendanceInput(opt.val)}
                    className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                      attendanceInput === opt.val
                        ? 'border-etec-600 bg-etec-50 text-etec-800'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {attendanceInput === 'PRESENT' && (
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-slate-700">
                    {dict.journal.newScore}
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={scoreInput}
                    onChange={(e) => setScoreInput(e.target.value)}
                    placeholder="0 – 100"
                    required
                  />
                </div>
              )}

              {editingCell.existing?.lockStatus.locked && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-slate-700">
                      {dict.journal.documentRef}
                    </label>
                    <Input
                      value={documentRef}
                      onChange={(e) => setDocumentRef(e.target.value)}
                      placeholder="Например: СЗ-124/2026 или Мед. справка №51"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-slate-700">
                      {dict.journal.unlockReason}
                    </label>
                    <textarea
                      value={unlockReason}
                      onChange={(e) => setUnlockReason(e.target.value)}
                      rows={3}
                      required
                      className="w-full rounded-lg border border-input p-3 text-sm"
                      placeholder="Укажите подробную причину корректировки..."
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingCell(null)}
                >
                  {dict.common.cancel}
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving
                    ? dict.common.loading
                    : editingCell.existing?.lockStatus.locked
                    ? 'Отправить заявку'
                    : dict.common.save}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
