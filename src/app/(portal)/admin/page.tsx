'use client';

import { Database, Download, Settings, Shield, UserPlus } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AdminData {
  users: Array<{
    id: string;
    iin: string;
    login: string;
    email: string;
    role: string;
    fullName: string;
    isActive: boolean;
  }>;
  settings: Array<{ key: string; value: string; description: string | null }>;
  auditLogs: Array<{
    id: string;
    entityType: string;
    action: string;
    reason: string | null;
    documentRef: string | null;
    createdAt: string;
    actor: { fullName: string };
    approver: { fullName: string } | null;
  }>;
}

export default function AdminPage() {
  const [data, setData] = React.useState<AdminData | null>(null);
  const [lockHours, setLockHours] = React.useState('48');
  const [notice, setNotice] = React.useState('');

  // Create user form
  const [iin, setIin] = React.useState('');
  const [login, setLogin] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [role, setRole] = React.useState('TEACHER');
  const [linkedStudentIin, setLinkedStudentIin] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/admin', { cache: 'no-store' });
    if (res.ok) {
      const j: AdminData = await res.json();
      setData(j);
      const lh = j.settings.find((s) => s.key === 'grade_lock_hours');
      if (lh) setLockHours(lh.value);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function saveLockHours(e: React.FormEvent) {
    e.preventDefault();
    await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'UPDATE_SETTING',
        key: 'grade_lock_hours',
        value: lockHours,
      }),
    });
    setNotice(`Таймер Grade-Lock обновлен: ${lockHours} ч.`);
    await load();
  }

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'CREATE_USER',
        iin,
        login,
        email,
        fullName,
        role,
        linkedStudentIin: role === 'PARENT' ? linkedStudentIin : undefined,
      }),
    });
    if (res.ok) {
      setNotice(`Учетная запись ${login} (${role}) создана.`);
      setIin('');
      setLogin('');
      setEmail('');
      setFullName('');
      setLinkedStudentIin('');
      await load();
    }
  }

  async function toggleUser(userId: string, isActive: boolean) {
    await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'TOGGLE_USER', userId, isActive }),
    });
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Settings className="h-6 w-6 text-etec-600" />
            Панель суперадминистратора (IT-отдел)
          </h1>
          <p className="text-sm text-slate-600">
            Учетные записи, настройка периода Grade-Lock, резервное копирование и журнал аудита
          </p>
        </div>
        <Button variant="outline" asChild>
          <a href="/api/admin?backup=1">
            <Download className="h-4 w-4 text-etec-600" />
            Экспорт резервной копии БД
          </a>
        </Button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-5 w-5 text-etec-600" />
              Параметры Grade-Lock
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveLockHours} className="space-y-3">
              <label className="text-xs font-semibold text-slate-600 block">
                Блокировка ячеек журнала через (часов с даты занятия):
              </label>
              <Input
                type="number"
                min={1}
                max={720}
                value={lockHours}
                onChange={(e) => setLockHours(e.target.value)}
              />
              <Button type="submit" className="w-full">
                Сохранить параметр
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 border-etec-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserPlus className="h-5 w-5 text-etec-600" />
              Создать учетную запись (вкл. привязку родителя к ИИН)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={createUser} className="grid gap-3 sm:grid-cols-2">
              <Input
                value={iin}
                onChange={(e) => setIin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="ИИН (12 цифр)"
                required
              />
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="ФИО" required />
              <Input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Логин" required />
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" required />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="TEACHER">TEACHER (Преподаватель / Куратор)</option>
                <option value="DEPT_HEAD">DEPT_HEAD (Зав. отделением)</option>
                <option value="REGISTRAR">REGISTRAR (Офис-регистратор)</option>
                <option value="DISPATCHER">DISPATCHER (Диспетчер расписания)</option>
                <option value="DIRECTOR">DIRECTOR (Директор колледжа)</option>
                <option value="PARENT">PARENT (Родитель)</option>
                <option value="ADMIN">ADMIN (Суперадмин)</option>
              </select>
              {role === 'PARENT' && (
                <Input
                  value={linkedStudentIin}
                  onChange={(e) => setLinkedStudentIin(e.target.value)}
                  placeholder="ИИН студента для привязки"
                  required
                />
              )}
              <Button type="submit">Создать аккаунт</Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden border-slate-200">
        <CardHeader className="bg-slate-50 py-3 border-b">
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-5 w-5 text-etec-600" />
            Учетные записи Системы ({data?.users.length || 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-etec-50/70 text-xs text-etec-900">
                <th className="p-3 text-left">ФИО / Email</th>
                <th className="p-3 text-left">ИИН / Логин</th>
                <th className="p-3 text-center">Роль</th>
                <th className="p-3 text-center">Статус</th>
                <th className="p-3 text-center">Действие</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data?.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="p-3">
                    <p className="font-bold text-slate-900">{u.fullName}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="p-3 text-xs">
                    {u.iin} • <strong>{u.login}</strong>
                  </td>
                  <td className="p-3 text-center">
                    <Badge variant="secondary">{u.role}</Badge>
                  </td>
                  <td className="p-3 text-center">
                    <Badge variant={u.isActive ? 'success' : 'destructive'}>
                      {u.isActive ? 'Активен' : 'Заблокирован'}
                    </Badge>
                  </td>
                  <td className="p-3 text-center">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void toggleUser(u.id, !u.isActive)}
                    >
                      {u.isActive ? 'Отключить' : 'Включить'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
