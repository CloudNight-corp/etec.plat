'use client';

import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import * as React from 'react';
import { CourseGroupPicker } from '@/components/course-group-picker';
import {
  DispatcherScheduleStudio,
  type StudioCollegeSlot,
} from '@/components/dispatcher-schedule-studio';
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
import { CLASS_TYPE_RU, cleanSubjectDisplayName } from '@/lib/labels';
import {
  DEFAULT_TIME_SLOTS,
  slotDurationMinutes,
  type DayBellOverride,
  type LessonTimeSlot,
} from '@/lib/time-slots';

interface ScheduleCardItem {
  id: string;
  dayOfWeek: number;
  pairNumber: number;
  startTime: string;
  endTime: string;
  room: string;
  building: string;
  classType: string;
  status: 'DRAFT' | 'APPROVED';
  overlaps?: string[];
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
  subgroup?: number;
  semester?: number;
  subject: { id?: string; nameRu: string; hoursTotal?: number };
  group: { id: string; name: string };
  teacher: { id?: string; fullName: string };
}

const DAYS = [
  { num: 1, label: 'Понедельник' },
  { num: 2, label: 'Вторник' },
  { num: 3, label: 'Среда' },
  { num: 4, label: 'Четверг' },
  { num: 5, label: 'Пятница' },
  { num: 6, label: 'Суббота' },
];

function StreamSearchPicker({
  streams,
  value,
  onChange,
  placeholder = 'Поиск урока по группе, дисциплине или преподавателю...',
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
    if (!q) return streams.slice(0, 60);
    return streams
      .filter(
        (s) =>
          s.group.name.toLowerCase().includes(q) ||
          s.subject.nameRu.toLowerCase().includes(q) ||
          s.teacher.fullName.toLowerCase().includes(q)
      )
      .slice(0, 60);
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
    ? `${selected.group.name} · ${cleanSubjectDisplayName(selected.subject.nameRu)} (${selected.teacher.fullName})`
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
          className="h-10 w-full rounded-lg border border-input bg-white pl-9 pr-8 text-sm text-[#182840] placeholder:text-slate-400 focus:outline-none focus:border-[#182840]/40"
        />
        {open && query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-11 z-40 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <p className="p-3 text-xs text-slate-500 text-center">
              Подходящих уроков не найдено
            </p>
          ) : (
            filtered.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  onChange(st.id);
                  setOpen(false);
                  setQuery('');
                }}
                className={`w-full text-left px-3 py-2 text-xs transition hover:bg-[#F3F5F8] ${
                  st.id === value ? 'bg-[#FDF2EA]' : 'bg-white'
                }`}
              >
                <p className="font-bold text-[#182840]">
                  {st.group.name} · {cleanSubjectDisplayName(st.subject.nameRu)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">{st.teacher.fullName}</p>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function SchedulePage() {
  const searchParams = useSearchParams();
  const initialGroup = searchParams.get('groupId') || '';
  const initialView = searchParams.get('view') === 'exams' ? 'EXAMS' : 'CLASSES';

  const [role, setRole] = React.useState('');
  const [canManage, setCanManage] = React.useState(false);
  const [canEditBell, setCanEditBell] = React.useState(false);
  const [schedules, setSchedules] = React.useState<ScheduleCardItem[]>([]);
  const [allCollegeSlots, setAllCollegeSlots] = React.useState<StudioCollegeSlot[]>([]);
  const [studioMode, setStudioMode] = React.useState(true);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string; course?: number; specialtyName?: string }>>([]);
  const [curatedGroups, setCuratedGroups] = React.useState<Array<{ id: string; name: string; course?: number }>>([]);
  const [streams, setStreams] = React.useState<StreamOption[]>([]);
  const [teachers, setTeachers] = React.useState<Array<{ id: string; fullName: string }>>([]);
  const [timeSlots, setTimeSlots] = React.useState<LessonTimeSlot[]>(DEFAULT_TIME_SLOTS);
  const [dayOverrides, setDayOverrides] = React.useState<DayBellOverride[]>([]);
  const [timeSlotsModalOpen, setTimeSlotsModalOpen] = React.useState(false);

  const [groupId, setGroupId] = React.useState(initialGroup);
  const [weekStart, setWeekStart] = React.useState('');
  const [showAllTemplate, setShowAllTemplate] = React.useState(false);
  const [weekMeta, setWeekMeta] = React.useState<{
    weekStart: string;
    weekEnd: string;
    prevWeekStart: string;
    nextWeekStart: string;
    todayIso: string;
    rangeLabel: string;
    days: Array<{
      dayOfWeek: number;
      date: string;
      label: string;
      shortDay: string;
      fullDay: string;
      isToday: boolean;
    }>;
  } | null>(null);
  const [inactiveGroups, setInactiveGroups] = React.useState<
    Array<{
      groupName: string;
      kind: string;
      statusLabel: string;
      nextTheoryStart: string | null;
    }>
  >([]);
  const [gridSearch, setGridSearch] = React.useState('');
  const [overlapWarning, setOverlapWarning] = React.useState('');
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Builder form (Dispatcher)
  const [streamId, setStreamId] = React.useState('');
  const [dayOfWeek, setDayOfWeek] = React.useState(1);
  const [pairNumber, setPairNumber] = React.useState(1);
  const [building, setBuilding] = React.useState('Главный корпус');
  const [room, setRoom] = React.useState('305-IT');
  const [classType, setClassType] = React.useState('LECTURE');

  // Edit lesson modal
  const [editTarget, setEditTarget] = React.useState<ScheduleCardItem | null>(null);
  const [editStreamId, setEditStreamId] = React.useState('');
  const [editDayOfWeek, setEditDayOfWeek] = React.useState(1);
  const [editPairNumber, setEditPairNumber] = React.useState(1);
  const [editBuilding, setEditBuilding] = React.useState('');
  const [editRoom, setEditRoom] = React.useState('');
  const [editClassType, setEditClassType] = React.useState('LECTURE');
  const [editClearSub, setEditClearSub] = React.useState(false);
  const [editOverlapWarning, setEditOverlapWarning] = React.useState('');
  const [editError, setEditError] = React.useState('');
  const [editSaving, setEditSaving] = React.useState(false);

  // Substitution modal
  const [subTarget, setSubTarget] = React.useState<ScheduleCardItem | null>(null);
  const [subTeacherId, setSubTeacherId] = React.useState('');
  const [subDate, setSubDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [subNote, setSubNote] = React.useState('');

  // Exam schedule state
  const [viewMode, setViewMode] = React.useState<'CLASSES' | 'EXAMS'>(initialView);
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
  const [exRoom, setExRoom] = React.useState('305-IT');
  const [exExaminerId, setExExaminerId] = React.useState('');
  const [exType, setExType] = React.useState('Экзамен');

  const load = React.useCallback(async () => {
    const qs = new URLSearchParams();
    if (groupId) qs.set('groupId', groupId);
    if (weekStart) qs.set('weekStart', weekStart);
    if (showAllTemplate) qs.set('showAll', '1');
    const qsStr = qs.toString() ? `?${qs.toString()}` : '';

    const [meRes, schRes, exRes] = await Promise.all([
      fetch('/api/auth/me', { cache: 'no-store' }),
      fetch(`/api/schedules${qsStr}`, { cache: 'no-store' }),
      fetch(`/api/exam-schedules${groupId ? `?groupId=${groupId}` : ''}`, { cache: 'no-store' }),
    ]);
    if (meRes.ok) {
      const me = await meRes.json();
      setRole(me.user?.role || '');
    }
    if (schRes.ok) {
      const data = await schRes.json();
      setSchedules(data.schedules || []);
      setAllCollegeSlots(data.allCollegeSlots || []);
      setGroups(data.groups || []);
      setCuratedGroups(data.curatedGroups || []);
      setStreams(data.streams || []);
      setTeachers(data.teachers || []);
      setCanManage(Boolean(data.canManage));
      setCanEditBell(Boolean(data.canEditBellSchedule));
      if (data.weekMeta) setWeekMeta(data.weekMeta);
      setInactiveGroups(data.inactiveGroups || []);
      if (Array.isArray(data.timeSlots) && data.timeSlots.length > 0) {
        setTimeSlots(data.timeSlots);
      }
      setDayOverrides(data.dayOverrides || []);
      if (!streamId && data.streams?.[0]) setStreamId(data.streams[0].id);
      if (!exStreamId && data.streams?.[0]) setExStreamId(data.streams[0].id);
      if (!subTeacherId && data.teachers?.[0]) setSubTeacherId(data.teachers[0].id);
      if (!exExaminerId && data.teachers?.[0]) setExExaminerId(data.teachers[0].id);
    }
    if (exRes.ok) {
      const exData = await exRes.json();
      setExams(exData.exams || []);
    }
  }, [groupId, weekStart, showAllTemplate, streamId, exStreamId, subTeacherId, exExaminerId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Filter constructor streams by selected group if a group is selected
  const builderStreams = React.useMemo(() => {
    if (!groupId) return streams;
    const byG = streams.filter((s) => s.group.id === groupId);
    return byG.length > 0 ? byG : streams;
  }, [streams, groupId]);

  function openEditModal(item: ScheduleCardItem) {
    setEditTarget(item);
    setEditStreamId(item.stream.id);
    setEditDayOfWeek(item.dayOfWeek);
    setEditPairNumber(item.pairNumber);
    setEditBuilding(item.building);
    setEditRoom(item.room);
    setEditClassType(item.classType);
    setEditClearSub(false);
    setEditError('');
    setEditOverlapWarning('');
  }

  async function submitCreateSlot(allowOverlap = false) {
    setError('');
    setOverlapWarning('');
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
        allowOverlap,
      }),
    });
    const j = await res.json();
    if (res.status === 409 && j.canForceOverlap) {
      setOverlapWarning(j.error || 'Обнаружена накладка по аудитории, преподавателю или группе.');
      return;
    }
    if (!res.ok) {
      setError(j.error || 'Не удалось добавить занятие');
      return;
    }
    setNotice(
      j.hasOverlap
        ? 'Занятие добавлено с отметкой «Накладка» и передано в блок проверки.'
        : 'Занятие добавлено в расписание.'
    );
    await load();
  }

  async function submitEditSlot(allowOverlap = false) {
    if (!editTarget) return;
    setEditSaving(true);
    setEditError('');
    setEditOverlapWarning('');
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
          clearSubstitution: editClearSub,
          allowOverlap,
        }),
      });
      const j = await res.json();
      if (res.status === 409 && j.canForceOverlap) {
        setEditOverlapWarning(j.error || 'Обнаружена накладка.');
        return;
      }
      if (!res.ok) {
        setEditError(j.error || 'Не удалось сохранить изменения');
        return;
      }
      setEditTarget(null);
      setNotice('Занятие обновлено.');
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
    setNotice('Экзамен добавлен в расписание сессии.');
    await load();
  }

  async function deleteExamSlot(id: string) {
    await fetch(`/api/exam-schedules?id=${id}`, { method: 'DELETE' });
    await load();
  }

  async function deleteSlot(id: string) {
    if (!window.confirm('Удалить занятие из расписания?')) return;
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
    setNotice('Замена преподавателя оформлена (на вычитку и часы не влияет).');
    await load();
  }

  const visibleSchedules = schedules.filter((s) => {
    if (!gridSearch.trim()) return true;
    const q = gridSearch.trim().toLowerCase();
    return (
      s.stream.subject.nameRu.toLowerCase().includes(q) ||
      s.stream.group.name.toLowerCase().includes(q) ||
      s.stream.teacher.fullName.toLowerCase().includes(q) ||
      (s.substituteTeacher?.fullName.toLowerCase().includes(q) ?? false) ||
      s.room.toLowerCase().includes(q)
    );
  });

  const showGroupCoursePicker = ['DIRECTOR', 'DISPATCHER', 'DEPT_HEAD', 'ADMIN'].includes(role);

  if (canManage && studioMode && viewMode === 'CLASSES') {
    return (
      <>
        <DispatcherScheduleStudio
          groups={groups}
          streams={streams}
          allCollegeSlots={allCollegeSlots}
          timeSlots={timeSlots}
          onReload={load}
          onOpenBellSchedule={canEditBell ? () => setTimeSlotsModalOpen(true) : undefined}
          onSwitchToClassic={() => setStudioMode(false)}
          onSwitchToExams={() => setViewMode('EXAMS')}
          examsCount={exams.length}
        />

        <Dialog open={timeSlotsModalOpen} onOpenChange={setTimeSlotsModalOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Clock className="h-4.5 w-4.5 text-[#EA580C]" />
                Сетка звонков (90 мин и сокращённые дни)
              </DialogTitle>
            </DialogHeader>
            <TimeSlotsEditor
              compact
              onSaved={(updated, ovr) => {
                setTimeSlots(updated);
                setDayOverrides(ovr);
                void load();
              }}
            />
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <CalendarDays className="h-6 w-6 text-[#EA580C]" />
            Расписание занятий
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Стандартная пара — {timeSlots[0] ? slotDurationMinutes(timeSlots[0]) : 80} минут · Единая сетка занятий для преподавателей, групп и студентов
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('CLASSES')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                viewMode === 'CLASSES' ? 'bg-[#182840] text-white' : 'text-slate-600'
              }`}
            >
              Занятия ({visibleSchedules.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('EXAMS')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                viewMode === 'EXAMS' ? 'bg-[#182840] text-white' : 'text-slate-600'
              }`}
            >
              Расписание экзаменов ({exams.length})
            </button>
          </div>

          {canManage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setViewMode('CLASSES');
                setStudioMode(true);
              }}
              className="h-9 rounded-lg border-[#C9511B]/40 bg-[#FDF2EA] text-xs font-bold text-[#C9511B]"
            >
              Студия диспетчера
            </Button>
          )}
          {canEditBell && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTimeSlotsModalOpen(true)}
              className="h-9 rounded-lg border-slate-200 bg-white text-xs font-semibold text-[#182840]"
            >
              <Clock className="h-3.5 w-3.5 text-[#EA580C]" />
              Сетка звонков
            </Button>
          )}
        </div>
      </div>

      {/* Special shortened day overrides banner if any exist */}
      {dayOverrides.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 flex flex-wrap items-center gap-2">
          <Clock className="h-4 w-4 text-amber-700 shrink-0" />
          <span className="font-semibold">Особая сетка звонков:</span>
          {dayOverrides.slice(0, 3).map((ovr) => (
            <span key={ovr.date} className="rounded bg-white px-2 py-0.5 border border-amber-200">
              {new Date(`${ovr.date}T00:00:00`).toLocaleDateString('ru-RU')} — {ovr.label}
            </span>
          ))}
        </div>
      )}

      {/* Staff Curator Quick-Switch (TZ 5.5: Curated groups inside Schedule) */}
      {curatedGroups.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-[#182840] inline-flex items-center gap-1.5 mr-1">
            <Users className="h-3.5 w-3.5 text-[#EA580C]" />
            Мои кураторские группы:
          </span>
          <button
            type="button"
            onClick={() => setGroupId('')}
            className={`rounded-md border px-2.5 py-1 font-semibold transition ${
              groupId === ''
                ? 'border-[#182840] bg-[#182840] text-white'
                : 'border-slate-200 bg-[#F7F9FC] text-[#182840]'
            }`}
          >
            Моё индивидуальное расписание
          </button>
          {curatedGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupId(g.id)}
              className={`rounded-md border px-2.5 py-1 font-semibold transition ${
                groupId === g.id
                  ? 'border-[#EA580C] bg-[#FDF2EA] text-[#C25314]'
                  : 'border-slate-200 bg-[#F7F9FC] text-[#182840] hover:border-slate-300'
              }`}
            >
              Группа {g.name}
            </button>
          ))}
        </div>
      )}

      {/* Course-grouped Group Picker for Director, Dept Head, Dispatcher (TZ 2.3 & 5.1/5.3/5.4) */}
      {showGroupCoursePicker && groups.length > 0 && (
        <CourseGroupPicker
          groups={groups}
          value={groupId}
          onChange={setGroupId}
          allowAll
          allLabel="Все группы колледжа"
        />
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {overlapWarning && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Обнаружена накладка расписания</p>
              <p className="mt-0.5">{overlapWarning}</p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="border-amber-400 bg-white text-amber-900 hover:bg-amber-100"
            onClick={() => void submitCreateSlot(true)}
          >
            Сохранить с отметкой «Накладка»
          </Button>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {viewMode === 'CLASSES' && (
        <>
          {/* Calendar Week Navigator + Study-Graph Mode Toggle */}
          {weekMeta && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => setWeekStart(weekMeta.prevWeekStart)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Пред. неделя
                </Button>
                <div className="rounded-md bg-[#F7F9FC] border border-slate-200 px-3 py-1.5 text-xs font-extrabold text-[#182840] tabular-nums">
                  {weekMeta.rangeLabel}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => setWeekStart(weekMeta.nextWeekStart)}
                >
                  След. неделя
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                {weekStart && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2.5 text-xs text-[#EA580C]"
                    onClick={() => setWeekStart('')}
                  >
                    Текущая неделя
                  </Button>
                )}
                <input
                  type="date"
                  value={weekStart || weekMeta.todayIso}
                  onChange={(e) => setWeekStart(e.target.value)}
                  aria-label="Выбрать дату недели"
                  className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-[#182840]"
                />
              </div>

              {canManage && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowAllTemplate(false)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      !showAllTemplate ? 'bg-[#182840] text-white' : 'text-slate-600'
                    }`}
                  >
                    По графику недели
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllTemplate(true)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      showAllTemplate ? 'bg-[#182840] text-white' : 'text-slate-600'
                    }`}
                  >
                    Все шаблонные пары
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Informational note when groups are on practice / session / vacation on selected week */}
          {!showAllTemplate && inactiveGroups.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-4 py-2.5 text-xs text-slate-600 flex flex-wrap items-center gap-2">
              <Info className="h-4 w-4 text-[#EA580C] shrink-0" />
              <span className="font-semibold text-[#182840]">
                По графику учебного процесса на этой неделе не на теоретическом обучении ({inactiveGroups.length}):
              </span>
              {inactiveGroups.slice(0, 6).map((ig) => (
                <span
                  key={ig.groupName}
                  className="rounded bg-white px-2 py-0.5 border border-slate-200 text-[11px]"
                >
                  <strong>{ig.groupName}</strong> — {ig.statusLabel}
                  {ig.nextTheoryStart
                    ? ` (учёба с ${ig.nextTheoryStart.slice(8, 10)}.${ig.nextTheoryStart.slice(5, 7)})`
                    : ''}
                </span>
              ))}
              {inactiveGroups.length > 6 && (
                <span className="text-[11px] text-slate-400">
                  и ещё {inactiveGroups.length - 6} гр.
                </span>
              )}
            </div>
          )}

          {canManage && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base text-[#182840]">
                  Конструктор расписания (диспетчер)
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitCreateSlot(false);
                  }}
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <StreamSearchPicker
                    streams={builderStreams}
                    value={streamId}
                    onChange={setStreamId}
                    className="sm:col-span-2"
                  />

                  <select
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(Number(e.target.value))}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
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
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {timeSlots.map((ts) => (
                      <option key={ts.slot} value={ts.slot}>
                        {ts.slot} пара ({ts.start}–{ts.end})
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
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value="LECTURE">Лекция</option>
                    <option value="LAB">ЛПЗ</option>
                    <option value="PRACTICE">Практика</option>
                    <option value="SROP">СРОП</option>
                  </select>

                  <Button type="submit" className="w-full">
                    <Plus className="h-4 w-4" />
                    Добавить в сетку
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={gridSearch}
              onChange={(e) => setGridSearch(e.target.value)}
              placeholder="Поиск по сетке: предмет, группа, преподаватель, ауд..."
              className="pl-9 bg-white"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {DAYS.map((day) => {
              const dayItems = visibleSchedules.filter((s) => s.dayOfWeek === day.num);
              const metaDay = weekMeta?.days.find((d) => d.dayOfWeek === day.num);
              return (
                <Card
                  key={day.num}
                  className={`flex flex-col overflow-hidden ${
                    metaDay?.isToday ? 'border-[#EA580C]/60 ring-1 ring-[#EA580C]/20' : 'border-slate-200'
                  }`}
                >
                  <CardHeader
                    className={`py-3 border-b ${
                      metaDay?.isToday
                        ? 'bg-[#FDF2EA]/80 border-[#EA580C]/20'
                        : 'bg-[#F7F9FC] border-slate-200/80'
                    }`}
                  >
                    <CardTitle className="text-sm font-bold text-[#182840] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span>{day.label}</span>
                        {metaDay && (
                          <span className="text-xs font-semibold text-slate-500 tabular-nums">
                            · {metaDay.label}
                          </span>
                        )}
                        {metaDay?.isToday && (
                          <span className="rounded bg-[#182840] px-1.5 py-0.5 text-[9px] font-semibold text-white">
                            Сегодня
                          </span>
                        )}
                      </span>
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
                          className={`rounded-lg border p-3 space-y-1.5 ${
                            s.overlaps && s.overlaps.length > 0
                              ? 'border-amber-300 bg-amber-50/40'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-extrabold text-[#182840] tabular-nums">
                              {s.startTime}–{s.endTime}
                            </span>
                            <div className="flex items-center gap-1">
                              {s.overlaps && s.overlaps.length > 0 && (
                                <Badge
                                  variant="warning"
                                  className="text-[10px]"
                                  title={s.overlaps.join('; ')}
                                >
                                  Накладка
                                </Badge>
                              )}
                              <Badge variant="secondary" className="text-[10px]">
                                {CLASS_TYPE_RU[s.classType] || s.classType}
                              </Badge>
                            </div>
                          </div>

                          <p className="text-sm font-bold text-[#182840] leading-snug">
                            {cleanSubjectDisplayName(s.stream.subject.nameRu)}
                          </p>

                          <p className="text-xs font-semibold text-slate-700">
                            Группа {s.stream.group.name}
                            {s.stream.subgroup > 0 ? ` · Подгр. ${s.stream.subgroup}` : ''}
                          </p>

                          <p className="text-xs text-slate-600 flex items-center gap-1">
                            <UserCheck className="h-3.5 w-3.5 text-[#EA580C] shrink-0" />
                            {s.substituteTeacher ? (
                              <span>
                                <span className="line-through text-slate-400 mr-1">
                                  {s.stream.teacher.fullName}
                                </span>
                                <strong className="text-amber-800">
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
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base">Назначить экзамен в расписание сессии</CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <form onSubmit={createExamSlot} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <StreamSearchPicker
                    streams={builderStreams}
                    value={exStreamId}
                    onChange={setExStreamId}
                    className="sm:col-span-2"
                  />
                  <Input
                    type="date"
                    value={exDate}
                    onChange={(e) => setExDate(e.target.value)}
                    required
                  />
                  <select
                    value={exExaminerId}
                    onChange={(e) => setExExaminerId(e.target.value)}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                  </select>
                  <Input type="time" value={exStart} onChange={(e) => setExStart(e.target.value)} required />
                  <Input type="time" value={exEnd} onChange={(e) => setExEnd(e.target.value)} required />
                  <Input value={exBuilding} onChange={(e) => setExBuilding(e.target.value)} placeholder="Корпус" required />
                  <Input value={exRoom} onChange={(e) => setExRoom(e.target.value)} placeholder="Аудитория" required />
                  <Input
                    value={exType}
                    onChange={(e) => setExType(e.target.value)}
                    placeholder="Форма (Экзамен / Зачёт)"
                    className="sm:col-span-2"
                  />
                  <Button type="submit" className="sm:col-span-2">
                    <Plus className="h-4 w-4" />
                    Добавить экзамен
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <Card className="border-slate-200 overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="bg-[#F7F9FC] border-b text-xs text-slate-500">
                  <tr>
                    <th className="p-3 text-left">Дата и время</th>
                    <th className="p-3 text-left">Группа</th>
                    <th className="p-3 text-left">Дисциплина</th>
                    <th className="p-3 text-left">Экзаменатор</th>
                    <th className="p-3 text-left">Аудитория</th>
                    {canManage && <th className="p-3 text-right" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {exams.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-xs text-slate-400">
                        Экзамены пока не назначены.
                      </td>
                    </tr>
                  ) : (
                    exams.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-[#182840] whitespace-nowrap tabular-nums">
                          {new Date(ex.examDate).toLocaleDateString('ru-RU')} · {ex.startTime}–{ex.endTime}
                        </td>
                        <td className="p-3 font-semibold whitespace-nowrap">{ex.stream.group.name}</td>
                        <td className="p-3">{cleanSubjectDisplayName(ex.stream.subject.nameRu)}</td>
                        <td className="p-3 text-slate-600">{ex.examiner.fullName}</td>
                        <td className="p-3 text-slate-500 whitespace-nowrap">
                          {ex.building}, ауд. {ex.room}
                        </td>
                        {canManage && (
                          <td className="p-3 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-red-600"
                              onClick={() => void deleteExamSlot(ex.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Edit Lesson Dialog */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-[#EA580C]" />
              Редактировать занятие
            </DialogTitle>
          </DialogHeader>
          {editTarget && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitEditSlot(false);
              }}
              className="space-y-3"
            >
              {editError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                  {editError}
                </div>
              )}
              {editOverlapWarning && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                  <p className="font-bold">Накладка: {editOverlapWarning}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void submitEditSlot(true)}
                  >
                    Подтвердить сохранение с накладкой
                  </Button>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Учебный поток</label>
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
                    className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {DAYS.map((d) => (
                      <option key={d.num} value={d.num}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Время пары</label>
                  <select
                    value={editPairNumber}
                    onChange={(e) => setEditPairNumber(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {timeSlots.map((ts) => (
                      <option key={ts.slot} value={ts.slot}>
                        {ts.slot} пара ({ts.start}–{ts.end})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input value={editBuilding} onChange={(e) => setEditBuilding(e.target.value)} required />
                <Input value={editRoom} onChange={(e) => setEditRoom(e.target.value)} required />
              </div>

              <select
                value={editClassType}
                onChange={(e) => setEditClassType(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="LECTURE">Лекция</option>
                <option value="LAB">ЛПЗ</option>
                <option value="PRACTICE">Практика</option>
                <option value="SROP">СРОП</option>
              </select>

              {editTarget.substituteTeacher && (
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editClearSub}
                    onChange={(e) => setEditClearSub(e.target.checked)}
                  />
                  Снять активную замену ({editTarget.substituteTeacher.fullName})
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                  Отмена
                </Button>
                <Button type="submit" disabled={editSaving}>
                  {editSaving ? 'Сохранение...' : 'Сохранить'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Bell Schedule Modal (90 min & Shortened 50 min days) */}
      <Dialog open={timeSlotsModalOpen} onOpenChange={setTimeSlotsModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="h-4.5 w-4.5 text-[#EA580C]" />
              Сетка звонков (90 мин и сокращённые дни)
            </DialogTitle>
          </DialogHeader>
          <TimeSlotsEditor
            compact
            onSaved={(updated, ovr) => {
              setTimeSlots(updated);
              setDayOverrides(ovr);
              void load();
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Substitution Dialog */}
      <Dialog open={Boolean(subTarget)} onOpenChange={(o) => !o && setSubTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Оперативная замена преподавателя</DialogTitle>
          </DialogHeader>
          {subTarget && (
            <form onSubmit={saveSubstitution} className="space-y-3">
              <p className="text-xs text-slate-600">
                {cleanSubjectDisplayName(subTarget.stream.subject.nameRu)} ({subTarget.stream.group.name})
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
              <p className="text-[11px] text-slate-400">
                Замена отображается только в расписании и не влияет на учёт часов вычитки.
              </p>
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
