'use client';

import { FileCheck2, FileSpreadsheet } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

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

const ORDER_LABELS: Record<string, string> = {
  ENROLLMENT: 'О зачислении',
  COURSE_TRANSFER: 'О переводе на следующий курс',
  GROUP_TRANSFER: 'О переводе в другую группу',
  ACADEMIC_LEAVE: 'Об академическом отпуске',
  EXPULSION: 'Об отчислении',
  REINSTATEMENT: 'О восстановлении',
};

export default function OrdersPage() {
  const [orders, setOrders] = React.useState<OrderRecord[]>([]);
  const [students, setStudents] = React.useState<
    Array<{ id: string; course: number; status: string; user: { fullName: string; iin: string }; group: { name: string } }>
  >([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string }>>([]);

  const [number, setNumber] = React.useState('');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [type, setType] = React.useState('GROUP_TRANSFER');
  const [reason, setReason] = React.useState('');
  const [selectedStudentId, setSelectedStudentId] = React.useState('');
  const [toGroupId, setToGroupId] = React.useState('');
  const [toCourse, setToCourse] = React.useState(2);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/orders', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setOrders(json.orders || []);
      setStudents(json.students || []);
      setGroups(json.groups || []);
      if (!selectedStudentId && json.students[0]) setSelectedStudentId(json.students[0].id);
      if (!toGroupId && json.groups[0]) setToGroupId(json.groups[0].id);
    }
  }, [selectedStudentId, toGroupId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        number,
        date,
        type,
        reason,
        studentIds: [selectedStudentId],
        toGroupId: ['GROUP_TRANSFER', 'ENROLLMENT', 'REINSTATEMENT'].includes(type)
          ? toGroupId
          : undefined,
        toCourse: type === 'COURSE_TRANSFER' ? toCourse : undefined,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка проведения приказа');
      return;
    }
    setNotice(`Приказ ${number} атомарно проведен, статус студента обновлен.`);
    setNumber('');
    setReason('');
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <FileSpreadsheet className="h-6 w-6 text-etec-600" />
          Приказы по движению контингента
        </h1>
        <p className="text-sm text-slate-600">
          Атомарное обновление статуса, курса и учебной группы с сохранением истории приказов и аудита
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <Card className="border-etec-200">
        <CardHeader>
          <CardTitle className="text-base">Провести новый приказ</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitOrder} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="Номер приказа (напр. № 301-П)"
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

            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
            >
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.user.fullName} ({st.group.name} • {st.status})
                </option>
              ))}
            </select>

            {['GROUP_TRANSFER', 'ENROLLMENT', 'REINSTATEMENT'].includes(type) && (
              <select
                value={toGroupId}
                onChange={(e) => setToGroupId(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    В группу: {g.name}
                  </option>
                ))}
              </select>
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
              placeholder="Основание приказа (заявление, протокол...)"
              className="sm:col-span-2 lg:col-span-3"
              required
            />
            <Button type="submit" className="sm:col-span-2 lg:col-span-1">
              <FileCheck2 className="h-4 w-4" />
              Провести приказ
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
                  <Badge variant="default">{o.number}</Badge>
                  <Badge variant="secondary">{ORDER_LABELS[o.type] || o.type}</Badge>
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(o.date).toLocaleDateString('ru-RU')} • {o.creator.fullName}
                </span>
              </div>
              <p className="text-sm text-slate-700">{o.reason}</p>
              <div className="space-y-1 pt-1">
                {o.items.map((it) => (
                  <div key={it.id} className="text-xs bg-slate-50 rounded-lg px-3 py-1.5 text-slate-700">
                    <strong>{it.student.user.fullName}</strong> (ИИН {it.student.user.iin}):{' '}
                    {it.fromGroup?.name || '—'} → {it.toGroup?.name || '—'} • Курс {it.fromCourse} → {it.toCourse} • Статус {it.fromStatus} → <strong>{it.toStatus}</strong>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
