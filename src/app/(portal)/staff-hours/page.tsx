'use client';

import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  History,
  RotateCcw,
  Search,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { computeSemesterNumber } from '@/lib/semester-number';

interface StaffStreamItem {
  streamId: string;
  groupId: string;
  groupName: string;
  course: number;
  subjectName: string;
  subgroup: number;
  semester: number;
  isPractice: boolean;
  planHours: number;
  scheduledHours: number;
  conductedHours: number;
  remainingHours: number;
}

interface StaffHoursTeacher {
  teacherId: string;
  fullName: string;
  login: string;
  role: string;
  sem1PlanHours: number;
  sem2PlanHours: number;
  practiceHours: number;
  scheduledHours: number;
  conductedHours: number;
  remainingHours: number;
  rate: number;
  streams: StaffStreamItem[];
}

interface HistoryItem {
  id: string;
  createdAt: string;
  actorName: string;
  action: string;
  reason: string;
  documentRef: string;
}

/**
 * Б-69 «Часы сотрудника» и Б-70 «Электронная история» (неизменяемая).
 */
export default function StaffHoursPage() {
  const [tab, setTab] = React.useState<'HOURS' | 'HISTORY'>('HOURS');
  const [teachers, setTeachers] = React.useState<StaffHoursTeacher[]>([]);
  const [history, setHistory] = React.useState<HistoryItem[]>([]);
  const [canEdit, setCanEdit] = React.useState(false);
  const [hoursPerRate, setHoursPerRate] = React.useState(720);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [selectedTeacherId, setSelectedTeacherId] = React.useState<string | null>(null);

  // Edit / Transfer modal state
  const [editStream, setEditStream] = React.useState<StaffStreamItem | null>(null);
  const [editMode, setEditMode] = React.useState<'EDIT' | 'TRANSFER'>('EDIT');
  const [hoursInput, setHoursInput] = React.useState('');
  const [targetTeacherId, setTargetTeacherId] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [docRef, setDocRef] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/staff-hours', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        setTeachers(j.teachers || []);
        setHistory(j.history || []);
        setCanEdit(Boolean(j.canEdit));
        setHoursPerRate(j.hoursPerRate || 720);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const filteredTeachers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => !q || t.fullName.toLowerCase().includes(q));
  }, [teachers, search]);

  const selectedTeacher = React.useMemo(
    () => teachers.find((t) => t.teacherId === selectedTeacherId) || null,
    [teachers, selectedTeacherId]
  );

  async function submitHoursAction() {
    if (!editStream) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload =
        editMode === 'EDIT'
          ? {
              action: 'EDIT_HOURS',
              streamId: editStream.streamId,
              newHours: Number(hoursInput),
              conductedHours: editStream.conductedHours,
              reason,
              documentRef: docRef,
            }
          : {
              action: 'TRANSFER_HOURS',
              streamId: editStream.streamId,
              targetTeacherId,
              transferHours: Number(hoursInput),
              conductedHours: editStream.conductedHours,
              reason,
              documentRef: docRef,
            };

      const res = await fetch('/api/staff-hours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка сохранения');
        return;
      }
      setEditStream(null);
      setReason('');
      setDocRef('');
      setNotice(
        editMode === 'EDIT'
          ? `Часы обновлены (${j.oldHours} → ${j.newHours} ч) и записаны в электронную историю.`
          : `Передано ${j.transferredHours} ч. Проведённые часы и журнал остались у прежнего преподавателя.`
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function revertHistoryEntry(historyId: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/staff-hours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REVERT_CHANGE',
          historyId,
          reason: 'Отмена изменения через электронную историю',
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось отменить изменение');
        return;
      }
      setNotice(`Изменение отменено (возвращено ${j.restoredHours} ч) и зафиксировано новой записью в истории.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <Clock className="h-6 w-6 text-[#EA580C]" />
            Часы сотрудников и электронная история
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Управление нагрузкой, передача оставшихся часов и неизменяемый аудит (норма 1 ставки: {hoursPerRate} ч)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={tab === 'HOURS' ? 'default' : 'outline'}
            onClick={() => setTab('HOURS')}
          >
            Часы преподавателей ({teachers.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'HISTORY' ? 'default' : 'outline'}
            onClick={() => setTab('HISTORY')}
          >
            <History className="h-4 w-4 mr-1" />
            Электронная история ({history.length})
          </Button>
          <Button type="button" size="sm" variant="outline" asChild>
            <a href="/api/staff-hours?export=history">
              <Download className="h-4 w-4 mr-1" />
              Excel истории
            </a>
          </Button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {/* Edit / Transfer panel */}
      {editStream && canEdit && (
        <Card className="border-[#182840] bg-slate-50/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-extrabold text-[#182840]">
              {editMode === 'EDIT' ? 'Изменить часы' : 'Передать оставшиеся часы'}: {editStream.groupName} · {editStream.subjectName}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-slate-600">
              Было: <strong>{editStream.planHours} ч</strong> · Проведено: <strong>{editStream.conductedHours} ч</strong> · Осталось: <strong>{editStream.remainingHours} ч</strong>
            </p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <Input
                type="text"
                inputMode="numeric"
                value={hoursInput}
                onChange={(e) => setHoursInput(e.target.value.replace(/[^\d]/g, ''))}
                placeholder={editMode === 'EDIT' ? 'Новые часы (≥ проведено)' : 'Сколько передать (ч)'}
              />
              {editMode === 'TRANSFER' && (
                <select
                  value={targetTeacherId}
                  onChange={(e) => setTargetTeacherId(e.target.value)}
                  className="h-10 rounded-md border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="">Выберите преподавателя...</option>
                  {teachers
                    .filter((t) => t.teacherId !== selectedTeacher?.teacherId)
                    .map((t) => (
                      <option key={t.teacherId} value={t.teacherId}>
                        {t.fullName}
                      </option>
                    ))}
                </select>
              )}
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Причина изменения (обязательно) *"
              />
              <Input
                value={docRef}
                onChange={(e) => setDocRef(e.target.value)}
                placeholder="№ приказа / служебной (опц.)"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy || !hoursInput || !reason.trim() || (editMode === 'TRANSFER' && !targetTeacherId)}
                className="bg-[#182840] text-white"
                onClick={() => void submitHoursAction()}
              >
                Сохранить с записью в историю
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setEditStream(null)}>
                Отмена
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'HOURS' ? (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск преподавателя..."
              className="pl-9 h-9 text-xs"
            />
          </div>

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-slate-500 uppercase">
                  <tr>
                    <th className="p-2.5 text-left">Преподаватель</th>
                    <th className="p-2.5 text-right">1 полуг.</th>
                    <th className="p-2.5 text-right">2 полуг.</th>
                    <th className="p-2.5 text-right">Практика</th>
                    <th className="p-2.5 text-right">Поставлено</th>
                    <th className="p-2.5 text-right">Проведено</th>
                    <th className="p-2.5 text-right">Осталось</th>
                    <th className="p-2.5 text-right">Ставка</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500">Загрузка...</td>
                    </tr>
                  ) : (
                    filteredTeachers.map((t) => {
                      const open = selectedTeacherId === t.teacherId;
                      return (
                        <React.Fragment key={t.teacherId}>
                          <tr
                            onClick={() => setSelectedTeacherId(open ? null : t.teacherId)}
                            className={`cursor-pointer hover:bg-slate-50 ${open ? 'bg-blue-50/50' : ''}`}
                          >
                            <td className="p-2.5 font-bold text-[#182840]">{t.fullName}</td>
                            <td className="p-2.5 text-right">{t.sem1PlanHours}</td>
                            <td className="p-2.5 text-right">{t.sem2PlanHours}</td>
                            <td className="p-2.5 text-right text-emerald-700">{t.practiceHours || '—'}</td>
                            <td className="p-2.5 text-right">{t.scheduledHours}</td>
                            <td className="p-2.5 text-right">{t.conductedHours}</td>
                            <td className="p-2.5 text-right font-semibold">{t.remainingHours}</td>
                            <td className="p-2.5 text-right">
                              <Badge variant={t.rate > 1.5 ? 'warning' : 'secondary'}>{t.rate}</Badge>
                            </td>
                          </tr>
                          {open && (
                            <tr>
                              <td colSpan={8} className="p-3 bg-slate-50/80">
                                <div className="space-y-1.5">
                                  {t.streams.map((s) => (
                                    <div
                                      key={s.streamId}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                                    >
                                      <div>
                                        <span className="font-bold text-[#182840]">{s.groupName}</span>{' '}
                                        <span className="text-slate-500">
                                          ({computeSemesterNumber(s.course, s.semester === 2 ? 2 : 1)} сем.
                                          {s.subgroup > 0 ? `, подгр. ${s.subgroup}` : ''})
                                        </span>{' '}
                                        · {s.subjectName}
                                        {s.isPractice && (
                                          <Badge variant="success" className="ml-1.5 text-[10px]">
                                            Практика
                                          </Badge>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-3">
                                        <span className="text-slate-600">
                                          План: <strong>{s.planHours}</strong> · Проведено: <strong>{s.conductedHours}</strong> · Осталось: <strong>{s.remainingHours}</strong>
                                        </span>
                                        {canEdit && (
                                          <div className="flex items-center gap-1">
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              className="h-7 text-[11px]"
                                              onClick={() => {
                                                setEditMode('EDIT');
                                                setEditStream(s);
                                                setHoursInput(String(s.planHours));
                                              }}
                                            >
                                              <Edit3 className="h-3 w-3 mr-1" />
                                              Изменить
                                            </Button>
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              className="h-7 text-[11px]"
                                              onClick={() => {
                                                setEditMode('TRANSFER');
                                                setEditStream(s);
                                                setHoursInput(String(s.remainingHours));
                                              }}
                                            >
                                              <ArrowRightLeft className="h-3 w-3 mr-1" />
                                              Передать
                                            </Button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-500 uppercase">
                <tr>
                  <th className="p-2.5 text-left">Дата и время</th>
                  <th className="p-2.5 text-left">Кто изменил</th>
                  <th className="p-2.5 text-left">Изменение</th>
                  <th className="p-2.5 text-left">Причина / Документ</th>
                  {canEdit && <th className="p-2.5 text-right">Действие</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500">
                      Записей об изменении часов пока нет.
                    </td>
                  </tr>
                ) : (
                  history.map((h) => (
                    <tr key={h.id}>
                      <td className="p-2.5 whitespace-nowrap text-slate-600">
                        {new Date(h.createdAt).toLocaleString('ru-RU')}
                      </td>
                      <td className="p-2.5 font-semibold text-[#182840]">{h.actorName}</td>
                      <td className="p-2.5 text-slate-800">{h.action}</td>
                      <td className="p-2.5 text-slate-600">
                        {h.reason}
                        {h.documentRef ? ` (док. ${h.documentRef})` : ''}
                      </td>
                      {canEdit && (
                        <td className="p-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={busy}
                            onClick={() => void revertHistoryEntry(h.id)}
                          >
                            <RotateCcw className="h-3 w-3 mr-1" />
                            Отменить
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
