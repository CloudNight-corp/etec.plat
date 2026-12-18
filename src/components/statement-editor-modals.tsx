'use client';

import {
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface GroupOption {
  id: string;
  name: string;
  course: number;
  specialty?: { code: string; nameRu: string };
  _count?: { students: number };
}

export interface TeacherOption {
  id: string;
  fullName: string;
  role: string;
}

export function shiftAcademicYear(year: string, delta: number): string {
  const m = /^(\d{4})-(\d{4})$/.exec(year);
  if (!m) {
    const base = 2026 + delta;
    return `${base}-${base + 1}`;
  }
  const start = Number(m[1]) + delta;
  return `${start}-${start + 1}`;
}

export function buildAcademicYearOptions(centerYear = 2026): string[] {
  const out: string[] = [];
  for (let y = centerYear - 5; y <= centerYear + 3; y++) {
    out.push(`${y}-${y + 1}`);
  }
  return out;
}

const STUDENT_STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  ACTIVE: { label: 'Обучается', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  ACADEMIC_LEAVE: { label: 'Академ.', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  EXPELLED: { label: 'Отчислен', tone: 'bg-red-50 text-red-700 border-red-200' },
  GRADUATED: { label: 'Выпускник', tone: 'bg-blue-50 text-blue-700 border-blue-200' },
};

// =============================================================================
// 1. ALL GROUPS PICKER MODAL ("Все группы")
// =============================================================================
export function AllGroupsModal({
  open,
  onClose,
  groups,
  selectedGroupId,
  onSelectGroup,
}: {
  open: boolean;
  onClose: () => void;
  groups: GroupOption[];
  selectedGroupId: string;
  onSelectGroup: (groupId: string) => void;
}) {
  const [query, setQuery] = React.useState('');
  const [courseFilter, setCourseFilter] = React.useState<string>('');

  if (!open) return null;

  const filtered = groups.filter((g) => {
    if (courseFilter && String(g.course) !== courseFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      (g.specialty?.nameRu || '').toLowerCase().includes(q) ||
      (g.specialty?.code || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Users className="h-5 w-5 text-etec-600" />
              Все учебные группы колледжа ({groups.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Выберите группу для фильтрации ведомостей или быстрого создания новой ведомости
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-2 bg-slate-50/70">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск группы или специальности..."
              className="pl-9 bg-white h-9 text-sm"
              autoFocus
            />
          </div>
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
          >
            <option value="">Все курсы</option>
            <option value="1">1 курс</option>
            <option value="2">2 курс</option>
            <option value="3">3 курс</option>
            <option value="4">4 курс</option>
          </select>
          {selectedGroupId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onSelectGroup('');
                onClose();
              }}
            >
              Показать все группы
            </Button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid gap-2 sm:grid-cols-2">
          {filtered.map((g) => {
            const active = g.id === selectedGroupId;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  onSelectGroup(g.id);
                  onClose();
                }}
                className={`text-left rounded-xl border p-3 transition ${
                  active
                    ? 'border-etec-600 bg-etec-50/60 ring-1 ring-etec-600'
                    : 'border-slate-200 bg-white hover:border-etec-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-sm text-slate-900">{g.name}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px]">
                      {g.course} курс
                    </Badge>
                    {g._count && (
                      <Badge variant="secondary" className="text-[10px]">
                        {g._count.students} студ.
                      </Badge>
                    )}
                  </div>
                </div>
                {g.specialty && (
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                    {g.specialty.code} {g.specialty.nameRu}
                  </p>
                )}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="col-span-2 py-8 text-center text-sm text-slate-500">
              Группы по запросу не найдены.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// 2. MANUAL / ARCHIVAL STATEMENT CREATOR MODAL
// =============================================================================
export function CreateManualStatementModal({
  open,
  onClose,
  groups,
  teachers,
  defaultAcademicYear,
  defaultGroupId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  groups: GroupOption[];
  teachers: TeacherOption[];
  defaultAcademicYear: string;
  defaultGroupId: string;
  onCreated: (statementId: string) => Promise<void>;
}) {
  const [academicYear, setAcademicYear] = React.useState(defaultAcademicYear || '2026-2027');
  const [semester, setSemester] = React.useState<1 | 2>(1);
  const [type, setType] = React.useState<'CREDIT' | 'EXAM'>('CREDIT');
  const [groupId, setGroupId] = React.useState(defaultGroupId || groups[0]?.id || '');
  const [groupSearch, setGroupSearch] = React.useState('');
  const [subjectName, setSubjectName] = React.useState('');
  const [hoursTotal, setHoursTotal] = React.useState('72');
  const [teacherId, setTeacherId] = React.useState('');
  const [statementNumber, setStatementNumber] = React.useState('');
  const [examDate, setExamDate] = React.useState('');
  const [preloadGroupStudents, setPreloadGroupStudents] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState('');

  React.useEffect(() => {
    if (open) {
      setAcademicYear(
        defaultAcademicYear && defaultAcademicYear !== 'ALL'
          ? defaultAcademicYear
          : '2026-2027'
      );
      setGroupId(defaultGroupId || groups[0]?.id || '');
      setGroupSearch('');
      setSubjectName('');
      setStatementNumber('');
      setExamDate('');
      setFormError('');
      setPreloadGroupStudents(true);
    }
  }, [open, defaultAcademicYear, defaultGroupId, groups]);

  if (!open) return null;

  const filteredGroups = groups.filter((g) => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return true;
    return g.name.toLowerCase().includes(q) || String(g.course).includes(q);
  });

  const yearOptions = Array.from(
    new Set([...buildAcademicYearOptions(2026), academicYear])
  ).sort();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!groupId) {
      setFormError('Выберите группу.');
      return;
    }
    if (subjectName.trim().length < 2) {
      setFormError('Введите название предмета вручную (минимум 2 символа).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/statements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'MANUAL',
          type,
          academicYear,
          semester,
          groupId,
          subjectName: subjectName.trim(),
          hoursTotal: Math.max(1, Number(hoursTotal) || 72),
          credits: Math.max(1, Math.round((Number(hoursTotal) || 72) / 24)),
          teacherId: teacherId || undefined,
          statementNumber: statementNumber.trim() || undefined,
          examDate: examDate || undefined,
          preloadGroupStudents,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setFormError(j.error || 'Не удалось создать ведомость');
        return;
      }
      onClose();
      if (j.statementId) {
        await onCreated(j.statementId);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <FilePlus2 className="h-5 w-5 text-etec-600" />
              Редактор ведомостей — создать вручную (любой год)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Создавайте ведомости за прошлые или будущие учебные годы, задавайте предмет вручную и управляйте составом студентов
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {formError}
            </div>
          )}

          {/* Academic Year with -1 year / +1 year buttons */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Учебный год (можно на год назад / вперёд)
              </label>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-10 px-2.5 shrink-0"
                  title="На год назад"
                  onClick={() => setAcademicYear((y) => shiftAcademicYear(y, -1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  -1 г.
                </Button>
                <select
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="h-10 flex-1 rounded-lg border border-input bg-white px-2.5 text-sm font-bold text-center"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-10 px-2.5 shrink-0"
                  title="На год вперёд"
                  onClick={() => setAcademicYear((y) => shiftAcademicYear(y, 1))}
                >
                  +1 г.
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Семестр
                </label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(Number(e.target.value) as 1 | 2)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-semibold"
                >
                  <option value={1}>1 семестр</option>
                  <option value={2}>2 семестр</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Тип ведомости
                </label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as 'CREDIT' | 'EXAM')}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-sm font-semibold"
                >
                  <option value="CREDIT">Зачётная (ОН 1–5)</option>
                  <option value="EXAM">Экзаменационная</option>
                </select>
              </div>
            </div>
          </div>

          {/* Group Selector with Quick Search */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Учебная группа (все группы колледжа — {groups.length})
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Фильтр группы..."
                className="h-10 text-sm"
              />
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="sm:col-span-2 h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold"
                required
              >
                {filteredGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.course} курс
                    {g._count ? `, ${g._count.students} студ.` : ''})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Manual Subject Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Название предмета / модуля (вводится вручную)
            </label>
            <Input
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="Например: Алгоритмизация и программирование / Математика / КМ 3 Базы данных"
              className="h-10 text-sm"
              required
            />
          </div>

          {/* Teacher, Hours, Number, Date */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Преподаватель (необязательно)
              </label>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="">По умолчанию (куратор группы / вы)</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Часы (для сводной)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={hoursTotal}
                  onChange={(e) => setHoursTotal(e.target.value)}
                  className="h-10 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Дата (необяз.)
                </label>
                <Input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="h-10 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 items-center">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Номер ведомости (если пусто — сгенерируется сам)
              </label>
              <Input
                value={statementNumber}
                onChange={(e) => setStatementNumber(e.target.value)}
                placeholder={`Напр.: ${type === 'EXAM' ? 'ВЭ' : 'ВЗ'}-${academicYear.slice(0, 4)}-001`}
                className="h-10 text-sm"
              />
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 cursor-pointer mt-4 sm:mt-0">
              <input
                type="checkbox"
                checked={preloadGroupStudents}
                onChange={(e) => setPreloadGroupStudents(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-etec-600"
              />
              <span className="text-xs text-slate-700 leading-snug">
                <strong>Сразу добавить студентов группы</strong>
                <span className="block text-[11px] text-slate-500">
                  В редакторе вы в любой момент сможете добавить других или убрать лишних
                </span>
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-etec-600 hover:bg-etec-700 text-white"
            >
              <FilePlus2 className="h-4 w-4 mr-1.5" />
              {submitting ? 'Создание...' : 'Создать и открыть редактор'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =============================================================================
// 3. ADD STUDENT TO STATEMENT MODAL ("+ Добавить студента")
// =============================================================================
interface StudentSearchItem {
  id: string;
  fullName: string;
  iin: string;
  groupId: string;
  groupName: string;
  course: number;
  status: string;
}

export function AddStudentToStatementModal({
  open,
  onClose,
  statementId,
  existingStudentIds,
  groups,
  defaultGroupId,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  statementId: string;
  existingStudentIds: string[];
  groups: GroupOption[];
  defaultGroupId: string;
  onAdded: () => Promise<void>;
}) {
  const [mode, setMode] = React.useState<'EXISTING' | 'MANUAL'>('EXISTING');
  const [search, setSearch] = React.useState('');
  const [filterGroupId, setFilterGroupId] = React.useState('');
  const [results, setResults] = React.useState<StudentSearchItem[]>([]);
  const [loading, setLoading] = React.useState(false);

  const [manualFullName, setManualFullName] = React.useState('');
  const [manualIin, setManualIin] = React.useState('');
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [err, setErr] = React.useState('');
  const [okMsg, setOkMsg] = React.useState('');

  const existingSet = React.useMemo(
    () => new Set(existingStudentIds),
    [existingStudentIds]
  );

  const fetchStudents = React.useCallback(async (q: string, gId: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ action: 'SEARCH_STUDENTS' });
      if (q.trim()) qs.set('q', q.trim());
      if (gId) qs.set('groupId', gId);
      const res = await fetch(`/api/statements?${qs.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        setResults(j.students || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setErr('');
    setOkMsg('');
    setManualFullName('');
    setManualIin('');
    setFilterGroupId(defaultGroupId || '');
  }, [open, defaultGroupId]);

  React.useEffect(() => {
    if (!open || mode !== 'EXISTING') return;
    const t = setTimeout(() => {
      void fetchStudents(search, filterGroupId);
    }, 180);
    return () => clearTimeout(t);
  }, [open, mode, search, filterGroupId, fetchStudents]);

  if (!open) return null;

  async function addExisting(st: StudentSearchItem) {
    setErr('');
    setOkMsg('');
    setBusyId(st.id);
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statementId,
          action: 'ADD_STUDENT_ROW',
          studentId: st.id,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setErr(j.error || 'Не удалось добавить студента');
        return;
      }
      setOkMsg(`Студент ${st.fullName} добавлен в ведомость.`);
      await onAdded();
    } finally {
      setBusyId(null);
    }
  }

  async function addManual(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    if (manualFullName.trim().length < 3) {
      setErr('Введите ФИО студента (минимум 3 символа).');
      return;
    }
    setBusyId('MANUAL');
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statementId,
          action: 'ADD_STUDENT_ROW',
          manualFullName: manualFullName.trim(),
          manualIin: manualIin.trim() || undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setErr(j.error || 'Не удалось добавить студента');
        return;
      }
      setOkMsg(`Студент ${manualFullName.trim()} добавлен в ведомость (архивная запись).`);
      setManualFullName('');
      setManualIin('');
      await onAdded();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-etec-600" />
              Добавить студента в ведомость
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Выберите студента из любой группы/архива колледжа либо впишите ФИО вручную (для прошлых лет)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="px-5 pt-3 flex gap-2 border-b border-slate-100 pb-3 bg-slate-50/60">
          <button
            type="button"
            onClick={() => setMode('EXISTING')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              mode === 'EXISTING'
                ? 'bg-[#182840] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            1. Из базы колледжа (все группы и архив)
          </button>
          <button
            type="button"
            onClick={() => setMode('MANUAL')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              mode === 'MANUAL'
                ? 'bg-[#182840] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            2. Вписать ФИО вручную (архив прошлых лет)
          </button>
        </div>

        {err && (
          <div className="mx-5 mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {err}
          </div>
        )}
        {okMsg && (
          <div className="mx-5 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {okMsg}
          </div>
        )}

        {mode === 'EXISTING' ? (
          <>
            <div className="p-4 border-b border-slate-100 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск по ФИО, ИИН или названию группы..."
                  className="pl-9 h-9 text-sm"
                  autoFocus
                />
              </div>
              <select
                value={filterGroupId}
                onChange={(e) => setFilterGroupId(e.target.value)}
                className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
              >
                <option value="">Все группы (включая архив)</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.course} к.)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-2">
              {loading ? (
                <p className="py-8 text-center text-xs text-slate-500">Поиск студентов...</p>
              ) : results.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Студенты не найдены. Вы можете переключиться на вкладку «Вписать ФИО вручную».
                </p>
              ) : (
                results.map((st) => {
                  const already = existingSet.has(st.id);
                  const stMeta = STUDENT_STATUS_LABEL[st.status] || {
                    label: st.status,
                    tone: 'bg-slate-100 text-slate-600 border-slate-200',
                  };
                  return (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50 rounded-lg"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 truncate">
                          {st.fullName}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">{st.groupName}</span>
                          <span>• ИИН: {st.iin}</span>
                          <span
                            className={`inline-flex rounded border px-1.5 py-0.2 text-[10px] font-semibold ${stMeta.tone}`}
                          >
                            {stMeta.label}
                          </span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={already ? 'outline' : 'default'}
                        disabled={already || busyId === st.id}
                        onClick={() => void addExisting(st)}
                        className="shrink-0 h-8 text-xs"
                      >
                        {already
                          ? 'Уже в списке'
                          : busyId === st.id
                          ? 'Добавление...'
                          : '+ Добавить'}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <form onSubmit={addManual} className="p-5 space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
              Студент будет сохранён как архивная запись (статус «Выпускник»), поэтому не изменит текущий активный контингент колледжа, но полноценно отобразится в этой ведомости и в Excel-экспорте.
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ФИО студента полностью
              </label>
              <Input
                value={manualFullName}
                onChange={(e) => setManualFullName(e.target.value)}
                placeholder="Например: Иванов Иван Иванович"
                className="h-10 text-sm"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ИИН (необязательно, 12 цифр)
              </label>
              <Input
                value={manualIin}
                onChange={(e) => setManualIin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="Если неизвестен — оставьте пустым"
                className="h-10 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Закрыть
              </Button>
              <Button
                type="submit"
                disabled={busyId === 'MANUAL'}
                className="bg-etec-600 hover:bg-etec-700 text-white"
              >
                <UserPlus className="h-4 w-4 mr-1.5" />
                {busyId === 'MANUAL' ? 'Добавление...' : 'Добавить в ведомость'}
              </Button>
            </div>
          </form>
        )}

        <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Готово
          </Button>
        </div>
      </div>
    </div>
  );
}
