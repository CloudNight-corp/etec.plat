'use client';

import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import * as React from 'react';
import { TimeSlotsEditor } from '@/components/time-slots-editor';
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
import { DEFAULT_TIME_SLOTS, type LessonTimeSlot } from '@/lib/time-slots';
import { getCurrentWeekParity } from '@/lib/utils';

interface ScheduleCardItem {
  id: string;
  dayOfWeek: number;
  pairNumber: number;
  startTime: string;
  endTime: string;
  room: string;
  building: string;
  classType: string;
  weekType: 'ALL' | 'NUMERATOR' | 'DENOMINATOR';
  status: 'DRAFT' | 'APPROVED';
  substitutionDate: string | null;
  substitutionNote: string | null;
  substituteTeacher: { id: string; fullName: string } | null;
  stream: {
    id: string;
    code: string;
    subgroup: number;
    subject: { code: string; nameRu: string };
    group: { id: string; name: string };
    teacher: { id: string; fullName: string };
  };
}

interface StreamOption {
  id: string;
  code: string;
  subject: { nameRu: string };
  group: { name: string };
  teacher: { fullName: string };
}

const DAYS = [
  { num: 1, label: 'Понедельник' },
  { num: 2, label: 'Вторник' },
  { num: 3, label: 'Среда' },
  { num: 4, label: 'Четверг' },
  { num: 5, label: 'Пятница' },
  { num: 6, label: 'Суббота' },
];

const CLASS_TYPE_LABEL: Record<string, string> = {
  LECTURE: 'Лекция',
  LAB: 'ЛПЗ',
  PRACTICE: 'Практика',
  SROP: 'СРОП',
};

function StreamSearchPicker({
  streams,
  value,
  onChange,
  placeholder = 'Поиск урока по группе, предмету, преподавателю...',
  className = '',
}: {
  streams: StreamOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const selected = React.useMemo(
    () => streams.find((s) => s.id === value) || null,
    [streams, value]
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return streams;
    return streams.filter(
      (s) =>
        s.group.name.toLowerCase().includes(q) ||
        s.subject.nameRu.toLowerCase().includes(q) ||
        s.teacher.fullName.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q)
    );
  }, [streams, query]);

  React.useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const displayLabel = selected
    ? `${selected.group.name} • ${selected.subject.nameRu} (${selected.teacher.fullName}) [${selected.code}]`
    : '';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={open ? query : displayLabel}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder={placeholder}
          className="h-10 w-full rounded-xl border border-input bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-etec-500/30 focus:border-etec-400"
        />
        {open && query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            aria-label="Очистить поиск"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-11 z-40 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <p className="p-3 text-xs text-slate-500 text-center">
              Подходящих уроков / потоков не найдено
            </p>
          ) : (
            filtered.map((st) => {
              const isSelected = st.id === value;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    onChange(st.id);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full text-left px-3 py-2.5 text-xs transition hover:bg-etec-50/70 ${
                    isSelected ? 'bg-etec-50/90' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {st.group.name} • {st.subject.nameRu}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {st.code}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Преподаватель: {st.teacher.fullName}
                  </p>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export default function SchedulePage() {
  const [role, setRole] = React.useState('');
  const [schedules, setSchedules] = React.useState<ScheduleCardItem[]>([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string }>>([]);
  const [streams, setStreams] = React.useState<StreamOption[]>([]);
  const [teachers, setTeachers] = React.useState<Array<{ id: string; fullName: string }>>([]);
  const [timeSlots, setTimeSlots] = React.useState<LessonTimeSlot[]>(DEFAULT_TIME_SLOTS);
  const [timeSlotsModalOpen, setTimeSlotsModalOpen] = React.useState(false);
  const [groupId, setGroupId] = React.useState('');
  const [gridSearch, setGridSearch] = React.useState('');
  const [parityFilter, setParityFilter] = React.useState<'ALL' | 'NUMERATOR' | 'DENOMINATOR'>('ALL');
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Builder form
  const [streamId, setStreamId] = React.useState('');
  const [dayOfWeek, setDayOfWeek] = React.useState(1);
  const [pairNumber, setPairNumber] = React.useState(1);
  const [building, setBuilding] = React.useState('Главный корпус');
  const [room, setRoom] = React.useState('305');
  const [classType, setClassType] = React.useState('LECTURE');
  const [weekType, setWeekType] = React.useState('ALL');

  // Edit lesson modal
  const [editTarget, setEditTarget] = React.useState<ScheduleCardItem | null>(null);
  const [editStreamId, setEditStreamId] = React.useState('');
  const [editDayOfWeek, setEditDayOfWeek] = React.useState(1);
  const [editPairNumber, setEditPairNumber] = React.useState(1);
  const [editBuilding, setEditBuilding] = React.useState('');
  const [editRoom, setEditRoom] = React.useState('');
  const [editClassType, setEditClassType] = React.useState('LECTURE');
  const [editWeekType, setEditWeekType] = React.useState('ALL');
  const [editClearSub, setEditClearSub] = React.useState(false);
  const [editError, setEditError] = React.useState('');
  const [editSaving, setEditSaving] = React.useState(false);

  // Substitution modal
  const [subTarget, setSubTarget] = React.useState<ScheduleCardItem | null>(null);
  const [subTeacherId, setSubTeacherId] = React.useState('');
  const [subDate, setSubDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [subNote, setSubNote] = React.useState('');

  // Exam schedule state
  const [viewMode, setViewMode] = React.useState<'CLASSES' | 'EXAMS'>('CLASSES');
  const [exams, setExams] = React.useState<
    Array<{
      id: string;
      examDate: string;
      startTime: string;
      endTime: string;
      building: string;
      room: string;
      examType: string;
      notes: string | null;
      stream: { subject: { nameRu: string }; group: { name: string } };
      examiner: { fullName: string };
    }>
  >([]);
  const [exStreamId, setExStreamId] = React.useState('');
  const [exDate, setExDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [exStart, setExStart] = React.useState('09:00');
  const [exEnd, setExEnd] = React.useState('11:00');
  const [exBuilding, setExBuilding] = React.useState('Главный корпус');
  const [exRoom, setExRoom] = React.useState('305');
  const [exExaminerId, setExExaminerId] = React.useState('');
  const [exType, setExType] = React.useState('Экзамен');

  const currentParity = getCurrentWeekParity();

  const load = React.useCallback(async () => {
    const [meRes, schRes, exRes] = await Promise.all([
      fetch('/api/auth/me'),
      fetch(`/api/schedules${groupId ? `?groupId=${groupId}` : ''}`, { cache: 'no-store' }),
      fetch(`/api/exam-schedules${groupId ? `?groupId=${groupId}` : ''}`, { cache: 'no-store' }),
    ]);
    if (meRes.ok) {
      const me = await meRes.json();
      setRole(me.user?.role || '');
    }
    if (schRes.ok) {
      const data = await schRes.json();
      setSchedules(data.schedules || []);
      setGroups(data.groups || []);
      setStreams(data.streams || []);
      setTeachers(data.teachers || []);
      if (Array.isArray(data.timeSlots) && data.timeSlots.length > 0) {
        setTimeSlots(data.timeSlots);
      }
      if (!streamId && data.streams?.[0]) setStreamId(data.streams[0].id);
      if (!exStreamId && data.streams?.[0]) setExStreamId(data.streams[0].id);
      if (!subTeacherId && data.teachers?.[0]) setSubTeacherId(data.teachers[0].id);
      if (!exExaminerId && data.teachers?.[0]) setExExaminerId(data.teachers[0].id);
    }
    if (exRes.ok) {
      const exData = await exRes.json();
      setExams(exData.exams || []);
    }
  }, [groupId, streamId, exStreamId, subTeacherId, exExaminerId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const canManage = ['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canEditTimeSlots = ['REGISTRAR', 'ADMIN'].includes(role);
  const canApprove = ['DEPT_HEAD', 'ADMIN'].includes(role);

  function openEditModal(item: ScheduleCardItem) {
    setEditTarget(item);
    setEditStreamId(item.stream.id);
    setEditDayOfWeek(item.dayOfWeek);
    setEditPairNumber(item.pairNumber);
    setEditBuilding(item.building);
    setEditRoom(item.room);
    setEditClassType(item.classType);
    setEditWeekType(item.weekType);
    setEditClearSub(false);
    setEditError('');
  }

  async function saveEditSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setEditSaving(true);
    setEditError('');
    setNotice('');
    try {
      const res = await fetch('/api/schedules', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE',
          scheduleId: editTarget.id,
          streamId: editStreamId,
          dayOfWeek: editDayOfWeek,
          pairNumber: editPairNumber,
          building: editBuilding,
          room: editRoom,
          classType: editClassType,
          weekType: editWeekType,
          clearSubstitution: editClearSub,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setEditError(j.error || 'Не удалось сохранить изменения');
        return;
      }
      setEditTarget(null);
      setNotice('Занятие в расписании успешно обновлено без коллизий.');
      await load();
    } finally {
      setEditSaving(false);
    }
  }

  async function createExamSlot(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/exam-schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        streamId: exStreamId,
        examDate: exDate,
        startTime: exStart,
        endTime: exEnd,
        building: exBuilding,
        room: exRoom,
        examinerId: exExaminerId,
        examType: exType,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Не удалось назначить экзамен');
      return;
    }
    setNotice('Экзамен добавлен в расписание сессии без коллизий.');
    await load();
  }

  async function deleteExamSlot(id: string) {
    await fetch(`/api/exam-schedules?id=${id}`, { method: 'DELETE' });
    await load();
  }

  async function createSlot(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        streamId,
        dayOfWeek,
        pairNumber,
        building,
        room,
        classType,
        weekType,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Не удалось добавить занятие');
      return;
    }
    setNotice('Занятие добавлено в расписание без коллизий.');
    await load();
  }

  async function approveSlot(scheduleId: string) {
    await fetch('/api/schedules', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE', scheduleId }),
    });
    await load();
  }

  async function deleteSlot(id: string) {
    await fetch(`/api/schedules?id=${id}`, { method: 'DELETE' });
    await load();
  }

  async function saveSubstitution(e: React.FormEvent) {
    e.preventDefault();
    if (!subTarget) return;
    await fetch('/api/schedules', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'SUBSTITUTE',
        scheduleId: subTarget.id,
        substituteTeacherId: subTeacherId,
        substitutionDate: subDate,
        substitutionNote: subNote,
      }),
    });
    setSubTarget(null);
    setNotice('Замена преподавателя оформлена и уведомление отправлено.');
    await load();
  }

  const visibleSchedules = schedules.filter((s) => {
    const parityOk =
      parityFilter === 'ALL' || s.weekType === 'ALL' || s.weekType === parityFilter;
    if (!parityOk) return false;
    if (!gridSearch.trim()) return true;
    const q = gridSearch.trim().toLowerCase();
    return (
      s.stream.subject.nameRu.toLowerCase().includes(q) ||
      s.stream.group.name.toLowerCase().includes(q) ||
      s.stream.teacher.fullName.toLowerCase().includes(q) ||
      (s.substituteTeacher?.fullName.toLowerCase().includes(q) ?? false) ||
      s.room.toLowerCase().includes(q) ||
      s.building.toLowerCase().includes(q) ||
      s.stream.code.toLowerCase().includes(q)
    );
  });

  // Check if any exam is within the next 14 days
  const upcomingExamsSoon = exams.filter((ex) => {
    const t = new Date(ex.examDate).getTime();
    const now = Date.now();
    return t >= now - 24 * 3600 * 1000 && t <= now + 14 * 24 * 3600 * 1000;
  }).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <CalendarDays className="h-6 w-6 text-etec-600" />
            Расписание занятий
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Текущая неделя:{' '}
            <strong className="text-etec-700">
              {currentParity === 'NUMERATOR'
                ? 'Числитель (нечетная)'
                : 'Знаменатель (четная)'}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('CLASSES')}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${
                viewMode === 'CLASSES' ? 'bg-etec-600 text-white' : 'text-slate-600'
              }`}
            >
              Расписание занятий
            </button>
            <button
              type="button"
              onClick={() => setViewMode('EXAMS')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold ${
                viewMode === 'EXAMS' ? 'bg-etec-600 text-white' : 'text-slate-600'
              }`}
            >
              Расписание экзаменов ({exams.length})
              {upcomingExamsSoon > 0 && (
                <span
                  title="Экзаменационная сессия в ближайшие 14 дней"
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-black ${
                    viewMode === 'EXAMS'
                      ? 'bg-white text-etec-700'
                      : 'bg-red-500/15 text-red-600 ring-1 ring-red-400/50'
                  }`}
                >
                  !
                </span>
              )}
            </button>
          </div>

          {canEditTimeSlots && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTimeSlotsModalOpen(true)}
              className="h-10 rounded-xl border-slate-200 bg-white text-xs font-semibold text-[#182840]"
            >
              <Clock className="h-3.5 w-3.5 text-[#D95B16]" />
              Настроить время занятий
            </Button>
          )}

          {!['STUDENT', 'PARENT'].includes(role) && groups.length > 0 && (
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold"
            >
              <option value="">Все / Мои группы</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  Группа {g.name}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex rounded-xl border border-etec-200 bg-etec-50 p-1">
            {(
              [
                { val: 'ALL', label: 'Вся неделя' },
                { val: 'NUMERATOR', label: 'Числитель' },
                { val: 'DENOMINATOR', label: 'Знаменатель' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setParityFilter(opt.val)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                  parityFilter === opt.val
                    ? 'bg-etec-600 text-white'
                    : 'text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div>
            <p className="font-bold">Обнаружена коллизия расписания!</p>
            <p className="text-xs mt-0.5">{error}</p>
          </div>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {viewMode === 'CLASSES' && (
        <>
          {canManage && (
            <Card className="border-etec-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Конструктор расписания (поиск урока и автоматическая проверка накладок)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={createSlot} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <StreamSearchPicker
                    streams={streams}
                    value={streamId}
                    onChange={setStreamId}
                    placeholder="Начните вводить группу, дисциплину или преподавателя..."
                    className="sm:col-span-2"
                  />

                  <select
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(Number(e.target.value))}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    {DAYS.map((d) => (
                      <option key={d.num} value={d.num}>
                        {d.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={pairNumber}
                    onChange={(e) => setPairNumber(Number(e.target.value))}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    {timeSlots.map((ts) => (
                      <option key={ts.slot} value={ts.slot}>
                        {ts.start}–{ts.end}
                      </option>
                    ))}
                  </select>

                  <Input
                    value={building}
                    onChange={(e) => setBuilding(e.target.value)}
                    placeholder="Корпус"
                    required
                  />
                  <Input
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder="Аудитория"
                    required
                  />

                  <select
                    value={classType}
                    onChange={(e) => setClassType(e.target.value)}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    <option value="LECTURE">Лекция</option>
                    <option value="LAB">ЛПЗ</option>
                    <option value="PRACTICE">Практика</option>
                    <option value="SROP">СРОП</option>
                  </select>

                  <select
                    value={weekType}
                    onChange={(e) => setWeekType(e.target.value)}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    <option value="ALL">Каждую неделю</option>
                    <option value="NUMERATOR">Числитель</option>
                    <option value="DENOMINATOR">Знаменатель</option>
                  </select>

                  <Button type="submit" className="sm:col-span-2 lg:col-span-4 w-fit">
                    <Plus className="h-4 w-4" />
                    Добавить занятие в сетку
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {/* Quick Search Across Grid */}
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={gridSearch}
              onChange={(e) => setGridSearch(e.target.value)}
              placeholder="Фильтр по сетке: предмет, группа, преподаватель, ауд..."
              className="pl-9 bg-white"
            />
          </div>

          {/* Weekly Grid of Class Cards */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {DAYS.map((day) => {
              const dayItems = visibleSchedules.filter((s) => s.dayOfWeek === day.num);
              return (
                <Card key={day.num} className="border-slate-200 flex flex-col">
                  <CardHeader className="bg-etec-50/70 py-3 border-b border-etec-100">
                    <CardTitle className="text-base flex items-center justify-between">
                      <span>{day.label}</span>
                      <Badge variant="outline">{dayItems.length}</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-3 space-y-2.5 flex-1">
                    {dayItems.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">Нет занятий</p>
                    ) : (
                      dayItems.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 shadow-xs"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-etec-700 tabular-nums">
                              {s.startTime}–{s.endTime}
                            </span>
                            <div className="flex items-center gap-1">
                              <Badge variant="outline" className="text-[10px]">
                                {s.weekType === 'ALL'
                                  ? 'Еженед.'
                                  : s.weekType === 'NUMERATOR'
                                  ? 'Числ.'
                                  : 'Знам.'}
                              </Badge>
                              <Badge
                                variant={s.status === 'APPROVED' ? 'success' : 'warning'}
                                className="text-[10px]"
                              >
                                {s.status === 'APPROVED' ? 'Утв.' : 'Проект'}
                              </Badge>
                            </div>
                          </div>

                          <p className="text-sm font-bold text-slate-900 leading-snug">
                            {s.stream.subject.nameRu}
                          </p>

                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                            <Badge variant="secondary" className="text-[10px]">
                              {CLASS_TYPE_LABEL[s.classType] || s.classType}
                            </Badge>
                            <span className="font-semibold">{s.stream.code}</span>
                          </div>

                          <p className="text-xs text-slate-700 flex items-center gap-1">
                            <UserCheck className="h-3.5 w-3.5 text-etec-600 shrink-0" />
                            {s.substituteTeacher ? (
                              <span>
                                <span className="line-through text-slate-400 mr-1">
                                  {s.stream.teacher.fullName}
                                </span>
                                <strong className="text-amber-700">
                                  Замена: {s.substituteTeacher.fullName}
                                </strong>
                              </span>
                            ) : (
                              s.stream.teacher.fullName
                            )}
                          </p>

                          <p className="text-xs text-slate-500 flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            {s.building}, ауд. {s.room}
                          </p>

                          {canManage && (
                            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                              {canApprove && s.status === 'DRAFT' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs text-emerald-700"
                                  onClick={() => void approveSlot(s.id)}
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Утвердить
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                onClick={() => openEditModal(s)}
                              >
                                <Pencil className="h-3 w-3" />
                                Изменить
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                onClick={() => setSubTarget(s)}
                              >
                                <RefreshCw className="h-3 w-3" />
                                Замена
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-red-600 hover:bg-red-50"
                                onClick={() => void deleteSlot(s.id)}
                                title="Удалить занятие"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {viewMode === 'EXAMS' && (
        <div className="space-y-4">
          {canManage && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Назначить экзамен / зачёт в расписание сессии (поиск и проверка коллизий)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={createExamSlot}
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <StreamSearchPicker
                    streams={streams}
                    value={exStreamId}
                    onChange={setExStreamId}
                    placeholder="Поиск группы или дисциплины..."
                    className="sm:col-span-2"
                  />
                  <Input
                    type="date"
                    value={exDate}
                    onChange={(e) => setExDate(e.target.value)}
                    required
                  />
                  <div className="flex gap-2">
                    <Input
                      type="time"
                      value={exStart}
                      onChange={(e) => setExStart(e.target.value)}
                      required
                    />
                    <Input
                      type="time"
                      value={exEnd}
                      onChange={(e) => setExEnd(e.target.value)}
                      required
                    />
                  </div>
                  <select
                    value={exExaminerId}
                    onChange={(e) => setExExaminerId(e.target.value)}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                  </select>
                  <Input
                    value={exBuilding}
                    onChange={(e) => setExBuilding(e.target.value)}
                    placeholder="Корпус"
                    required
                  />
                  <Input
                    value={exRoom}
                    onChange={(e) => setExRoom(e.target.value)}
                    placeholder="Аудитория"
                    required
                  />
                  <Input
                    value={exType}
                    onChange={(e) => setExType(e.target.value)}
                    placeholder="Тип (Экзамен / Зачёт)"
                    required
                  />
                  <Button type="submit" className="sm:col-span-2 lg:col-span-4 w-fit">
                    <Plus className="h-4 w-4 mr-1" />
                    Добавить экзамен
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <Card className="border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b text-xs text-slate-600">
                  <tr>
                    <th className="p-3 text-left">Дата и время</th>
                    <th className="p-3 text-left">Группа и дисциплина</th>
                    <th className="p-3 text-left">Экзаменатор</th>
                    <th className="p-3 text-left">Аудитория</th>
                    <th className="p-3 text-left">Формат</th>
                    {canManage && <th className="p-3 text-center">Действие</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {exams.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500 text-xs">
                        Экзамены пока не назначены.
                      </td>
                    </tr>
                  ) : (
                    exams.map((ex) => {
                      const exTime = new Date(ex.examDate).getTime();
                      const isSoon =
                        exTime >= Date.now() - 24 * 3600 * 1000 &&
                        exTime <= Date.now() + 14 * 24 * 3600 * 1000;
                      return (
                        <tr key={ex.id}>
                          <td className="p-3">
                            <div className="flex items-center gap-1.5">
                              {isSoon && (
                                <span
                                  title="Скоро экзамен"
                                  className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-red-500/15 text-red-600 ring-1 ring-red-400/50 text-[10px] font-black"
                                >
                                  !
                                </span>
                              )}
                              <p className="font-bold text-slate-900">
                                {new Date(ex.examDate).toLocaleDateString('ru-RU')}
                              </p>
                            </div>
                            <p className="text-xs text-etec-700 font-semibold">
                              {ex.startTime} – {ex.endTime}
                            </p>
                          </td>
                          <td className="p-3">
                            <Badge variant="outline" className="mb-1">
                              {ex.stream.group.name}
                            </Badge>
                            <p className="font-semibold text-slate-900">
                              {ex.stream.subject.nameRu}
                            </p>
                          </td>
                          <td className="p-3 text-xs text-slate-700">{ex.examiner.fullName}</td>
                          <td className="p-3 text-xs text-slate-700">
                            {ex.building}, ауд. {ex.room}
                          </td>
                          <td className="p-3 text-xs">
                            <Badge variant="secondary">{ex.examType}</Badge>
                            {ex.notes && (
                              <p className="text-[11px] text-slate-500 mt-1">{ex.notes}</p>
                            )}
                          </td>
                          {canManage && (
                            <td className="p-3 text-center">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => deleteExamSlot(ex.id)}
                              >
                                <Trash2 className="h-4 w-4 text-red-600" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Edit Schedule Slot Dialog */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-etec-600" />
              Редактировать занятие в расписании
            </DialogTitle>
          </DialogHeader>
          {editTarget && (
            <form onSubmit={saveEditSlot} className="space-y-3">
              {editError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">
                  Урок / Учебный поток (поиск)
                </label>
                <StreamSearchPicker
                  streams={streams}
                  value={editStreamId}
                  onChange={setEditStreamId}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">День недели</label>
                  <select
                    value={editDayOfWeek}
                    onChange={(e) => setEditDayOfWeek(Number(e.target.value))}
                    className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    {DAYS.map((d) => (
                      <option key={d.num} value={d.num}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Время занятия</label>
                  <select
                    value={editPairNumber}
                    onChange={(e) => setEditPairNumber(Number(e.target.value))}
                    className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    {timeSlots.map((ts) => (
                      <option key={ts.slot} value={ts.slot}>
                        {ts.start}–{ts.end}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Корпус</label>
                  <Input
                    value={editBuilding}
                    onChange={(e) => setEditBuilding(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Аудитория</label>
                  <Input
                    value={editRoom}
                    onChange={(e) => setEditRoom(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Тип занятия</label>
                  <select
                    value={editClassType}
                    onChange={(e) => setEditClassType(e.target.value)}
                    className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    <option value="LECTURE">Лекция</option>
                    <option value="LAB">ЛПЗ</option>
                    <option value="PRACTICE">Практика</option>
                    <option value="SROP">СРОП</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Периодичность</label>
                  <select
                    value={editWeekType}
                    onChange={(e) => setEditWeekType(e.target.value)}
                    className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    <option value="ALL">Каждую неделю</option>
                    <option value="NUMERATOR">Числитель</option>
                    <option value="DENOMINATOR">Знаменатель</option>
                  </select>
                </div>
              </div>

              {editTarget.substituteTeacher && (
                <label className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-xs font-medium text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editClearSub}
                    onChange={(e) => setEditClearSub(e.target.checked)}
                    className="rounded border-amber-400"
                  />
                  Снять активную замену ({editTarget.substituteTeacher.fullName})
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditTarget(null)}
                >
                  Отмена
                </Button>
                <Button type="submit" disabled={editSaving}>
                  {editSaving ? 'Сохранение...' : 'Сохранить изменения'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Time Slots Configuration Modal (Office-Registrar / Admin) */}
      <Dialog open={timeSlotsModalOpen} onOpenChange={setTimeSlotsModalOpen}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-4.5 w-4.5 text-[#D95B16]" />
              Время занятий (настройка офис-регистратора)
            </DialogTitle>
          </DialogHeader>
          <TimeSlotsEditor
            compact
            onSaved={(updated) => {
              setTimeSlots(updated);
              void load();
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Teacher Substitution Dialog */}
      <Dialog open={Boolean(subTarget)} onOpenChange={(o) => !o && setSubTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Оперативная замена преподавателя</DialogTitle>
          </DialogHeader>
          {subTarget && (
            <form onSubmit={saveSubstitution} className="space-y-3">
              <p className="text-xs text-slate-600">
                {subTarget.stream.subject.nameRu} ({subTarget.stream.group.name})
              </p>
              <select
                value={subTeacherId}
                onChange={(e) => setSubTeacherId(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
              <Input
                type="date"
                value={subDate}
                onChange={(e) => setSubDate(e.target.value)}
                required
              />
              <Input
                value={subNote}
                onChange={(e) => setSubNote(e.target.value)}
                placeholder="Причина замены (командировка, больничный...)"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setSubTarget(null)}>
                  Отмена
                </Button>
                <Button type="submit">Назначить замену</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
