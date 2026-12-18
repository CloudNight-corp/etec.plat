'use client';

import { AlertTriangle, FileCheck2, FileSpreadsheet, Paperclip } from 'lucide-react';
import * as React from 'react';
import { CourseGroupPicker } from '@/components/course-group-picker';
import { StudentSearchPicker } from '@/components/student-search-picker';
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
import { formatOrderNumber, labelStudentStatus } from '@/lib/labels';

interface OrderItemView {
  id: string;
  fromCourse: number | null;
  toCourse: number | null;
  fromStatus: string | null;
  toStatus: string | null;
  student: { user: { fullName: string; iin: string } };
  fromGroup: { name: string } | null;
  toGroup: { name: string } | null;
}

interface OrderRecord {
  id: string;
  number: string;
  date: string;
  type: string;
  reason: string;
  creator: { fullName: string };
  items: OrderItemView[];
}

interface SpecialtyOption {
  id: string;
  code: string;
  nameRu: string;
}

interface GroupOption {
  id: string;
  name: string;
  course?: number;
  specialtyId?: string;
  specialty?: SpecialtyOption;
}

const ORDER_LABELS: Record<string, string> = {
  ENROLLMENT: 'О зачислении',
  COURSE_TRANSFER: 'О переводе на следующий курс',
  GROUP_TRANSFER: 'О переводе в другую группу',
  SPECIALTY_TRANSFER: 'О переводе на другую специальность',
  ACADEMIC_LEAVE: 'Об академическом отпуске',
  EXPULSION: 'Об отчислении',
  REINSTATEMENT: 'О восстановлении',
};

export default function OrdersPage() {
  const [orders, setOrders] = React.useState<OrderRecord[]>([]);
  const [students, setStudents] = React.useState<
    Array<{
      id: string;
      course: number;
      status: string;
      user: { fullName: string; iin: string };
      group: { id: string; name: string };
      specialty?: SpecialtyOption;
    }>
  >([]);
  const [groups, setGroups] = React.useState<GroupOption[]>([]);
  const [specialties, setSpecialties] = React.useState<SpecialtyOption[]>([]);

  const [number, setNumber] = React.useState('');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [type, setType] = React.useState('GROUP_TRANSFER');
  const [reason, setReason] = React.useState('');
  const [attachmentNote, setAttachmentNote] = React.useState('');
  const [selectedStudentId, setSelectedStudentId] = React.useState('');
  const [toSpecialtyId, setToSpecialtyId] = React.useState('');
  const [toGroupId, setToGroupId] = React.useState('');
  const [toCourse, setToCourse] = React.useState(2);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/orders', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setOrders(json.orders || []);
      setStudents(json.students || []);
      setGroups(json.groups || []);
      setSpecialties(json.specialties || []);
      if (!selectedStudentId && json.students?.[0]) setSelectedStudentId(json.students[0].id);
      if (!toGroupId && json.groups?.[0]) setToGroupId(json.groups[0].id);
      if (!toSpecialtyId && json.specialties?.[0]) setToSpecialtyId(json.specialties[0].id);
    }
  }, [selectedStudentId, toGroupId, toSpecialtyId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const studentOptions = React.useMemo(
    () =>
      students.map((st) => ({
        id: st.id,
        fullName: st.user.fullName,
        iin: st.user.iin,
        groupId: st.group.id,
        groupName: st.group.name,
        status: st.status,
        course: st.course,
      })),
    [students]
  );

  // Groups filtered by chosen specialty when type === 'SPECIALTY_TRANSFER'
  const specialtyGroups = React.useMemo(() => {
    if (!toSpecialtyId) return groups;
    const matched = groups.filter(
      (g) => g.specialtyId === toSpecialtyId || g.specialty?.id === toSpecialtyId
    );
    return matched.length > 0 ? matched : groups;
  }, [groups, toSpecialtyId]);

  function handleSpecialtyChange(nextSpecId: string) {
    setToSpecialtyId(nextSpecId);
    const matching = groups.filter(
      (g) => g.specialtyId === nextSpecId || g.specialty?.id === nextSpecId
    );
    if (matching[0]) {
      setToGroupId(matching[0].id);
      if (matching[0].course) setToCourse(matching[0].course);
    }
  }

  function handleGroupChange(nextGroupId: string) {
    setToGroupId(nextGroupId);
    const g = groups.find((x) => x.id === nextGroupId);
    if (g?.specialty?.id && type === 'SPECIALTY_TRANSFER') {
      setToSpecialtyId(g.specialty.id);
    }
    if (g?.course && type === 'SPECIALTY_TRANSFER') {
      setToCourse(g.course);
    }
  }

  const selectedStudent = students.find((s) => s.id === selectedStudentId) || null;
  const targetGroup = groups.find((g) => g.id === toGroupId) || null;
  const targetSpecialty = specialties.find((sp) => sp.id === toSpecialtyId) || targetGroup?.specialty || null;

  function openConfirmation(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!selectedStudentId) {
      setError('Выберите обучающегося');
      return;
    }
    setConfirmOpen(true);
  }

  async function executeOrder() {
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const fullReason = attachmentNote.trim()
        ? `${reason.trim()} (Основание: ${attachmentNote.trim()})`
        : reason.trim();

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          number: number.replace(/№+/g, '').trim(),
          date,
          type,
          reason: fullReason,
          studentIds: [selectedStudentId],
          toGroupId: [
            'GROUP_TRANSFER',
            'SPECIALTY_TRANSFER',
            'ENROLLMENT',
            'REINSTATEMENT',
          ].includes(type)
            ? toGroupId
            : undefined,
          toSpecialtyId: type === 'SPECIALTY_TRANSFER' ? toSpecialtyId : undefined,
          toCourse:
            type === 'COURSE_TRANSFER' || type === 'SPECIALTY_TRANSFER'
              ? toCourse
              : undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка проведения приказа');
        return;
      }
      setConfirmOpen(false);
      setNotice(`Приказ ${formatOrderNumber(number)} проведён, данные обучающегося обновлены.`);
      setNumber('');
      setReason('');
      setAttachmentNote('');
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
          <FileSpreadsheet className="h-6 w-6 text-[#EA580C]" />
          Приказы по контингенту
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
          Оформление переводов (в т.ч. на другую специальность), академических отпусков, отчислений и восстановлений с сохранением истории
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <Card className="border-slate-200">
        <CardHeader className="border-b border-slate-100 pb-3">
          <CardTitle className="text-base text-[#182840]">Оформить новый приказ</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <form onSubmit={openConfirmation} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="Номер приказа (напр., 301-П)"
              required
            />
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold"
            >
              {Object.entries(ORDER_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>

            <div className="sm:col-span-2 lg:col-span-3">
              <StudentSearchPicker
                students={studentOptions}
                value={selectedStudentId}
                onChange={setSelectedStudentId}
                placeholder="Поиск обучающегося по ФИО или ИИН..."
              />
            </div>

            {type === 'SPECIALTY_TRANSFER' && (
              <>
                <select
                  value={toSpecialtyId}
                  onChange={(e) => handleSpecialtyChange(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold sm:col-span-2"
                >
                  {specialties.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      Новая спец.: {sp.code} — {sp.nameRu}
                    </option>
                  ))}
                </select>
                <select
                  value={toGroupId}
                  onChange={(e) => handleGroupChange(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold"
                >
                  {specialtyGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      Группа: {g.name} ({g.course} курс)
                    </option>
                  ))}
                </select>
              </>
            )}

            {['GROUP_TRANSFER', 'ENROLLMENT', 'REINSTATEMENT'].includes(type) && (
              <CourseGroupPicker
                groups={groups}
                value={toGroupId}
                onChange={setToGroupId}
                mode="select"
              />
            )}

            {type === 'COURSE_TRANSFER' && (
              <select
                value={toCourse}
                onChange={(e) => setToCourse(Number(e.target.value))}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {[1, 2, 3, 4].map((c) => (
                  <option key={c} value={c}>
                    Перевести на {c} курс
                  </option>
                ))}
              </select>
            )}

            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Причина / содержание приказа..."
              className="sm:col-span-2"
              required
            />

            <div className="relative sm:col-span-2">
              <Paperclip className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={attachmentNote}
                onChange={(e) => setAttachmentNote(e.target.value)}
                placeholder="Документ-основание (скан заявления, протокол педсовета №...)"
                className="pl-9"
              />
            </div>

            <Button type="submit" className="w-full">
              <FileCheck2 className="h-4 w-4" />
              Проверить и провести
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {orders.map((o) => (
          <Card key={o.id} className="border-slate-200">
            <CardContent className="p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="default">{formatOrderNumber(o.number)}</Badge>
                  <Badge variant="secondary">{ORDER_LABELS[o.type] || o.type}</Badge>
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(o.date).toLocaleDateString('ru-RU')} · {o.creator.fullName}
                </span>
              </div>
              <p className="text-sm text-slate-700">{o.reason}</p>
              <div className="space-y-1 pt-1">
                {o.items.map((it) => (
                  <div
                    key={it.id}
                    className="text-xs bg-[#F7F9FC] rounded-md border border-slate-100 px-3 py-2 text-slate-700"
                  >
                    <strong className="text-[#182840]">{it.student.user.fullName}</strong> (ИИН{' '}
                    {it.student.user.iin}):{' '}
                    {it.fromGroup?.name || it.toGroup?.name ? (
                      <span className="font-semibold">
                        {it.fromGroup?.name || '—'} → {it.toGroup?.name || it.fromGroup?.name || '—'}
                      </span>
                    ) : null}
                    {it.fromCourse && it.toCourse && it.fromCourse !== it.toCourse
                      ? ` · Курс ${it.fromCourse} → ${it.toCourse}`
                      : ''}
                    {it.fromStatus || it.toStatus ? (
                      <>
                        {' '}
                        · Статус: {labelStudentStatus(it.fromStatus)} →{' '}
                        <strong>{labelStudentStatus(it.toStatus)}</strong>
                      </>
                    ) : null}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Confirmation Dialog (TZ 2.3 & 5.2: Irreversible actions require Check -> Confirm) */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#182840]">
              <AlertTriangle className="h-4.5 w-4.5 text-[#EA580C]" />
              Проверьте данные приказа
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5 text-xs text-slate-700">
            <p>
              <strong>Номер и дата:</strong> {formatOrderNumber(number)} от{' '}
              {new Date(`${date}T00:00:00`).toLocaleDateString('ru-RU')}
            </p>
            <p>
              <strong>Тип приказа:</strong> {ORDER_LABELS[type] || type}
            </p>
            {selectedStudent && (
              <p>
                <strong>Обучающийся:</strong> {selectedStudent.user.fullName} (
                {selectedStudent.group.name}, текущий статус:{' '}
                {labelStudentStatus(selectedStudent.status)})
              </p>
            )}
            {type === 'SPECIALTY_TRANSFER' && targetSpecialty && (
              <p>
                <strong>Перевод на специальность:</strong>{' '}
                {selectedStudent?.specialty
                  ? `${selectedStudent.specialty.code} ${selectedStudent.specialty.nameRu}`
                  : '—'}{' '}
                →{' '}
                <strong>
                  {targetSpecialty.code} {targetSpecialty.nameRu}
                </strong>
              </p>
            )}
            {['GROUP_TRANSFER', 'SPECIALTY_TRANSFER', 'ENROLLMENT', 'REINSTATEMENT'].includes(
              type
            ) &&
              targetGroup && (
                <p>
                  <strong>Перевод в группу:</strong> {selectedStudent?.group.name} →{' '}
                  <strong>{targetGroup.name}</strong>
                </p>
              )}
            <p>
              <strong>Основание:</strong> {reason}
              {attachmentNote ? ` (${attachmentNote})` : ''}
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
              Отмена
            </Button>
            <Button
              type="button"
              variant={type === 'EXPULSION' ? 'destructive' : 'default'}
              disabled={submitting}
              onClick={() => void executeOrder()}
            >
              {submitting ? 'Проведение...' : 'Подтвердить и провести'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
