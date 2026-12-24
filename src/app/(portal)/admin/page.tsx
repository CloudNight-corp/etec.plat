'use client';

import { Database, Download, ExternalLink, Globe, Search, Settings, Shield, UserPlus } from 'lucide-react';
import * as React from 'react';
import { AdminCollegeManager } from '@/components/admin-college-manager';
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
  const [yandexCode, setYandexCode] = React.useState('');
  const [googleCode, setGoogleCode] = React.useState('');
  const [seoSaving, setSeoSaving] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [userSearch, setUserSearch] = React.useState('');
  const [userGroupFilter, setUserGroupFilter] = React.useState<'STAFF' | 'STUDENTS' | 'ALL'>('STAFF');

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
      const yc = j.settings.find((s) => s.key === 'seo_yandex_verification');
      if (yc) setYandexCode(yc.value);
      const gc = j.settings.find((s) => s.key === 'seo_google_verification');
      if (gc) setGoogleCode(gc.value);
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

  async function saveSeoVerification(e: React.FormEvent) {
    e.preventDefault();
    setSeoSaving(true);
    try {
      await Promise.all([
        fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'UPDATE_SETTING',
            key: 'seo_yandex_verification',
            value: yandexCode.trim(),
          }),
        }),
        fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'UPDATE_SETTING',
            key: 'seo_google_verification',
            value: googleCode.trim(),
          }),
        }),
      ]);
      setNotice('Коды верификации Яндекс Вебмастер и Google Search Console сохранены и сразу активны в <head> сайта.');
      await load();
    } finally {
      setSeoSaving(false);
    }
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

  async function resetUserPassword(userId: string, fullName: string, loginName: string) {
    if (
      !window.confirm(
        `Сбросить пароль для ${fullName} (${loginName}) на стартовый Etec2026! с обязательной сменой при входе?`
      )
    ) {
      return;
    }
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'RESET_PASSWORD', userId }),
    });
    if (res.ok) {
      setNotice(
        `Пароль для ${fullName} (${loginName}) сброшен на Etec2026!. При следующем входе система попросит задать новый пароль.`
      );
      await load();
    }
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

      {/* College Management: Teachers, Assigned Subjects/Streams & Subject Catalog */}
      <AdminCollegeManager onGlobalNotice={setNotice} />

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

      {/* SEO & Search Engines Verification (Yandex Webmaster & Google Search Console) */}
      <Card className="border-etec-200">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Globe className="h-5 w-5 text-etec-600" />
              SEO-индексация: Яндекс Вебмастер и Google Search Console
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href="/robots.txt"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
              >
                robots.txt <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
              >
                sitemap.xml <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="https://webmaster.yandex.ru"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100"
              >
                Яндекс Вебмастер <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="https://search.google.com/search-console"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-800 hover:bg-blue-100"
              >
                Google Search Console <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveSeoVerification} className="grid gap-3 md:grid-cols-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Код подтверждения Яндекс Вебмастер (<code className="text-[11px]">yandex-verification</code>)
              </label>
              <Input
                value={yandexCode}
                onChange={(e) => setYandexCode(e.target.value)}
                placeholder="Вставьте значение content из мета-тега Яндекса"
                className="bg-white font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Код подтверждения Google Search Console (<code className="text-[11px]">google-site-verification</code>)
              </label>
              <Input
                value={googleCode}
                onChange={(e) => setGoogleCode(e.target.value)}
                placeholder="Вставьте значение content из мета-тега Google"
                className="bg-white font-mono text-xs"
              />
            </div>
            <Button type="submit" disabled={seoSaving}>
              {seoSaving ? 'Сохранение...' : 'Сохранить SEO-коды'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-slate-200">
        <CardHeader className="bg-slate-50 py-3 border-b space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-5 w-5 text-etec-600" />
              Учетные записи Системы ({data?.users.length || 0})
            </CardTitle>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  ['STAFF', 'Сотрудники'],
                  ['STUDENTS', 'Студенты'],
                  ['ALL', 'Все'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setUserGroupFilter(val)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    userGroupFilter === val
                      ? 'bg-[#182840] text-white'
                      : 'text-slate-600 hover:text-[#182840]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Поиск по ФИО, логину (например serikbaeva.m) или ИИН..."
              className="h-9 pl-9 bg-white text-xs"
            />
          </div>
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
              {(data?.users || [])
                .filter((u) => {
                  if (userGroupFilter === 'STAFF' && (u.role === 'STUDENT' || u.role === 'PARENT')) {
                    return false;
                  }
                  if (userGroupFilter === 'STUDENTS' && u.role !== 'STUDENT') {
                    return false;
                  }
                  const q = userSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    u.fullName.toLowerCase().includes(q) ||
                    u.login.toLowerCase().includes(q) ||
                    u.iin.includes(q) ||
                    u.email.toLowerCase().includes(q)
                  );
                })
                .slice(0, 120)
                .map((u) => (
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
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void resetUserPassword(u.id, u.fullName, u.login)}
                      >
                        Сбросить пароль
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void toggleUser(u.id, !u.isActive)}
                      >
                        {u.isActive ? 'Отключить' : 'Включить'}
                      </Button>
                    </div>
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
