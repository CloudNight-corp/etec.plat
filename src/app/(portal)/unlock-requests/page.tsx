'use client';

import {
  CheckCircle2,
  History,
  Lock,
  LockOpen,
  Plus,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cleanSubjectDisplayName, labelGradeType } from '@/lib/labels';

interface UnlockRequestItem {
  id: string;
  oldScore: number | null;
  newScore: number | null;
  oldAttendance: string | null;
  newAttendance: string | null;
  reason: string;
  documentRef: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewComment: string | null;
  createdAt: string;
  lessonDateLabel?: string | null;
  teacher: { fullName: string };
  reviewer: { fullName: string } | null;
  grade: {
    weekNumber: number;
    gradeType: string;
    student: {
      user: { fullName: string; iin: string };
      group: { name: string };
    };
    stream: {
      subject: { nameRu: string };
    };
  };
}

interface AuditEntry {
  id: string;
  action: string;
  oldValueJson: { score?: number | null; attendance?: string | null } | null;
  newValueJson: { score?: number | null; attendance?: string | null } | null;
  reason: string | null;
  documentRef: string | null;
  createdAt: string;
  actor: { fullName: string };
  approver: { fullName: string } | null;
}

interface JournalStreamOption {
  id: string;
  subgroup: number;
  subject: { id: string; code: string; nameRu: string };
  group: { id: string; name: string };
  teacher?: { id: string; fullName: string };
}

interface LessonDateSlot {
  slotIndex: number;
  isoDate: string;
  label: string;
  weekdayShort: string;
}

interface JournalStudentRow {
  studentId: string;
  fullName: string;
  iin: string;
  subgroup: number;
  grades: Array<{
    id: string;
    weekNumber: number;
    gradeType: 'CURRENT' | 'PK1' | 'PK2' | 'EXAM';
    score: number | null;
    attendance: 'PRESENT' | 'NU' | 'NP';
    lockStatus?: { locked: boolean; reason?: string };
  }>;
}

function formatGradeValue(score: number | null | undefined, attendance: string | null | undefined): string {
  if (attendance === 'NU') return 'н/у';
  if (attendance === 'NP') return 'н/п';
  if (score !== null && score !== undefined) return `${score} б.`;
  return 'нет оценки';
}

export default function UnlockRequestsPage() {
  const [requests, setRequests] = React.useState<UnlockRequestItem[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditEntry[]>([]);
  const [role, setRole] = React.useState<string>('');
  const [userId, setUserId] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // Create-request modal state
  const [showForm, setShowForm] = React.useState(false);
  const [academicYear, setAcademicYear] = React.useState('2026-2027');
  const [semester, setSemester] = React.useState(1);
  const [streams, setStreams] = React.useState<JournalStreamOption[]>([]);
  const [loadingStreams, setLoadingStreams] = React.useState(false);
  const [selectedSubjectName, setSelectedSubjectName] = React.useState('');
  const [selectedStreamId, setSelectedStreamId] = React.useState('');
  const [lessonDates, setLessonDates] = React.useState<LessonDateSlot[]>([]);
  const [studyPeriodLabel, setStudyPeriodLabel] = React.useState('');
  const [students, setStudents] = React.useState<JournalStudentRow[]>([]);
  const [loadingStreamDetail, setLoadingStreamDetail] = React.useState(false);

  const [selectedStudentId, setSelectedStudentId] = React.useState('');
  const [gradeType, setGradeType] = React.useState<'CURRENT' | 'PK1' | 'PK2' | 'EXAM'>('CURRENT');
  const [selectedSlot, setSelectedSlot] = React.useState<number>(1);
  const [newAttendance, setNewAttendance] = React.useState<'PRESENT' | 'NU' | 'NP'>('PRESENT');
  const [newScore, setNewScore] = React.useState<string>('');
  const [documentRef, setDocumentRef] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState('');

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, reqRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/unlock-requests', { cache: 'no-store' }),
      ]);
      if (meRes.ok) {
        const me = await meRes.json();
        setRole(me.user?.role || '');
        setUserId(me.user?.id || '');
      }
      if (reqRes.ok) {
        const data = await reqRes.json();
        setRequests(data.requests || []);
        setAuditLogs(data.auditLogs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  // Load teacher's streams when modal opens or academicYear/semester changes
  const loadStreams = React.useCallback(async (year: string, sem: number) => {
    setLoadingStreams(true);
    setFormError('');
    try {
      const res = await fetch(
        `/api/journal?academicYear=${encodeURIComponent(year)}&semester=${sem}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        setStreams([]);
        return;
      }
      const j = await res.json();
      const rawList: JournalStreamOption[] = j.streams || [];
      const list =
        role === 'DISPATCHER' || role === 'CURATOR'
          ? rawList.filter((s) => !userId || s.teacher?.id === userId)
          : rawList;
      setStreams(list);
      if (list.length > 0) {
        const firstSubj = cleanSubjectDisplayName(list[0].subject.nameRu);
        setSelectedSubjectName(firstSubj);
        setSelectedStreamId(list[0].id);
      } else {
        setSelectedSubjectName('');
        setSelectedStreamId('');
        setStudents([]);
        setLessonDates([]);
      }
    } finally {
      setLoadingStreams(false);
    }
  }, [role, userId]);

  React.useEffect(() => {
    if (showForm) {
      void loadStreams(academicYear, semester);
    }
  }, [showForm, academicYear, semester, loadStreams]);

  // Load students & lessonDates whenever selectedStreamId changes
  React.useEffect(() => {
    if (!showForm || !selectedStreamId) return;
    let cancelled = false;
    (async () => {
      setLoadingStreamDetail(true);
      try {
        const res = await fetch(
          `/api/journal?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}&streamId=${encodeURIComponent(selectedStreamId)}`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const j = await res.json();
        if (cancelled) return;
        const rows: JournalStudentRow[] = j.rows || [];
        const slots: LessonDateSlot[] = j.lessonDates || [];
        setStudents(rows);
        setLessonDates(slots);
        setStudyPeriodLabel(j.studyPeriodLabel || '');
        setSelectedStudentId(rows[0]?.studentId || '');
        setSelectedSlot(slots[0]?.slotIndex || 1);
      } finally {
        if (!cancelled) setLoadingStreamDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showForm, selectedStreamId, academicYear, semester]);

  // Subject list (clean names, deduplicated) & filtered group streams
  const subjectNames = React.useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of streams) {
      const clean = cleanSubjectDisplayName(s.subject.nameRu);
      if (!seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  }, [streams]);

  const streamsForSubject = React.useMemo(
    () =>
      streams.filter((s) => cleanSubjectDisplayName(s.subject.nameRu) === selectedSubjectName),
    [streams, selectedSubjectName]
  );

  const activeStudent = React.useMemo(
    () => students.find((s) => s.studentId === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const resolvedWeekNumber =
    gradeType === 'PK1'
      ? 7
      : gradeType === 'PK2'
      ? 15
      : gradeType === 'EXAM'
      ? 16
      : selectedSlot;

  const existingGradeForSelection = React.useMemo(() => {
    if (!activeStudent) return null;
    if (gradeType === 'CURRENT') {
      return (
        activeStudent.grades.find(
          (g) => g.gradeType === 'CURRENT' && g.weekNumber === selectedSlot
        ) || null
      );
    }
    return activeStudent.grades.find((g) => g.gradeType === gradeType) || null;
  }, [activeStudent, gradeType, selectedSlot]);

  function handleSubjectChange(nextSubj: string) {
    setSelectedSubjectName(nextSubj);
    const matching = streams.filter(
      (s) => cleanSubjectDisplayName(s.subject.nameRu) === nextSubj
    );
    if (matching[0]) {
      setSelectedStreamId(matching[0].id);
    }
  }

  function openCreateModal() {
    setFormError('');
    setNotice('');
    setError('');
    setGradeType('CURRENT');
    setNewAttendance('PRESENT');
    setNewScore('');
    setDocumentRef('');
    setReason('');
    setShowForm(true);
  }

  async function submitNewRequest(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    if (!selectedStreamId || !selectedStudentId) {
      setFormError('Выберите предмет, группу и студента.');
      return;
    }

    const numericScore =
      newAttendance === 'PRESENT'
        ? newScore.trim() === ''
          ? NaN
          : Number(newScore)
        : null;

    if (
      newAttendance === 'PRESENT' &&
      (Number.isNaN(numericScore) || numericScore === null || numericScore < 0 || numericScore > 100)
    ) {
      setFormError('Укажите новый балл от 0 до 100 или выберите отметку посещаемости (н/у, н/п).');
      return;
    }

    if (documentRef.trim().length < 2) {
      setFormError('Укажите документ-основание (например, Служебная записка №12 или Медсправка).');
      return;
    }

    if (reason.trim().length < 5) {
      setFormError('Опишите причину разблокировки (минимум 5 символов).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = existingGradeForSelection
        ? {
            gradeId: existingGradeForSelection.id,
            newScore: numericScore,
            newAttendance,
            documentRef: documentRef.trim(),
            reason: reason.trim(),
          }
        : {
            streamId: selectedStreamId,
            studentId: selectedStudentId,
            gradeType,
            weekNumber: resolvedWeekNumber,
            newScore: numericScore,
            newAttendance,
            documentRef: documentRef.trim(),
            reason: reason.trim(),
          };

      const res = await fetch('/api/unlock-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) {
        setFormError(j.error || 'Не удалось отправить заявку');
        return;
      }
      setShowForm(false);
      setNotice('Заявка на разблокировку отправлена заведующему отделением.');
      await loadData();
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(id: string, decision: 'APPROVED' | 'REJECTED') {
    setError('');
    setNotice('');
    const res = await fetch('/api/unlock-requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, decision }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error || 'Ошибка обработки заявки');
      return;
    }
    setNotice(
      decision === 'APPROVED'
        ? 'Заявка одобрена — оценка обновлена и зафиксирована в журнале аудита.'
        : 'Заявка отклонена.'
    );
    await loadData();
  }

  const canReview = role === 'DEPT_HEAD' || role === 'ADMIN';
  const canCreate = ['TEACHER', 'CURATOR', 'DISPATCHER', 'DEPT_HEAD', 'ADMIN'].includes(role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <LockOpen className="h-6 w-6 text-etec-600" />
            Заявки на разблокировку закрытых оценок (Grade-Lock)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Корректировка заблокированной оценки выполняется только после подтверждения заведующим отделением с записью в журнал аудита.
          </p>
        </div>

        {canCreate && (
          <Button
            onClick={openCreateModal}
            className="bg-etec-600 hover:bg-etec-700 text-white shrink-0"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            Подать заявку на разблокировку
          </Button>
        )}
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

      {/* Modal: Create Unlock Request */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <LockOpen className="h-5 w-5 text-etec-600" />
                  Новая заявка на разблокировку оценки
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Заявка поступит заведующему отделением на подтверждение
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Закрыть"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={submitNewRequest} className="p-6 space-y-4">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Учебный год
                  </label>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value="2026-2027">2026–2027</option>
                    <option value="2025-2026">2025–2026</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Семестр
                  </label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value={1}>1 семестр</option>
                    <option value={2}>2 семестр</option>
                  </select>
                </div>
              </div>

              {loadingStreams ? (
                <p className="text-sm text-slate-500 py-2">Загрузка ваших дисциплин...</p>
              ) : streams.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                  У вас нет закреплённых учебных потоков за выбранный семестр.
                </div>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Дисциплина (предмет)
                      </label>
                      <select
                        value={selectedSubjectName}
                        onChange={(e) => handleSubjectChange(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-medium"
                      >
                        {subjectNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Группа
                      </label>
                      <select
                        value={selectedStreamId}
                        onChange={(e) => setSelectedStreamId(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-medium"
                      >
                        {streamsForSubject.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.group.name}
                            {st.subgroup > 0 ? ` (П${st.subgroup})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {loadingStreamDetail ? (
                    <p className="text-sm text-slate-500 py-2">
                      Загрузка студентов и дат по графику...
                    </p>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Студент ({students.length})
                        </label>
                        <select
                          value={selectedStudentId}
                          onChange={(e) => setSelectedStudentId(e.target.value)}
                          className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-medium"
                        >
                          {students.map((st, idx) => (
                            <option key={st.studentId} value={st.studentId}>
                              {idx + 1}. {st.fullName} (ИИН: {st.iin})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Вид оценки
                          </label>
                          <select
                            value={gradeType}
                            onChange={(e) =>
                              setGradeType(
                                e.target.value as 'CURRENT' | 'PK1' | 'PK2' | 'EXAM'
                              )
                            }
                            className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-medium"
                          >
                            <option value="CURRENT">Текущая оценка (по дате занятия)</option>
                            <option value="PK1">РК1 (Рубежный контроль 1)</option>
                            <option value="PK2">РК2 (Рубежный контроль 2)</option>
                            <option value="EXAM">Экзамен</option>
                          </select>
                        </div>

                        {gradeType === 'CURRENT' && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Дата занятия {studyPeriodLabel ? `(${studyPeriodLabel})` : ''}
                            </label>
                            <select
                              value={selectedSlot}
                              onChange={(e) => setSelectedSlot(Number(e.target.value))}
                              className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-medium"
                            >
                              {lessonDates.map((slot) => {
                                const cell = activeStudent?.grades.find(
                                  (g) =>
                                    g.gradeType === 'CURRENT' &&
                                    g.weekNumber === slot.slotIndex
                                );
                                const cellDesc = cell
                                  ? `${formatGradeValue(cell.score, cell.attendance)}${cell.lockStatus?.locked ? ' 🔒' : ''}`
                                  : 'нет оценки';
                                return (
                                  <option key={slot.slotIndex} value={slot.slotIndex}>
                                    {slot.label} ({slot.weekdayShort}) — {cellDesc}
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Current cell status summary */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600">
                          Текущее значение в журнале:{' '}
                          <strong className="text-slate-900">
                            {existingGradeForSelection
                              ? formatGradeValue(
                                  existingGradeForSelection.score,
                                  existingGradeForSelection.attendance
                                )
                              : 'нет оценки (пустая ячейка)'}
                          </strong>
                        </span>
                        {existingGradeForSelection?.lockStatus?.locked && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Lock className="h-3 w-3" />
                            Заблокировано
                          </span>
                        )}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Новое значение (посещаемость)
                          </label>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                ['PRESENT', 'Балл'],
                                ['NU', 'н/у'],
                                ['NP', 'н/п'],
                              ] as const
                            ).map(([val, lbl]) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => setNewAttendance(val)}
                                className={`h-10 rounded-lg border text-xs font-bold transition ${
                                  newAttendance === val
                                    ? 'border-etec-600 bg-etec-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>

                        {newAttendance === 'PRESENT' && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Новый балл (0–100)
                            </label>
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              value={newScore}
                              onChange={(e) => setNewScore(e.target.value)}
                              placeholder="Например: 85"
                              required
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Документ-основание
                        </label>
                        <Input
                          value={documentRef}
                          onChange={(e) => setDocumentRef(e.target.value)}
                          placeholder="Например: Служебная записка №14 / Медсправка №203"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Причина разблокировки / корректировки
                        </label>
                        <textarea
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          rows={3}
                          placeholder="Опишите причину изменения или внесения оценки после блокировки..."
                          className="w-full rounded-lg border border-input bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-etec-500"
                          required
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowForm(false)}
                  disabled={submitting}
                >
                  Отмена
                </Button>
                <Button
                  type="submit"
                  className="bg-etec-600 hover:bg-etec-700 text-white"
                  disabled={submitting || streams.length === 0 || students.length === 0}
                >
                  <Send className="h-4 w-4 mr-1.5" />
                  {submitting ? 'Отправка...' : 'Отправить заявку'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-slate-500">
            Загрузка заявок...
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <p className="text-sm text-slate-500">Заявок пока нет.</p>
                {canCreate && (
                  <Button
                    onClick={openCreateModal}
                    variant="outline"
                    className="border-etec-300 text-etec-700 hover:bg-etec-50"
                  >
                    <Plus className="h-4 w-4 mr-1.5" />
                    Подать заявку на разблокировку
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            requests.map((r) => (
              <Card key={r.id} className="border-etec-200">
                <CardContent className="p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          r.status === 'APPROVED'
                            ? 'success'
                            : r.status === 'REJECTED'
                            ? 'destructive'
                            : 'warning'
                        }
                      >
                        {r.status === 'PENDING'
                          ? 'На рассмотрении'
                          : r.status === 'APPROVED'
                          ? 'Одобрено'
                          : 'Отклонено'}
                      </Badge>
                      <span className="text-xs font-bold text-slate-500">
                        Документ: {r.documentRef}
                      </span>
                      <span className="text-xs text-slate-400">
                        {new Date(r.createdAt).toLocaleString('ru-RU')}
                      </span>
                    </div>

                    <p className="text-base font-bold text-slate-900">
                      {r.grade.student.user.fullName} ({r.grade.student.group.name}) —{' '}
                      {cleanSubjectDisplayName(r.grade.stream.subject.nameRu)}
                    </p>
                    <p className="text-xs text-slate-600">
                      Преподаватель: <strong>{r.teacher.fullName}</strong> ·{' '}
                      {r.grade.gradeType === 'CURRENT'
                        ? `Занятие ${r.lessonDateLabel || `#${r.grade.weekNumber}`}`
                        : labelGradeType(r.grade.gradeType)}{' '}
                      · Изменение:{' '}
                      <span className="font-bold text-slate-800">
                        {formatGradeValue(r.oldScore, r.oldAttendance)} →{' '}
                        {formatGradeValue(r.newScore, r.newAttendance)}
                      </span>
                    </p>
                    <p className="text-sm text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                      {r.reason}
                    </p>
                    {r.reviewer && (
                      <p className="text-xs text-slate-500">
                        Проверил: {r.reviewer.fullName}
                      </p>
                    )}
                  </div>

                  {canReview && r.status === 'PENDING' && (
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700"
                        onClick={() => void decide(r.id, 'APPROVED')}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Одобрить
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void decide(r.id, 'REJECTED')}
                      >
                        <XCircle className="h-4 w-4" />
                        Отклонить
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {auditLogs.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-5 w-5 text-etec-600" />
              Журнал аудита изменений оценок (Audit Trail)
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-slate-50 text-left text-slate-600">
                  <th className="p-2.5">Дата</th>
                  <th className="p-2.5">Автор</th>
                  <th className="p-2.5">Подтвердил (Зав. отд.)</th>
                  <th className="p-2.5">Старое → Новое</th>
                  <th className="p-2.5">Документ и причина</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="p-2.5 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('ru-RU')}
                    </td>
                    <td className="p-2.5 font-semibold">{log.actor.fullName}</td>
                    <td className="p-2.5 font-semibold text-emerald-700">
                      {log.approver?.fullName || '—'}
                    </td>
                    <td className="p-2.5 font-bold">
                      {formatGradeValue(log.oldValueJson?.score, log.oldValueJson?.attendance)} →{' '}
                      {formatGradeValue(log.newValueJson?.score, log.newValueJson?.attendance)}
                    </td>
                    <td className="p-2.5">
                      <span className="font-semibold">{log.documentRef}</span>: {log.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
