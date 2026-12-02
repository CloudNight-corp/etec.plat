'use client';

import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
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

export default function SchedulePage() {
  const [role, setRole] = React.useState('');
  const [schedules, setSchedules] = React.useState<ScheduleCardItem[]>([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string }>>([]);
  const [streams, setStreams] = React.useState<
    Array<{ id: string; code: string; subject: { nameRu: string }; group: { name: string }; teacher: { fullName: string } }>
  >([]);
  const [teachers, setTeachers] = React.useState<Array<{ id: string; fullName: string }>>([]);
  const [groupId, setGroupId] = React.useState('');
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

  // Substitution modal
  const [subTarget, setSubTarget] = React.useState<ScheduleCardItem | null>(null);
  const [subTeacherId, setSubTeacherId] = React.useState('');
  const [subDate, setSubDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [subNote, setSubNote] = React.useState('');

  const currentParity = getCurrentWeekParity();

  const load = React.useCallback(async () => {
    const [meRes, schRes] = await Promise.all([
      fetch('/api/auth/me'),
      fetch(`/api/schedules${groupId ? `?groupId=${groupId}` : ''}`, { cache: 'no-store' }),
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
      if (!streamId && data.streams?.[0]) setStreamId(data.streams[0].id);
      if (!subTeacherId && data.teachers?.[0]) setSubTeacherId(data.teachers[0].id);
    }
  }, [groupId, streamId, subTeacherId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const canManage = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canApprove = ['DEPT_HEAD', 'ADMIN'].includes(role);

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
    if (parityFilter === 'ALL') return true;
    return s.weekType === 'ALL' || s.weekType === parityFilter;
  });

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

      {canManage && (
        <Card className="border-etec-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Конструктор расписания (с автоматической проверкой накладок)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={createSlot} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={streamId}
                onChange={(e) => setStreamId(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm lg:col-span-2"
              >
                {streams.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.group.name} • {st.subject.nameRu} ({st.teacher.fullName}) [{st.code}]
                  </option>
                ))}
              </select>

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
                {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                  <option key={p} value={p}>
                    {p} пара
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

              <select
                value={weekType}
                onChange={(e) => setWeekType(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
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
                        <span className="text-xs font-extrabold text-etec-700">
                          {s.pairNumber} пара • {s.startTime}–{s.endTime}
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
