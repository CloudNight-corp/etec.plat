'use client';

import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  Lock,
  LockOpen,
  Table2,
} from 'lucide-react';
import * as React from 'react';
import {
  ExcelGrid,
  type ExcelGridBatchChange,
  type ExcelGridColumn,
  type GridEditSource,
  type GridSaveStatus,
} from '@/components/excel-grid';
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
import {
  SearchableSelect,
  SUBJECT_GROUP_ORDER,
  categorizeSubjectName,
} from '@/components/ui/searchable-select';
import { Dictionary } from '@/lib/i18n';
import { cleanSubjectDisplayName } from '@/lib/labels';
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
  subgroup?: number;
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

interface JournalLessonSlot {
  slotIndex: number;
  date: string;
  label: string;
  weekdayShort: string;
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
  lessonDates?: JournalLessonSlot[];
  studyPeriodLabel?: string;
  grades: GradeCell[];
  summary: GradeSummary;
}

function renderCellText(cell?: GradeCell) {
  if (!cell) return '·';
  if (cell.attendance === 'NU') return 'н/у';
  if (cell.attendance === 'NP') return 'н/п';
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
  const [closeMenuOpen, setCloseMenuOpen] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Staff state
  const [streams, setStreams] = React.useState<StaffStream[]>([]);
  const [activeStream, setActiveStream] = React.useState<StaffStream | null>(null);
  const [lessonDates, setLessonDates] = React.useState<JournalLessonSlot[]>([]);
  const [studyPeriodLabel, setStudyPeriodLabel] = React.useState('');
  const [todayIso, setTodayIso] = React.useState('');
  const [staffRows, setStaffRows] = React.useState<StaffRow[]>([]);
  const [lockHours, setLockHours] = React.useState(48);

  // Student state
  const [studentStreams, setStudentStreams] = React.useState<StudentStream[]>([]);
  const [expandedStudentStreamId, setExpandedStudentStreamId] = React.useState<string | null>(null);

  // Cell editor / Unlock dialog state
  const [editingCell, setEditingCell] = React.useState<{
    studentId: string;
    studentName: string;
    weekNumber: number;
    dateLabel?: string;
    gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM';
    existing?: GradeCell;
  } | null>(null);
  const [scoreInput, setScoreInput] = React.useState('');
  const [attendanceInput, setAttendanceInput] = React.useState<'PRESENT' | 'NU' | 'NP'>('PRESENT');
  const [unlockReason, setUnlockReason] = React.useState('');
  const [documentRef, setDocumentRef] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [excelMode, setExcelMode] = React.useState(true);
  const [excelSaveStatus, setExcelSaveStatus] = React.useState<GridSaveStatus>({ state: 'idle' });
  const [pendingJournalCells, setPendingJournalCells] = React.useState<
    Record<
      string,
      {
        studentId: string;
        weekNumber: number;
        gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM';
        rawValue: string;
      }
    >
  >({});
  const [lastJournalEditSource, setLastJournalEditSource] = React.useState<GridEditSource>('input');
  const [journalInvalidCount, setJournalInvalidCount] = React.useState(0);

  const closeMenuRef = React.useRef<HTMLDivElement>(null);
  const tableScrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (closeMenuRef.current && !closeMenuRef.current.contains(e.target as Node)) {
        setCloseMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const canEdit = ['TEACHER', 'DISPATCHER', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const isStudentOrParent = role === 'STUDENT' || role === 'PARENT';

  const loadJournal = React.useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      const savedScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      const savedScrollX = typeof window !== 'undefined' ? window.scrollX : 0;
      const savedTableScrollLeft = tableScrollRef.current?.scrollLeft ?? 0;

      if (!silent) {
        setLoading(true);
      }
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
        if (data.todayIso) setTodayIso(data.todayIso);
        if (data.mode === 'STUDENT') {
          setStudentStreams(data.streams || []);
        } else {
          setStreams(data.streams || []);
          setActiveStream(data.activeStream || null);
          setLessonDates(data.lessonDates || []);
          setStudyPeriodLabel(data.studyPeriodLabel || '');
          setStaffRows(data.rows || []);
          if (data.activeStream && !streamId) {
            setStreamId(data.activeStream.id);
          }
        }

        if (silent && typeof window !== 'undefined') {
          requestAnimationFrame(() => {
            window.scrollTo({ top: savedScrollY, left: savedScrollX, behavior: 'instant' as ScrollBehavior });
            if (tableScrollRef.current) {
              tableScrollRef.current.scrollLeft = savedTableScrollLeft;
            }
          });
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [academicYear, semester, streamId]
  );

  React.useEffect(() => {
    void loadJournal();
  }, [loadJournal]);

  function openCellModal(
    studentId: string,
    studentName: string,
    weekNumber: number,
    gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM',
    existing?: GradeCell,
    dateLabel?: string
  ) {
    if (!canEdit) return;
    setEditingCell({ studentId, studentName, weekNumber, dateLabel, gradeType, existing });
    setScoreInput(
      existing?.score !== null && existing?.score !== undefined
        ? String(existing.score)
        : ''
    );
    setAttendanceInput(existing?.attendance || 'PRESENT');
    setUnlockReason('');
    setDocumentRef('');
  }

  function parseJournalRawToPayload(raw: string): {
    score: number | null;
    attendance: 'PRESENT' | 'NU' | 'NP';
  } {
    const t = raw.trim().toLowerCase();
    if (t === 'н/у' || t === 'ну' || t === 'н') {
      return { score: null, attendance: 'NU' };
    }
    if (t === 'н/п' || t === 'нп' || t === 'б' || t === 'у') {
      return { score: null, attendance: 'NP' };
    }
    if (t === '') {
      return { score: null, attendance: 'PRESENT' };
    }
    const num = Number(t.replace(',', '.'));
    return { score: Number.isFinite(num) ? num : null, attendance: 'PRESENT' };
  }

  async function saveJournalExcelChanges(
    overrideMap?: typeof pendingJournalCells,
    sourceOverride?: GridEditSource
  ) {
    if (!activeStream) return;
    if (journalInvalidCount > 0) {
      setError(`Исправьте ошибки в ячейках (${journalInvalidCount}) перед сохранением.`);
      return;
    }
    const targetMap = overrideMap || pendingJournalCells;
    const entries = Object.values(targetMap);
    if (entries.length === 0) return;

    setExcelSaveStatus({ state: 'saving' });
    setError('');
    try {
      const items = entries.map((en) => {
        const parsed = parseJournalRawToPayload(en.rawValue);
        return {
          studentId: en.studentId,
          weekNumber: en.weekNumber,
          gradeType: en.gradeType,
          score: parsed.score,
          attendance: parsed.attendance,
        };
      });

      const res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'BATCH_UPSERT',
          streamId: activeStream.id,
          editSource: sourceOverride || lastJournalEditSource,
          items,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Не удалось сохранить оценки');
        setExcelSaveStatus({ state: 'error', message: j.error });
        return;
      }
      setPendingJournalCells({});
      const hhmm = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      setExcelSaveStatus({ state: 'saved', at: hhmm });
      await loadJournal({ silent: true });
    } catch {
      setError('Нет связи с сервером — изменения сохранены в буфере, нажмите повторить.');
      setExcelSaveStatus({ state: 'error', message: 'Нет связи' });
    }
  }

  function handleJournalExcelBatch(changes: ExcelGridBatchChange[], source: GridEditSource) {
    if (!activeStream || changes.length === 0) return;
    setLastJournalEditSource(source);
    const nextPending = { ...pendingJournalCells };

    for (const ch of changes) {
      let gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM' = 'CURRENT';
      let weekNumber = 1;
      if (ch.colKey.startsWith('slot_')) {
        gradeType = 'CURRENT';
        weekNumber = Number(ch.colKey.slice(5));
      } else if (ch.colKey === 'pk1') {
        gradeType = 'PK1';
        weekNumber = 7;
      } else if (ch.colKey === 'pk2') {
        gradeType = 'PK2';
        weekNumber = 15;
      } else if (ch.colKey === 'exam') {
        gradeType = 'EXAM';
        weekNumber = 16;
      } else {
        continue;
      }
      const k = `${ch.rowId}:${ch.colKey}`;
      nextPending[k] = {
        studentId: ch.rowId,
        weekNumber,
        gradeType,
        rawValue: ch.nextValue,
      };
    }

    setPendingJournalCells(nextPending);
    setExcelSaveStatus({ state: 'dirty' });
    // Auto-save batch immediately so journal reflects changes atomically in 1 request
    void saveJournalExcelChanges(nextPending, source);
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
        await loadJournal({ silent: true });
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
    setCloseMenuOpen(false);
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
        ? 'РК1 и РК2 пересчитаны по текущим оценкам (без учета н/п).'
        : `Ведомость ${period} закрыта и заблокирована (Grade-Lock).`
    );
    await loadJournal({ silent: true });
  }

  const fallbackDates: JournalLessonSlot[] = React.useMemo(
    () =>
      Array.from({ length: 15 }, (_, i) => ({
        slotIndex: i + 1,
        date: '',
        label: `Зан. ${i + 1}`,
        weekdayShort: '',
      })),
    []
  );
  const displaySlots = lessonDates.length > 0 ? lessonDates : fallbackDates;

  // Group teacher/staff streams by clean subject name (NO subject codes like [INFORM-D203])
  const subjectBuckets = React.useMemo(() => {
    const map = new Map<string, StaffStream[]>();
    for (const s of streams) {
      const cleanName = cleanSubjectDisplayName(pickLocalized(s.subject, locale)) || s.subject.nameRu;
      const list = map.get(cleanName) || [];
      list.push(s);
      map.set(cleanName, list);
    }
    return Array.from(map.entries())
      .map(([subjectName, list]) => ({
        subjectName,
        streams: list.sort((a, b) => a.group.name.localeCompare(b.group.name, 'ru')),
      }))
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName, 'ru'));
  }, [streams, locale]);

  const activeSubjectName = React.useMemo(() => {
    if (activeStream) {
      return (
        cleanSubjectDisplayName(pickLocalized(activeStream.subject, locale)) ||
        activeStream.subject.nameRu
      );
    }
    return subjectBuckets[0]?.subjectName || '';
  }, [activeStream, locale, subjectBuckets]);

  const activeSubjectGroups = React.useMemo(() => {
    return subjectBuckets.find((b) => b.subjectName === activeSubjectName)?.streams || [];
  }, [subjectBuckets, activeSubjectName]);

  function handleSelectSubject(subjectName: string) {
    const bucket = subjectBuckets.find((b) => b.subjectName === subjectName);
    if (bucket && bucket.streams[0]) {
      setStreamId(bucket.streams[0].id);
    }
  }

  return (
    <div className="space-y-5">
      {/* Exact Header matching Screenshot 3 */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs text-slate-400">Учебный процесс / Электронный журнал</p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#182840] mt-0.5">
            Электронный журнал
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isStudentOrParent
              ? '100-балльная система ТиПО РК · оценки по дисциплинам и датам'
              : '100-балльная система ТиПО РК · свободный ввод (дедлайны действуют только для ведомостей)'}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-500">
              Учебный год
            </label>
            <select
              value={academicYear}
              onChange={(e) => {
                setAcademicYear(e.target.value);
                setStreamId('');
              }}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-[#182840]"
            >
              <option value="2026-2027">2026–2027</option>
              <option value="2025-2026">2025–2026</option>
              <option value="ALL">{dict.common.all}</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-500">
              Семестр
            </label>
            <select
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value);
                setStreamId('');
              }}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-[#182840]"
            >
              <option value="1">1 семестр</option>
              <option value="2">2 семестр</option>
              <option value="ALL">{dict.common.all}</option>
            </select>
          </div>

          {isStudentOrParent && (
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold ${
                  viewMode === 'table'
                    ? 'bg-[#182840] text-white'
                    : 'text-slate-600 hover:text-[#182840]'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                {dict.journal.tableView}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('chart')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold ${
                  viewMode === 'chart'
                    ? 'bg-[#182840] text-white'
                    : 'text-slate-600 hover:text-[#182840]'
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
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {loading ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            {dict.common.loading}
          </CardContent>
        </Card>
      ) : isStudentOrParent ? (
        viewMode === 'table' ? (
          <div className="space-y-4">
            {studentStreams.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-slate-500">
                  {dict.common.noData}
                </CardContent>
              </Card>
            ) : (
              studentStreams.map((s) => {
                const stSlots = s.lessonDates && s.lessonDates.length > 0 ? s.lessonDates : fallbackDates;
                const filledDateEntries = stSlots
                  .map((slot) => {
                    const g = s.grades.find(
                      (x) => x.gradeType === 'CURRENT' && x.weekNumber === slot.slotIndex
                    );
                    return g ? { slot, g } : null;
                  })
                  .filter((x): x is { slot: (typeof stSlots)[number]; g: (typeof s.grades)[number] } => Boolean(x))
                  .reverse();
                const isExpanded = expandedStudentStreamId === s.id;
                const subjTitle = cleanSubjectDisplayName(pickLocalized(s.subject, locale));
                return (
                <Card key={s.id} className="overflow-hidden">
                  {/* MOBILE CARD (< 768px, mockup pages 3-4) */}
                  <div className="md:hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedStudentStreamId(isExpanded ? null : s.id)}
                      className="w-full p-4 text-left space-y-3 min-h-[44px]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-extrabold text-sm text-[#182840] leading-snug">
                            {subjTitle}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {s.teacherName} · {s.subject.credits} кр.
                          </p>
                        </div>
                        <span className="text-xs font-bold text-[#EA580C] shrink-0">
                          {isExpanded ? 'Скрыть' : 'По датам'}
                        </span>
                      </div>
                      {s.summary.pk1 === null &&
                      s.summary.pk2 === null &&
                      s.summary.rd === null &&
                      s.summary.finalScore === null &&
                      filledDateEntries.length === 0 ? (
                        <p className="text-xs text-slate-400">Оценок пока нет</p>
                      ) : (
                        <div className="grid grid-cols-4 gap-2 pt-1 border-t border-slate-100">
                          <div>
                            <p className="text-[10px] text-slate-400">РК1</p>
                            <p className="text-sm font-extrabold text-[#182840] tabular-nums">
                              {s.summary.pk1 ?? '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">РК2</p>
                            <p className="text-sm font-extrabold text-[#182840] tabular-nums">
                              {s.summary.pk2 ?? '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">РД</p>
                            <p className="text-sm font-extrabold text-[#182840] tabular-nums">
                              {s.summary.rd ?? '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">Итог</p>
                            <p className="text-sm font-extrabold text-[#EA580C] tabular-nums">
                              {s.summary.finalScore ?? '—'}
                            </p>
                          </div>
                        </div>
                      )}
                    </button>
                    {isExpanded && (
                      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 space-y-1.5">
                        {filledDateEntries.length === 0 ? (
                          <p className="text-xs text-slate-400">Оценок пока нет</p>
                        ) : (
                          filledDateEntries.map(({ slot, g }) => (
                            <div
                              key={slot.slotIndex}
                              className="flex items-center justify-between rounded-lg bg-white border border-slate-200/80 px-3 py-2 text-xs"
                            >
                              <span className="font-semibold text-slate-700">
                                {slot.label}
                                {slot.weekdayShort ? ` · ${slot.weekdayShort}` : ''}
                              </span>
                              {g.attendance === 'NP' ? (
                                <span className="rounded bg-[#EBF2FC] px-2 py-0.5 font-bold text-[#2B5EA7]">
                                  Уваж. (н/п)
                                </span>
                              ) : g.attendance === 'NU' ? (
                                <span className="rounded bg-red-50 px-2 py-0.5 font-bold text-red-700">
                                  Не был (н/у)
                                </span>
                              ) : (
                                <span
                                  className={`font-extrabold tabular-nums ${
                                    (g.score ?? 100) < 50 ? 'text-red-600' : 'text-[#182840]'
                                  }`}
                                >
                                  {renderCellText(g)}
                                </span>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* DESKTOP TABLE (>= 768px, unchanged) */}
                  <div className="hidden md:block">
                  <CardHeader className="bg-[#F7F9FC] py-3.5 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm">
                        {subjTitle}
                      </CardTitle>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {s.teacherName} · {s.subject.credits} кр. · {s.academicYear} ({s.semester} сем.)
                        {s.studyPeriodLabel ? ` · График: ${s.studyPeriodLabel}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">РК1: {s.summary.pk1 ?? '—'}</Badge>
                      <Badge variant="outline">РК2: {s.summary.pk2 ?? '—'}</Badge>
                      <Badge variant={s.summary.admittedToExam ? 'secondary' : 'destructive'}>
                        РД: {s.summary.rd ?? '—'}
                      </Badge>
                      <Badge variant="default">
                        Итог: {s.summary.finalScore ?? '—'} ({s.summary.letter ?? '—'})
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 overflow-x-auto">
                    {(() => {
                      return (
                    <table className="w-full text-xs text-center border-collapse">
                      <thead>
                        <tr className="bg-[#F7F9FC] text-slate-500 border-b border-slate-200">
                          {stSlots.map((slot) => (
                            <th
                              key={slot.slotIndex}
                              className={`px-2 py-2 font-semibold min-w-[46px] ${
                                slot.date && slot.date === todayIso ? 'bg-[#FDF2EA] text-[#C25314]' : ''
                              }`}
                            >
                              <div className="leading-tight tabular-nums">{slot.label}</div>
                              {slot.weekdayShort && (
                                <div className="text-[10px] font-normal text-slate-400">
                                  {slot.weekdayShort}
                                </div>
                              )}
                            </th>
                          ))}
                          <th className="px-2.5 py-2 font-bold bg-[#EEF2F7] text-[#182840]">РК1</th>
                          <th className="px-2.5 py-2 font-bold bg-[#EEF2F7] text-[#182840]">РК2</th>
                          <th className="px-2.5 py-2 font-bold bg-[#EEF2F7] text-[#182840]">РД</th>
                          <th className="px-2.5 py-2 font-bold bg-[#EEF2F7] text-[#182840]">Экз.</th>
                          <th className="px-2.5 py-2 font-bold bg-[#EEF2F7] text-[#182840]">Итог</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          {stSlots.map((slot) => {
                            const g = s.grades.find(
                              (x) => x.gradeType === 'CURRENT' && x.weekNumber === slot.slotIndex
                            );
                            const txt = renderCellText(g);
                            const low = g?.score !== null && g?.score !== undefined && g.score < 50;
                            return (
                              <td key={slot.slotIndex} className="px-1.5 py-2.5 font-semibold">
                                {g?.attendance === 'NP' ? (
                                  <span className="rounded bg-[#EBF2FC] px-1.5 py-0.5 text-[11px] font-semibold text-[#2B5EA7]">
                                    н/п
                                  </span>
                                ) : g?.attendance === 'NU' ? (
                                  <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                                    н/у
                                  </span>
                                ) : (
                                  <span className={low ? 'text-red-600 font-bold' : g ? 'text-[#182840]' : 'text-slate-300'}>
                                    {txt}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className={`px-2.5 py-2.5 font-bold bg-[#F7F9FC] ${s.summary.pk1 !== null && s.summary.pk1 < 50 ? 'text-red-600' : 'text-[#182840]'}`}>
                            {s.summary.pk1 ?? '—'}
                          </td>
                          <td className={`px-2.5 py-2.5 font-bold bg-[#F7F9FC] ${s.summary.pk2 !== null && s.summary.pk2 < 50 ? 'text-red-600' : 'text-[#182840]'}`}>
                            {s.summary.pk2 ?? '—'}
                          </td>
                          <td className={`px-2.5 py-2.5 font-bold bg-[#F7F9FC] ${s.summary.rd !== null && !s.summary.admittedToExam ? 'text-red-600' : 'text-[#182840]'}`}>
                            {s.summary.rd ?? '—'}
                          </td>
                          <td className="px-2.5 py-2.5 font-bold bg-[#F7F9FC] text-[#182840]">
                            {s.summary.admittedToExam ? (s.summary.exam ?? '—') : 'н/д'}
                          </td>
                          <td className="px-2.5 py-2.5 font-extrabold bg-[#F7F9FC] text-[#182840]">
                            {s.summary.finalScore !== null
                              ? `${s.summary.finalScore} (${s.summary.letter})`
                              : '—'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                      );
                    })()}
                  </CardContent>
                  </div>
                </Card>
                );
              })
            )}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {studentStreams.map((s) => {
              const stSlots = s.lessonDates && s.lessonDates.length > 0 ? s.lessonDates : fallbackDates;
              const points = stSlots
                .map((slot) => {
                  const g = s.grades.find(
                    (x) => x.gradeType === 'CURRENT' && x.weekNumber === slot.slotIndex
                  );
                  const val =
                    g?.attendance === 'NU'
                      ? 0
                      : g?.attendance === 'NP'
                      ? null
                      : g?.score ?? null;
                  return { idx: slot.slotIndex, label: slot.label, val };
                })
                .filter((p): p is { idx: number; label: string; val: number } => p.val !== null);

              const width = 460;
              const height = 180;
              const pad = 28;
              const denom = Math.max(1, stSlots.length - 1);
              const coords = points.map((p) => {
                const x = pad + ((p.idx - 1) / denom) * (width - pad * 2);
                const y = height - pad - (p.val / 100) * (height - pad * 2);
                return { ...p, x, y };
              });
              const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');

              return (
                <Card key={s.id}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">
                      {cleanSubjectDisplayName(pickLocalized(s.subject, locale))}
                    </CardTitle>
                    <p className="text-xs text-slate-500">
                      Динамика оценок по датам · Итог: {s.summary.finalScore ?? '—'}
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
                        className="w-full h-44 bg-[#F7F9FC] rounded-lg border border-slate-200"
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
                                stroke={mark === 50 ? '#D95B16' : '#E2E8F0'}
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
                            stroke="#182840"
                            strokeWidth="2.5"
                            points={polyline}
                          />
                        )}
                        {coords.map((c) => (
                          <g key={c.idx}>
                            <circle cx={c.x} cy={c.y} r="4" fill="#D95B16" stroke="#FFF" strokeWidth="1.5" />
                            <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#182840">
                              {c.val}
                            </text>
                            <text x={c.x} y={height - 8} textAnchor="middle" fontSize="9" fill="#64748B">
                              {c.label}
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
        /* Staff Electronic Journal Unified Card — Exact Match to Screenshot 3 */
        <Card className="overflow-hidden border-slate-200/90">
          {/* Top Toolbar inside Card: 1) Clean Subject (no codes) -> 2) Group selector */}
          <div className="p-4 border-b border-slate-100 space-y-3.5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex-1 min-w-0 space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
                  1. Выберите предмет ({subjectBuckets.length})
                </label>
                {subjectBuckets.length <= 8 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {subjectBuckets.map((b) => {
                      const isActive = b.subjectName === activeSubjectName;
                      return (
                        <button
                          key={b.subjectName}
                          type="button"
                          onClick={() => handleSelectSubject(b.subjectName)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition text-left ${
                            isActive
                              ? 'border-[#182840] bg-[#182840] text-white shadow-xs'
                              : 'border-slate-200 bg-white text-[#182840] hover:bg-slate-50'
                          }`}
                        >
                          {b.subjectName}
                          <span
                            className={`ml-1.5 text-[10px] font-medium ${
                              isActive ? 'text-slate-300' : 'text-slate-400'
                            }`}
                          >
                            ({b.streams.length})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <SearchableSelect
                    value={activeSubjectName}
                    onChange={handleSelectSubject}
                    options={subjectBuckets.map((b) => ({
                      value: b.subjectName,
                      label: b.subjectName,
                      group: categorizeSubjectName(b.subjectName),
                      badge: `${b.streams.length} гр.`,
                      keywords: b.streams.map((s) => `${s.group.name} ${s.teacher.fullName}`).join(' '),
                    }))}
                    groupOrder={SUBJECT_GROUP_ORDER}
                    placeholder="Выберите предмет..."
                    searchPlaceholder="Поиск предмета, модуля, группы или преподавателя..."
                    className="w-full max-w-xl"
                    buttonClassName="h-9 text-xs"
                  />
                )}
              </div>

              {activeStream && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canEdit && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void triggerStreamAction('AUTO_CALC_PK')}
                      >
                        Авторасчёт РК1/РК2
                      </Button>

                      <div ref={closeMenuRef} className="relative">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setCloseMenuOpen((v) => !v)}
                        >
                          Закрыть ведомость…
                          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                        </Button>

                        {closeMenuOpen && (
                          <div className="absolute right-0 top-9 z-30 w-52 rounded-lg border border-slate-200 bg-white shadow-lg py-1">
                            <button
                              type="button"
                              disabled={activeStream.pk1Closed}
                              onClick={() => void triggerStreamAction('CLOSE_PERIOD', 'PK1')}
                              className="w-full px-3 py-2 text-left text-xs font-medium text-[#182840] hover:bg-[#F7F9FC] disabled:opacity-45 flex items-center justify-between"
                            >
                              <span>Закрыть РК1</span>
                              {activeStream.pk1Closed && <Lock className="h-3 w-3 text-slate-400" />}
                            </button>
                            <button
                              type="button"
                              disabled={activeStream.pk2Closed}
                              onClick={() => void triggerStreamAction('CLOSE_PERIOD', 'PK2')}
                              className="w-full px-3 py-2 text-left text-xs font-medium text-[#182840] hover:bg-[#F7F9FC] disabled:opacity-45 flex items-center justify-between"
                            >
                              <span>Закрыть РК2</span>
                              {activeStream.pk2Closed && <Lock className="h-3 w-3 text-slate-400" />}
                            </button>
                            <button
                              type="button"
                              disabled={activeStream.examClosed}
                              onClick={() => void triggerStreamAction('CLOSE_PERIOD', 'EXAM')}
                              className="w-full px-3 py-2 text-left text-xs font-medium text-[#182840] hover:bg-[#F7F9FC] disabled:opacity-45 flex items-center justify-between"
                            >
                              <span>Закрыть экзамен</span>
                              {activeStream.examClosed && <Lock className="h-3 w-3 text-slate-400" />}
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={`/api/reports/statement?streamId=${activeStream.id}&format=pdf`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Печать PDF
                    </a>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={`/api/reports/statement?streamId=${activeStream.id}&format=xlsx`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Экспорт XLSX
                    </a>
                  </Button>
                  <Button size="sm" className="bg-[#EA580C] hover:bg-[#DC4E06] text-white" asChild>
                    <a href="/statements">Ведомости (образцы)</a>
                  </Button>
                </div>
              )}
            </div>

            {activeSubjectGroups.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
                  2. Выберите группу по предмету «{activeSubjectName}» ({activeSubjectGroups.length})
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {activeSubjectGroups.map((st) => {
                    const isSelected = activeStream?.id === st.id;
                    const sameGroupCount = activeSubjectGroups.filter(
                      (x) => x.group.name === st.group.name
                    ).length;
                    const teacherSurname = (st.teacher?.fullName || '').split(/\s+/)[0] || '';
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStreamId(st.id)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition inline-flex items-center gap-1.5 ${
                          isSelected
                            ? 'border-[#EA580C] bg-[#FFF5F0] text-[#C2410C] ring-1 ring-[#EA580C]/40'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{st.group.name}</span>
                        {st.subgroup && st.subgroup > 0 ? (
                          <span
                            className={`rounded px-1 py-0.2 text-[10px] font-bold ${
                              isSelected
                                ? 'bg-[#EA580C]/15 text-[#C2410C]'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {st.subgroup} подгр.
                          </span>
                        ) : null}
                        {sameGroupCount > 1 && teacherSurname ? (
                          <span className="text-[10px] font-normal opacity-75">
                            ({teacherSurname})
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Crisp Inline Legend Strip + Per-Group Study Graph Window */}
          <div className="px-4 py-2.5 bg-[#FAFBFD] border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="rounded bg-[#EBF2FC] px-1.5 py-0.5 font-semibold text-[#2B5EA7]">
                  н/п
                </span>
                уважительный пропуск (по справке)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-700">
                  н/у
                </span>
                неуважительный пропуск
              </span>
              <span>
                <strong className="text-red-600">красным</strong> — ниже 50 баллов
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {studyPeriodLabel && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF2EA] border border-[#EA580C]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#C25314]">
                  График обучения {activeStream?.group.name}: {studyPeriodLabel} ({displaySlots.length} зан.)
                </span>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setExcelMode((v) => !v)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-bold transition ${
                    excelMode
                      ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                      : 'border-slate-300 bg-white text-[#1B2A41]'
                  }`}
                >
                  {excelMode ? 'Режим Excel (вкл.)' : 'Включить режим Excel'}
                </button>
              )}
            </div>
          </div>

          {canEdit && excelMode ? (
            <div className="p-3">
              {(() => {
                type JournalGridRow = StaffRow & { id: string };
                const gridRows: JournalGridRow[] = staffRows.map((r) => ({
                  ...r,
                  id: r.studentId,
                }));

                const getCellDisplayValue = (
                  row: JournalGridRow,
                  colKey: string,
                  gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM',
                  weekNumber?: number
                ): string => {
                  const pend = pendingJournalCells[`${row.id}:${colKey}`];
                  if (pend !== undefined) return pend.rawValue;
                  const cell =
                    gradeType === 'CURRENT'
                      ? row.grades.find(
                          (g) => g.gradeType === 'CURRENT' && g.weekNumber === weekNumber
                        )
                      : row.grades.find((g) => g.gradeType === gradeType);
                  if (!cell) return '';
                  if (cell.attendance === 'NP') return 'н/п';
                  if (cell.attendance === 'NU') return 'н/у';
                  return cell.score !== null ? String(cell.score) : '';
                };

                const jCols: Array<ExcelGridColumn<JournalGridRow>> = [
                  {
                    key: '_student',
                    label: 'Студент',
                    ariaLabel: 'Студент',
                    widthClass: 'min-w-[205px]',
                    stickyLeft: true,
                    stickyLeftClass: 'left-0',
                    editable: false,
                    getValue: (r) => r.fullName,
                    renderDisplay: (r, idx) => (
                      <div>
                        <div className="font-semibold text-[#182840] leading-snug">
                          {idx + 1}. {r.fullName}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          ИИН {r.iin} · Пг. {r.subgroup}
                        </div>
                      </div>
                    ),
                  },
                  ...displaySlots.map((slot) => {
                    const colKey = `slot_${slot.slotIndex}`;
                    const isToday = Boolean(slot.date && slot.date === todayIso);
                    return {
                      key: colKey,
                      label: (
                        <div className="leading-tight tabular-nums">
                          <div>{slot.label}</div>
                          {slot.weekdayShort && (
                            <div className={`text-[9px] font-normal ${isToday ? 'text-amber-300 font-bold' : 'text-slate-300'}`}>
                              {slot.weekdayShort}
                            </div>
                          )}
                        </div>
                      ),
                      ariaLabel: slot.date ? `${slot.label} (${slot.weekdayShort})` : slot.label,
                      align: 'center' as const,
                      widthClass: 'min-w-[52px]',
                      editable: true,
                      validation: {
                        min: 0,
                        max: 100,
                        allowDecimal: true,
                        allowedTextValues: ['н/у', 'н/п', 'ну', 'нп', 'Н', 'Б', 'У'],
                        rangeErrorMessage: 'Оценка от 0 до 100 или н/у, н/п',
                      },
                      getValue: (r: JournalGridRow) =>
                        getCellDisplayValue(r, colKey, 'CURRENT', slot.slotIndex),
                      renderDisplay: (r: JournalGridRow) => {
                        const v = getCellDisplayValue(r, colKey, 'CURRENT', slot.slotIndex);
                        if (v === 'н/п' || v === 'нп') {
                          return (
                            <span className="rounded bg-[#EBF2FC] px-1.5 py-0.5 text-[11px] font-semibold text-[#2B5EA7]">
                              н/п
                            </span>
                          );
                        }
                        if (v === 'н/у' || v === 'ну') {
                          return (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                              н/у
                            </span>
                          );
                        }
                        const num = v !== '' ? Number(v.replace(',', '.')) : null;
                        return (
                          <span
                            className={`tabular-nums ${
                              num !== null && num < 50
                                ? 'text-red-600 font-bold'
                                : v
                                ? 'text-[#182840] font-semibold'
                                : 'text-slate-300'
                            }`}
                          >
                            {v || '—'}
                          </span>
                        );
                      },
                    };
                  }),
                  {
                    key: 'pk1',
                    label: 'РК1',
                    ariaLabel: 'РК1',
                    align: 'center',
                    widthClass: 'w-14',
                    editable: true,
                    validation: { min: 0, max: 100, allowDecimal: true, rangeErrorMessage: 'Оценка от 0 до 100' },
                    getValue: (r) => getCellDisplayValue(r, 'pk1', 'PK1'),
                  },
                  {
                    key: 'pk2',
                    label: 'РК2',
                    ariaLabel: 'РК2',
                    align: 'center',
                    widthClass: 'w-14',
                    editable: true,
                    validation: { min: 0, max: 100, allowDecimal: true, rangeErrorMessage: 'Оценка от 0 до 100' },
                    getValue: (r) => getCellDisplayValue(r, 'pk2', 'PK2'),
                  },
                  {
                    key: '_rd',
                    label: 'РД',
                    ariaLabel: 'Рейтинг допуска',
                    align: 'center',
                    widthClass: 'w-16',
                    editable: false,
                    getValue: (r) => (r.summary.rd !== null ? String(r.summary.rd) : ''),
                  },
                  {
                    key: 'exam',
                    label: 'Экз.',
                    ariaLabel: 'Экзамен',
                    align: 'center',
                    widthClass: 'w-14',
                    editable: true,
                    validation: { min: 0, max: 100, allowDecimal: true, rangeErrorMessage: 'Оценка от 0 до 100' },
                    getValue: (r) => getCellDisplayValue(r, 'exam', 'EXAM'),
                  },
                  {
                    key: '_final',
                    label: 'Итог',
                    ariaLabel: 'Итог',
                    align: 'center',
                    widthClass: 'w-14',
                    editable: false,
                    getValue: (r) => (r.summary.finalScore !== null ? String(r.summary.finalScore) : ''),
                  },
                  {
                    key: '_letter',
                    label: 'Оценка',
                    ariaLabel: 'Буквенная оценка',
                    align: 'center',
                    widthClass: 'w-14',
                    editable: false,
                    getValue: (r) => r.summary.letter ?? '',
                  },
                ];

                return (
                  <ExcelGrid<JournalGridRow>
                    rows={gridRows}
                    columns={jCols}
                    getRowLabel={(r) => r.fullName}
                    onBatchChange={handleJournalExcelBatch}
                    onSave={() => void saveJournalExcelChanges()}
                    saveStatus={excelSaveStatus}
                    onInvalidCountChange={setJournalInvalidCount}
                    maxHeightClass="max-h-[68vh]"
                    toolbarLeft={
                      <span className="text-[11px] text-slate-500">
                        Вводите <strong>0–100</strong>, <strong>н/у</strong> или <strong>н/п</strong> · тяните квадратик или вставляйте из Excel
                      </span>
                    }
                  />
                );
              })()}
            </div>
          ) : (
          <div ref={tableScrollRef} className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#FAFBFD] text-slate-500 border-b border-slate-200/80">
                  <th className="sticky left-0 z-10 bg-[#FAFBFD] px-4 py-3 text-left font-semibold min-w-[205px] border-r border-slate-100">
                    Студент
                  </th>
                  {displaySlots.map((slot) => {
                    const isToday = Boolean(slot.date && slot.date === todayIso);
                    return (
                      <th
                        key={slot.slotIndex}
                        title={slot.date ? `${slot.label} (${slot.weekdayShort})` : slot.label}
                        className={`px-1.5 py-2 text-center font-semibold min-w-[46px] ${
                          isToday ? 'bg-[#FDF2EA] text-[#C25314]' : ''
                        }`}
                      >
                        <div className="leading-tight tabular-nums">{slot.label}</div>
                        {slot.weekdayShort && (
                          <div
                            className={`text-[10px] font-normal mt-0.5 ${
                              isToday ? 'text-[#EA580C] font-semibold' : 'text-slate-400'
                            }`}
                          >
                            {slot.weekdayShort}
                          </div>
                        )}
                      </th>
                    );
                  })}
                  <th className="px-2.5 py-2.5 text-center font-semibold bg-[#F3F6FA] text-[#182840] min-w-[52px]">
                    РК1
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-semibold bg-[#F3F6FA] text-[#182840] min-w-[52px]">
                    РК2
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-semibold bg-[#F3F6FA] text-[#182840] min-w-[66px]">
                    РД
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-semibold bg-[#F3F6FA] text-[#182840] min-w-[52px]">
                    Экз.
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-semibold bg-[#F3F6FA] text-[#182840] min-w-[56px]">
                    Итог
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-semibold bg-[#F3F6FA] text-[#182840] min-w-[52px]">
                    Оценка
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffRows.map((row, idx) => (
                  <tr key={row.studentId} className="hover:bg-slate-50/70 transition-colors">
                    <td className="sticky left-0 z-10 bg-white px-4 py-3 border-r border-slate-100">
                      <div className="font-semibold text-[#182840] leading-snug">
                        {idx + 1}. {row.fullName}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                        ИИН {row.iin} · Пг. {row.subgroup}
                      </div>
                    </td>

                    {displaySlots.map((slot) => {
                      const w = slot.slotIndex;
                      const cell = row.grades.find(
                        (g) => g.gradeType === 'CURRENT' && g.weekNumber === w
                      );
                      const locked = cell?.lockStatus.locked ?? false;
                      const isLow =
                        cell?.attendance === 'PRESENT' &&
                        cell?.score !== null &&
                        cell.score < 50;
                      const isToday = Boolean(slot.date && slot.date === todayIso);
                      return (
                        <td
                          key={w}
                          className={`p-0.5 text-center ${isToday ? 'bg-[#FDF2EA]/35' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              openCellModal(
                                row.studentId,
                                row.fullName,
                                w,
                                'CURRENT',
                                cell,
                                slot.date ? `${slot.label} (${slot.weekdayShort})` : slot.label
                              )
                            }
                            title={
                              locked
                                ? 'Заблокировано (Grade-Lock) — нажмите для заявки'
                                : `Ввести оценку за ${slot.label}${slot.weekdayShort ? ` (${slot.weekdayShort})` : ''}`
                            }
                            className="relative w-full h-9 rounded transition hover:bg-slate-100 flex items-center justify-center font-semibold"
                          >
                            {cell?.attendance === 'NP' ? (
                              <span className="rounded bg-[#EBF2FC] px-1.5 py-0.5 text-[11px] font-semibold text-[#2B5EA7]">
                                н/п
                              </span>
                            ) : cell?.attendance === 'NU' ? (
                              <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                                н/у
                              </span>
                            ) : (
                              <span
                                className={
                                  isLow
                                    ? 'text-red-600 font-bold'
                                    : cell
                                    ? 'text-[#182840]'
                                    : 'text-slate-300 font-normal'
                                }
                              >
                                {renderCellText(cell)}
                              </span>
                            )}
                            {locked && (
                              <span
                                className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-amber-400"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </td>
                      );
                    })}

                    {/* PK1 */}
                    {(() => {
                      const pk1Cell = row.grades.find((g) => g.gradeType === 'PK1');
                      const low = row.summary.pk1 !== null && row.summary.pk1 < 50;
                      return (
                        <td className="bg-[#FAFBFD] p-0.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              openCellModal(row.studentId, row.fullName, 7, 'PK1', pk1Cell)
                            }
                            className={`relative w-full h-9 rounded font-bold hover:bg-slate-200/60 flex items-center justify-center ${
                              low ? 'text-red-600' : 'text-[#182840]'
                            }`}
                          >
                            {row.summary.pk1 ?? '—'}
                          </button>
                        </td>
                      );
                    })()}

                    {/* PK2 */}
                    {(() => {
                      const pk2Cell = row.grades.find((g) => g.gradeType === 'PK2');
                      const low = row.summary.pk2 !== null && row.summary.pk2 < 50;
                      return (
                        <td className="bg-[#FAFBFD] p-0.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              openCellModal(row.studentId, row.fullName, 15, 'PK2', pk2Cell)
                            }
                            className={`relative w-full h-9 rounded font-bold hover:bg-slate-200/60 flex items-center justify-center ${
                              low ? 'text-red-600' : 'text-[#182840]'
                            }`}
                          >
                            {row.summary.pk2 ?? '—'}
                          </button>
                        </td>
                      );
                    })()}

                    {/* RD */}
                    <td className="bg-[#FAFBFD] text-center px-1.5 py-2">
                      <span
                        className={`font-bold ${
                          row.summary.rd !== null && !row.summary.admittedToExam
                            ? 'text-red-600'
                            : 'text-[#182840]'
                        }`}
                      >
                        {row.summary.rd ?? '—'}
                      </span>
                      {row.summary.rd !== null && !row.summary.admittedToExam && (
                        <span className="block text-[9px] font-semibold text-red-600 leading-tight mt-0.5">
                          не допущен
                        </span>
                      )}
                    </td>

                    {/* Exam */}
                    {(() => {
                      const examCell = row.grades.find((g) => g.gradeType === 'EXAM');
                      const low =
                        row.summary.admittedToExam &&
                        row.summary.exam !== null &&
                        row.summary.exam < 50;
                      return (
                        <td className="bg-[#FAFBFD] p-0.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              openCellModal(row.studentId, row.fullName, 16, 'EXAM', examCell)
                            }
                            className={`relative w-full h-9 rounded font-semibold hover:bg-slate-200/60 flex items-center justify-center ${
                              low ? 'text-red-600 font-bold' : 'text-[#182840]'
                            }`}
                          >
                            {row.summary.admittedToExam
                              ? row.summary.exam ?? '—'
                              : 'н/д'}
                          </button>
                        </td>
                      );
                    })()}

                    {/* Final */}
                    <td className="bg-[#FAFBFD] text-center font-bold px-2">
                      <span
                        className={
                          row.summary.finalScore !== null && row.summary.finalScore < 50
                            ? 'text-red-600'
                            : 'text-[#182840]'
                        }
                      >
                        {row.summary.finalScore !== null
                          ? String(row.summary.finalScore).replace('.', ',')
                          : '—'}
                      </span>
                    </td>

                    {/* Letter Grade */}
                    <td className="bg-[#FAFBFD] text-center font-bold px-2">
                      <span
                        className={
                          row.summary.letter === 'F' || row.summary.letter === 'FX'
                            ? 'text-red-600'
                            : 'text-[#182840]'
                        }
                      >
                        {row.summary.letter ?? '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </Card>
      )}

      {/* Cell Editor / Grade-Lock Unlock Request Modal */}
      <Dialog open={Boolean(editingCell)} onOpenChange={(o) => !o && setEditingCell(null)}>
        <DialogContent
          className="max-w-md"
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              {editingCell?.existing?.lockStatus.locked ? (
                <>
                  <LockOpen className="h-4 w-4 text-[#D95B16]" />
                  {dict.journal.requestUnlock}
                </>
              ) : (
                'Выставление оценки / посещаемости'
              )}
            </DialogTitle>
          </DialogHeader>

          {editingCell && (
            <form onSubmit={saveGradeCell} className="space-y-4">
              <div className="rounded-lg bg-[#F7F9FC] border border-slate-200 p-3 text-xs space-y-1">
                <p className="font-bold text-[#182840]">{editingCell.studentName}</p>
                <p className="text-slate-500">
                  Тип:{' '}
                  <strong>
                    {editingCell.gradeType === 'CURRENT'
                      ? 'Текущая оценка'
                      : editingCell.gradeType}
                  </strong>{' '}
                  ·{' '}
                  {editingCell.dateLabel ? (
                    <>
                      Дата занятия: <strong>{editingCell.dateLabel}</strong>
                    </>
                  ) : (
                    <>
                      Занятие <strong>№ {editingCell.weekNumber}</strong>
                    </>
                  )}
                </p>
                {editingCell.existing?.lockStatus.locked && (
                  <p className="flex items-center gap-1 font-semibold text-amber-800 pt-1">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {editingCell.existing.lockStatus.reason}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#182840]">Посещаемость</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'PRESENT', label: 'Балл (0–100)' },
                      { key: 'NU', label: 'н/у (неуваж.)' },
                      { key: 'NP', label: 'н/п (справка)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setAttendanceInput(opt.key)}
                      className={`rounded-md border px-2 py-2 text-xs font-semibold transition ${
                        attendanceInput === opt.key
                          ? 'border-[#182840] bg-[#EEF2F7] text-[#182840]'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {attendanceInput === 'PRESENT' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#182840]">
                    {dict.journal.newScore}
                  </label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={scoreInput}
                    onChange={(e) => setScoreInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
                    }}
                    placeholder="Например, 92"
                    autoFocus
                    required
                  />
                </div>
              )}

              {editingCell.existing?.lockStatus.locked && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      {dict.journal.documentRef}
                    </label>
                    <Input
                      value={documentRef}
                      onChange={(e) => setDocumentRef(e.target.value)}
                      placeholder="СЗ-125/2026 или Справка №442"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      {dict.journal.unlockReason}
                    </label>
                    <Input
                      value={unlockReason}
                      onChange={(e) => setUnlockReason(e.target.value)}
                      placeholder="Причина корректировки оценки..."
                      required
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-1">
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
