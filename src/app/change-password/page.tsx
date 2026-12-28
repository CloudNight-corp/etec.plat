'use client';

import { Check, Eye, EyeOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { validateNewPassword } from '@/lib/password-policy';

/**
 * Stage 3.2 Dedicated Mandatory Password Change Screen (mockup p. 17)
 * Shown exclusively when logging in with a temporary password. No skip button, only "Выйти".
 */
export default function ChangePasswordPage() {
  const router = useRouter();
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [userCtx, setUserCtx] = React.useState<{ fullName?: string; login?: string; iin?: string }>({});
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.user) {
          setUserCtx({
            fullName: j.user.fullName,
            login: j.user.login,
            iin: j.user.iin,
          });
        }
      })
      .catch(() => {});
  }, []);

  const checks = React.useMemo(
    () => validateNewPassword(newPassword, userCtx),
    [newPassword, userCtx]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!checks.valid) {
      setError(checks.error || 'Пароль не соответствует требованиям.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Пароли не совпадают.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword, confirmPassword }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Не удалось сохранить пароль.');
        return;
      }
      router.replace('/dashboard');
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-xl space-y-5">
        <div className="space-y-1.5">
          <p className="text-lg font-extrabold tracking-tight text-[#182840]">
            etec<span className="text-[#C9511B]">Space</span>
          </p>
          <h1 className="text-2xl font-extrabold text-[#182840]">Придумайте свой пароль</h1>
          <p className="text-sm text-slate-500">
            Вы вошли по временному паролю. Больше он не понадобится.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#182840]">Новый пароль</label>
            <div className="relative">
              <Input
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className="min-h-[48px] pr-11 text-base"
                required
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label="Показать пароль"
                className="absolute right-1 top-1 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-500"
              >
                {showNew ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs">
            {[
              { ok: checks.minLength, label: 'Не менее 8 символов' },
              { ok: checks.hasLetterAndDigit, label: 'Есть буквы и цифры' },
              {
                ok: checks.noForbiddenWords && checks.notCommonWeak,
                label: 'Нет ИИН, фамилии, логина и слова Etec',
              },
            ].map((item) => (
              <li
                key={item.label}
                className={`flex items-center gap-2 font-semibold ${
                  item.ok ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                <Check className={`h-4 w-4 shrink-0 ${item.ok ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#182840]">Повторите пароль</label>
            <div className="relative">
              <Input
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="min-h-[48px] pr-11 text-base"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label="Показать пароль"
                className="absolute right-1 top-1 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-500"
              >
                {showConfirm ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-orange-50 border border-orange-200/70 px-3.5 py-2.5 text-xs text-amber-950 font-medium">
            Никому не сообщайте пароль. Сотрудники колледжа его не спрашивают.
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-700">
              {error}
            </div>
          )}

          <Button
            type="submit"
            disabled={saving || !checks.valid || newPassword !== confirmPassword}
            className="min-h-[48px] w-full rounded-xl bg-[#182840] hover:bg-[#223654] text-sm font-bold text-white"
          >
            {saving ? 'Сохранение...' : 'Сохранить и продолжить'}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="w-full min-h-[44px] text-center text-sm font-bold text-slate-500 hover:text-red-600 transition"
        >
          Выйти
        </button>
      </div>
    </div>
  );
}
