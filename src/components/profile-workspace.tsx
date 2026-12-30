'use client';

import {
  Camera,
  ChevronRight,
  KeyRound,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ProfileResponse {
  smtpReady: boolean;
  profile: {
    id: string;
    fullName: string;
    fullNameKk?: string | null;
    positionRu?: string | null;
    positionKk?: string | null;
    canSelfEditIdentity?: boolean;
    login: string;
    role: string;
    maskedIin: string;
    email: string | null;
    emailVerified: boolean;
    backupEmail: string | null;
    phone: string | null;
    avatarUrl: string | null;
    preferredLocale: string;
    passwordChangedAt: string | null;
  };
  studentData: {
    groupName: string;
    course: number;
    subgroup: number;
    fundingType: string;
    specialtyCode: string;
    specialtyName: string;
    changeRequests: Array<{
      id: string;
      requestNumber: string;
      category: string;
      serviceName: string;
      comment: string | null;
      status: string;
      resultNote: string | null;
      createdAt: string;
    }>;
    availableGroups: Array<{ id: string; name: string }>;
    availableSpecialties: Array<{ id: string; code: string; nameRu: string }>;
  } | null;
  teacherData: {
    curatedGroups: string[];
    streams: Array<{ id: string; groupName: string; subjectName: string; semester: number }>;
  } | null;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'ET';
}

/**
 * Unified Profile Workspace (Stage 4, mockup p. 19) for Students (1-col) & Teachers (2-col up to 960px).
 */
export function ProfileWorkspace() {
  const [data, setData] = React.useState<ProfileResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // Active BottomSheet modal
  const [sheet, setSheet] = React.useState<
    null | 'PHONE' | 'EMAIL' | 'PASSWORD' | 'ADMIN_EDIT' | 'REQUEST_FIO' | 'REQUEST_GROUP' | 'REQUEST_SPECIALTY'
  >(null);

  const [editFullName, setEditFullName] = React.useState('');
  const [editFullNameKk, setEditFullNameKk] = React.useState('');
  const [editPositionRu, setEditPositionRu] = React.useState('');
  const [editPositionKk, setEditPositionKk] = React.useState('');
  const [editPhone, setEditPhone] = React.useState('');
  const [editEmail, setEditEmail] = React.useState('');
  const [editPassword, setEditPassword] = React.useState('');

  const [phoneVal, setPhoneVal] = React.useState('');
  const [emailVal, setEmailVal] = React.useState('');
  const [emailCode, setEmailCode] = React.useState('');
  const [emailCodeSent, setEmailCodeSent] = React.useState(false);
  const [curPwd, setCurPwd] = React.useState('');
  const [newPwd, setNewPwd] = React.useState('');
  const [confPwd, setConfPwd] = React.useState('');
  const [reqDesired, setReqDesired] = React.useState('');
  const [reqReason, setReqReason] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/profile', { cache: 'no-store' });
      if (res.ok) {
        const j = (await res.json()) as ProfileResponse;
        setData(j);
        setPhoneVal(j.profile.phone || '');
        setEmailVal(j.profile.email || '');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function postProfile(payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Ошибка сохранения.');
        return false;
      }
      setNotice(j.message || 'Сохранено.');
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Размер фото не должен превышать 5 МБ.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void postProfile({ action: 'UPLOAD_AVATAR', dataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  }

  if (loading || !data) {
    return <div className="p-8 text-center text-sm text-slate-500">Загрузка профиля...</div>;
  }

  const p = data.profile;
  const isStudent = p.role === 'STUDENT';

  return (
    <div className="mx-auto max-w-[960px] space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-[#182840]">Профиль</h1>
        {data.studentData && (
          <Badge variant={data.studentData.fundingType === 'STATE_GRANT' ? 'success' : 'secondary'}>
            {data.studentData.fundingType === 'STATE_GRANT' ? 'Грант' : 'Платное'}
          </Badge>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      <div className={`grid grid-cols-1 gap-5 ${!isStudent ? 'md:grid-cols-3' : ''}`}>
        {/* Left/Top Identity Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 flex items-center md:flex-col md:text-center gap-4 h-fit">
          <div className="relative shrink-0">
            {p.avatarUrl ? (
              <img
                src={p.avatarUrl}
                alt={p.fullName}
                className="h-20 w-20 rounded-full object-cover border-2 border-slate-200"
              />
            ) : (
              <div className="h-20 w-20 rounded-full bg-[#182840] text-white flex items-center justify-center text-xl font-extrabold">
                {initials(p.fullName)}
              </div>
            )}
            <label
              className="absolute -bottom-1 -right-1 h-9 w-9 rounded-full bg-[#C9511B] text-white flex items-center justify-center cursor-pointer shadow-md hover:bg-[#B24414]"
              title="Изменить фото"
            >
              <Camera className="h-4 w-4" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic"
                className="hidden"
                onChange={handleAvatarChange}
              />
            </label>
          </div>
          <div className="min-w-0">
            <p className="text-lg font-extrabold text-[#182840] leading-snug">{p.fullName}</p>
            {p.fullNameKk && p.fullNameKk !== p.fullName && (
              <p className="text-xs text-slate-500">{p.fullNameKk}</p>
            )}
            {data.studentData ? (
              <p className="text-xs text-slate-500 mt-0.5">
                {data.studentData.groupName} · {data.studentData.course} курс
              </p>
            ) : (
              <div className="mt-1 space-y-0.5">
                {p.positionRu && (
                  <p className="text-xs font-semibold text-[#182840]">
                    {p.positionRu.charAt(0).toUpperCase() + p.positionRu.slice(1)}
                  </p>
                )}
                {p.positionKk && (
                  <p className="text-[11px] text-slate-500">{p.positionKk}</p>
                )}
                <p className="text-[11px] text-slate-500">
                  Роль: {p.role === 'ADMIN' ? 'Суперадминистратор' : p.role === 'REGISTRAR' ? 'Офис-регистратор' : p.role === 'DEPT_HEAD' ? 'Зав. отделением' : p.role === 'DIRECTOR' ? 'Директор' : 'Преподаватель'}
                </p>
              </div>
            )}
            <p className="text-xs font-mono text-slate-500 mt-1">Логин: {p.login}</p>
            <p className="text-[11px] font-mono text-slate-400">ИИН: {p.maskedIin}</p>
            {p.canSelfEditIdentity && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3 w-full"
                onClick={() => {
                  setEditFullName(p.fullName || '');
                  setEditFullNameKk(p.fullNameKk || '');
                  setEditPositionRu(p.positionRu || '');
                  setEditPositionKk(p.positionKk || '');
                  setEditPhone(p.phone || '');
                  setEditEmail(p.email || '');
                  setEditPassword('');
                  setSheet('ADMIN_EDIT');
                }}
              >
                Изменить
              </Button>
            )}
            {p.avatarUrl && (
              <button
                type="button"
                onClick={() => void postProfile({ action: 'DELETE_AVATAR' })}
                className="mt-2 text-[11px] font-semibold text-red-600 hover:underline"
              >
                Удалить фото
              </button>
            )}
          </div>
        </div>

        {/* Right / Main Sections */}
        <div className={`space-y-5 ${!isStudent ? 'md:col-span-2' : ''}`}>
          {/* Контакты */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
              Контакты
            </p>
            <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
              {data.smtpReady && (
                <button
                  type="button"
                  onClick={() => {
                    setEmailCodeSent(false);
                    setEmailCode('');
                    setSheet('EMAIL');
                  }}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Mail className="h-4 w-4 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#182840]">Основная почта</p>
                      <p className="text-xs text-slate-500 truncate">
                        {p.email || 'Не привязана'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {p.emailVerified && <Badge variant="success">Подтверждена</Badge>}
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </div>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSheet('PHONE')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Phone className="h-4 w-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#182840]">Телефон</p>
                    <p className="text-xs text-slate-500">{p.phone || 'Не добавлен'}</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
              </button>
            </div>
          </div>

          {/* Безопасность */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
              Безопасность
            </p>
            <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setCurPwd('');
                  setNewPwd('');
                  setConfPwd('');
                  setSheet('PASSWORD');
                }}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
              >
                <div className="flex items-center gap-3">
                  <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-[#182840]">Изменить пароль</p>
                    <p className="text-xs text-slate-500">
                      {p.passwordChangedAt
                        ? `Изменён ${new Date(p.passwordChangedAt).toLocaleDateString('ru-RU')}`
                        : 'Обновить пароль от аккаунта'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void postProfile({ action: 'LOGOUT_ALL_OTHER_DEVICES' })}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
              >
                <div className="flex items-center gap-3">
                  <Smartphone className="h-4 w-4 text-slate-400 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-[#182840]">Мои устройства</p>
                    <p className="text-xs text-slate-500">Выйти на всех устройствах, кроме этого</p>
                  </div>
                </div>
                <LogOut className="h-4 w-4 text-slate-400 shrink-0" />
              </button>

              <Link
                href="/security"
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
              >
                <div className="flex items-center gap-3">
                  <KeyRound className="h-4 w-4 text-[#C9511B] shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-[#182840]">Быстрый вход</p>
                    <p className="text-xs text-slate-500">PIN или биометрия</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
              </Link>
            </div>
          </div>

          {/* Личные данные — Студент (Part B Б4: Подать заявление) */}
          {data.studentData && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                Личные данные
              </p>
              <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setReqDesired(p.fullName);
                    setReqReason('');
                    setSheet('REQUEST_FIO');
                  }}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
                >
                  <div>
                    <p className="text-sm font-bold text-[#182840]">ФИО</p>
                    <p className="text-xs text-slate-500">
                      Подать заявление (подтверждает администратор)
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReqDesired(data.studentData!.availableGroups[0]?.name || '');
                    setReqReason('');
                    setSheet('REQUEST_GROUP');
                  }}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
                >
                  <div>
                    <p className="text-sm font-bold text-[#182840]">
                      Группа: {data.studentData.groupName}
                    </p>
                    <p className="text-xs text-slate-500">
                      Подать заявление на перевод (офис-регистратор)
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const first = data.studentData!.availableSpecialties[0];
                    setReqDesired(first ? `${first.code} ${first.nameRu}` : '');
                    setReqReason('');
                    setSheet('REQUEST_SPECIALTY');
                  }}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#182840] truncate">
                      Специальность: {data.studentData.specialtyCode}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {data.studentData.specialtyName} · Подать заявление
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
              </div>

              {data.studentData.changeRequests.length > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
                  <p className="font-extrabold text-[#182840]">Мои заявления на изменение данных</p>
                  {data.studentData.changeRequests.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5"
                    >
                      <div>
                        <p className="font-bold text-[#182840]">{r.serviceName}</p>
                        <p className="text-slate-500">
                          {r.requestNumber} · {r.status}
                          {r.resultNote ? ` · ${r.resultNote}` : ''}
                        </p>
                      </div>
                      {r.status === 'NEW' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() =>
                            void postProfile({ action: 'CANCEL_CHANGE_REQUEST', requestId: r.id })
                          }
                        >
                          Отозвать
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Личные данные — Преподаватель (read-only) */}
          {data.teacherData && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                Преподавательская деятельность (только просмотр)
              </p>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
                {data.teacherData.curatedGroups.length > 0 && (
                  <p className="flex items-center gap-1.5 font-bold text-[#182840]">
                    <UserCheck className="h-4 w-4 text-[#C9511B]" />
                    Куратор групп: {data.teacherData.curatedGroups.join(', ')}
                  </p>
                )}
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#182840]">
                    Мои предметы и группы ({data.teacherData.streams.length})
                  </span>
                  <Link href="/workload-audit" className="font-bold text-[#C9511B] hover:underline">
                    Вычитка преподавателей →
                  </Link>
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {data.teacherData.streams.map((s) => (
                    <div key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 truncate">{s.subjectName}</span>
                      <span className="text-slate-500 shrink-0">
                        {s.groupName} ({s.semester} сем.)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* BottomSheets */}
      <BottomSheet open={sheet === 'PHONE'} title="Телефон" onClose={() => setSheet(null)}>
        <div className="space-y-3">
          <Input
            type="tel"
            value={phoneVal}
            onChange={(e) => setPhoneVal(e.target.value)}
            placeholder="+7 7XX XXX XX XX"
            className="min-h-[44px] text-base"
          />
          <Button
            type="button"
            disabled={busy}
            className="min-h-[46px] w-full bg-[#182840] text-white"
            onClick={async () => {
              if (await postProfile({ action: 'UPDATE_PHONE', phone: phoneVal })) setSheet(null);
            }}
          >
            Сохранить
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={sheet === 'EMAIL'}
        title={emailCodeSent ? 'Введите код из письма' : 'Привязка почты'}
        subtitle={emailCodeSent ? `Отправили 6 цифр на ${emailVal}. Код действует 10 минут.` : undefined}
        onClose={() => setSheet(null)}
      >
        {!emailCodeSent ? (
          <div className="space-y-3">
            <Input
              type="email"
              value={emailVal}
              onChange={(e) => setEmailVal(e.target.value)}
              placeholder="name@example.com"
              className="min-h-[44px] text-base"
            />
            {p.emailVerified && (
              <Input
                type="password"
                value={curPwd}
                onChange={(e) => setCurPwd(e.target.value)}
                placeholder="Текущий пароль для подтверждения"
                className="min-h-[44px] text-base"
              />
            )}
            <Button
              type="button"
              disabled={busy}
              className="min-h-[46px] w-full bg-[#182840] text-white"
              onClick={async () => {
                if (
                  await postProfile({
                    action: 'SEND_EMAIL_CODE',
                    email: emailVal,
                    kind: 'primary',
                    currentPassword: curPwd,
                  })
                ) {
                  setEmailCodeSent(true);
                }
              }}
            >
              Отправить код
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Input
              type="text"
              inputMode="numeric"
              value={emailCode}
              onChange={(e) => setEmailCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              placeholder="000 000"
              className="min-h-[48px] text-center text-xl font-extrabold tracking-widest"
            />
            <Button
              type="button"
              disabled={busy || emailCode.length !== 6}
              className="min-h-[46px] w-full bg-[#182840] text-white"
              onClick={async () => {
                if (await postProfile({ action: 'VERIFY_EMAIL_CODE', code: emailCode })) {
                  setSheet(null);
                }
              }}
            >
              Подтвердить
            </Button>
          </div>
        )}
      </BottomSheet>

      <BottomSheet open={sheet === 'PASSWORD'} title="Изменить пароль" onClose={() => setSheet(null)}>
        <div className="space-y-3">
          <Input
            type="password"
            value={curPwd}
            onChange={(e) => setCurPwd(e.target.value)}
            placeholder="Текущий пароль"
            className="min-h-[44px] text-base"
          />
          <Input
            type="password"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            placeholder="Новый пароль (от 8 символов, буквы и цифры)"
            className="min-h-[44px] text-base"
          />
          <Input
            type="password"
            value={confPwd}
            onChange={(e) => setConfPwd(e.target.value)}
            placeholder="Повторите новый пароль"
            className="min-h-[44px] text-base"
          />
          <Button
            type="button"
            disabled={busy}
            className="min-h-[46px] w-full bg-[#182840] text-white"
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                const res = await fetch('/api/auth/change-password', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    currentPassword: curPwd,
                    newPassword: newPwd,
                    confirmPassword: confPwd,
                  }),
                });
                const j = await res.json().catch(() => ({}));
                if (!res.ok) {
                  setError(j.error || 'Не удалось сменить пароль.');
                } else {
                  setNotice('Пароль изменён, все остальные сеансы закрыты.');
                  setSheet(null);
                  await load();
                }
              } finally {
                setBusy(false);
              }
            }}
          >
            Сохранить пароль
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={sheet === 'ADMIN_EDIT'}
        title="Изменить профиль"
        subtitle="Изменения записываются в историю после подтверждения паролем"
        onClose={() => setSheet(null)}
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 font-medium">
            Подписанные справки не изменятся.
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ФИО (рус)</label>
            <Input
              value={editFullName}
              onChange={(e) => setEditFullName(e.target.value)}
              placeholder="Рамазанов Есімхан Ермекұлы"
              className="min-h-[44px] text-base"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ФИО (каз)</label>
            <Input
              value={editFullNameKk}
              onChange={(e) => setEditFullNameKk(e.target.value)}
              placeholder="Рамазанов Есімхан Ермекұлы"
              className="min-h-[44px] text-base"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Должность (рус)</label>
            <Input
              value={editPositionRu}
              onChange={(e) => setEditPositionRu(e.target.value)}
              placeholder="заместитель директора по IT"
              className="min-h-[44px] text-base"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Должность (каз)</label>
            <Input
              value={editPositionKk}
              onChange={(e) => setEditPositionKk(e.target.value)}
              placeholder="директордың IT жөніндегі орынбасары"
              className="min-h-[44px] text-base"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Телефон</label>
              <Input
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+7 (7__) ___-__-__"
                className="min-h-[44px] text-base"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Почта</label>
              <Input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                placeholder="admin@etec.edu.kz"
                className="min-h-[44px] text-base"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Текущий пароль (для подтверждения) *
            </label>
            <Input
              type="password"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
              placeholder="Введите текущий пароль"
              className="min-h-[44px] text-base"
            />
          </div>
          <Button
            type="button"
            disabled={busy || !editFullName.trim() || !editPassword}
            className="min-h-[46px] w-full bg-[#182840] text-white"
            onClick={async () => {
              if (
                await postProfile({
                  action: 'ADMIN_UPDATE_IDENTITY',
                  fullName: editFullName,
                  fullNameKk: editFullNameKk,
                  positionRu: editPositionRu,
                  positionKk: editPositionKk,
                  phone: editPhone,
                  email: editEmail,
                  currentPassword: editPassword,
                })
              ) {
                setSheet(null);
              }
            }}
          >
            Сохранить изменения
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={sheet === 'REQUEST_FIO' || sheet === 'REQUEST_GROUP' || sheet === 'REQUEST_SPECIALTY'}
        title="Подать заявление на изменение"
        subtitle="Данные изменятся только после проверки колледжем"
        onClose={() => setSheet(null)}
      >
        <div className="space-y-3">
          {sheet === 'REQUEST_GROUP' && data.studentData ? (
            <select
              value={reqDesired}
              onChange={(e) => setReqDesired(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-input bg-white px-3 text-base"
            >
              {data.studentData.availableGroups.map((g) => (
                <option key={g.id} value={g.name}>
                  {g.name}
                </option>
              ))}
            </select>
          ) : sheet === 'REQUEST_SPECIALTY' && data.studentData ? (
            <select
              value={reqDesired}
              onChange={(e) => setReqDesired(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-input bg-white px-3 text-base"
            >
              {data.studentData.availableSpecialties.map((sp) => (
                <option key={sp.id} value={`${sp.code} ${sp.nameRu}`}>
                  {sp.code} — {sp.nameRu}
                </option>
              ))}
            </select>
          ) : (
            <Input
              value={reqDesired}
              onChange={(e) => setReqDesired(e.target.value)}
              placeholder="Правильное ФИО по удостоверению"
              className="min-h-[44px] text-base"
            />
          )}
          <Input
            value={reqReason}
            onChange={(e) => setReqReason(e.target.value)}
            placeholder="Причина заявления"
            className="min-h-[44px] text-base"
          />
          <Button
            type="button"
            disabled={busy}
            className="min-h-[46px] w-full bg-[#182840] text-white"
            onClick={async () => {
              const field =
                sheet === 'REQUEST_FIO'
                  ? 'FIO'
                  : sheet === 'REQUEST_GROUP'
                  ? 'GROUP'
                  : 'SPECIALTY';
              if (
                await postProfile({
                  action: 'SUBMIT_CHANGE_REQUEST',
                  field,
                  desiredValue: reqDesired,
                  reason: reqReason,
                })
              ) {
                setSheet(null);
              }
            }}
          >
            Отправить заявление
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
