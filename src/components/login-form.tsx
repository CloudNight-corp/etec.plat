'use client';

import { startAuthentication } from '@simplewebauthn/browser';
import {
  Fingerprint,
  GraduationCap,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dictionary } from '@/lib/i18n';
import { AppLocale } from '@/lib/utils';

const DEMO_ACCOUNTS = [
  { role: 'DIRECTOR', label: 'Директор колледжа', login: 'director', iin: '760910300999' },
  { role: 'REGISTRAR', label: 'Офис-регистратор (+Дисп.)', login: 'registrar', iin: '880314400222' },
  { role: 'DISPATCHER', label: 'Диспетчер расписания', login: 'dispatcher', iin: '910422400888' },
  { role: 'DEPT_HEAD', label: 'Зав. отделением (+Преп.)', login: 'depthead', iin: '820720400333' },
  { role: 'TEACHER', label: 'Преподаватель (+Куратор)', login: 'teacher1', iin: '900511400444' },
  { role: 'CURATOR', label: 'Куратор ИС-21-А', login: 'curator', iin: '920815400666' },
  { role: 'STUDENT', label: 'Студент (ИС-21-А)', login: 'student1', iin: '060515550101' },
  { role: 'PARENT', label: 'Родитель', login: 'parent1', iin: '790312300777' },
  { role: 'ADMIN', label: 'Суперадмин (+Директор)', login: 'admin', iin: '850101300111' },
];

export function LoginForm({
  locale,
  dict,
}: {
  locale: AppLocale;
  dict: Dictionary;
}) {
  const router = useRouter();
  const [identifier, setIdentifier] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [pinMode, setPinMode] = React.useState(false);
  const [pin, setPin] = React.useState('');
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || dict.auth.invalidCredentials);
        return;
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem('etec_last_identifier', identifier);
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Ошибка сети');
    } finally {
      setLoading(false);
    }
  }

  async function handlePinLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/pin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Неверный PIN');
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function handleBiometricLogin() {
    setError('');
    if (!identifier.trim()) {
      setError('Укажите ИИН или логин для биометрического входа');
      return;
    }
    setLoading(true);
    try {
      const optRes = await fetch(
        `/api/auth/webauthn/login?identifier=${encodeURIComponent(identifier.trim())}`
      );
      const optData = await optRes.json();
      if (!optRes.ok) {
        setError(optData.error || 'Биометрия не настроена');
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optData.options });
      const verifyRes = await fetch('/api/auth/webauthn/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: optData.userId, response: assertion }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        setError(verifyData.error || 'Проверка биометрии не пройдена');
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Биометрическая аутентификация отменена или недоступна');
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    const saved = localStorage.getItem('etec_last_identifier');
    if (saved) setIdentifier(saved);
  }, []);

  return (
    <div
      className="min-h-screen bg-[#F8FAFC] bg-architectural-grid flex flex-col justify-between p-4 md:p-8 relative overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(circle at 88% 12%, rgba(234, 88, 12, 0.065), transparent 38%), radial-gradient(rgba(15, 23, 42, 0.05) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 24px 24px',
      }}
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between animate-fade-up">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
            <GraduationCap className="h-5 w-5" />
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-etec-500 ring-2 ring-[#F8FAFC]" />
          </div>
          <div>
            <p className="font-display text-sm font-extrabold tracking-tight text-slate-900">
              ETEC <span className="text-etec-600">Platonus</span>
            </p>
            <p className="text-xs text-slate-500">{dict.brand.city}</p>
          </div>
        </div>
        <LanguageSwitcher currentLocale={locale} />
      </div>

      <div className="mx-auto my-8 grid w-full max-w-6xl gap-8 lg:grid-cols-12 items-center">
        <div className="lg:col-span-6 space-y-6 animate-fade-up">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/80 bg-white px-3 py-1 text-xs font-semibold text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <span className="h-1.5 w-1.5 rounded-full bg-etec-500" />
            ТиПО РК • Приказ №130 • 100-балльная шкала
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900 md:text-[40px] md:leading-[1.12]">
              {dict.brand.collegeFull}
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-slate-500 max-w-xl">
              {dict.brand.subtitle}. Единый портал для дирекции, офис-регистратора,
              диспетчера, преподавателей, кураторов, студентов и родителей.
            </p>
          </div>

          <Card className="border-slate-200/80 bg-white/90 backdrop-blur-xs">
            <CardHeader className="pb-2.5">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <UserCheck className="h-3.5 w-3.5 text-etec-600" />
                  Быстрый вход по демо-ролям
                </CardTitle>
                <span className="text-[11px] text-slate-400">
                  Пароль: <code className="font-semibold text-slate-700">Etec2026!</code>
                </span>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.role}
                  type="button"
                  onClick={() => {
                    setPinMode(false);
                    setIdentifier(acc.login);
                    setPassword('Etec2026!');
                    setError('');
                  }}
                  className="group flex flex-col items-start rounded-xl border border-slate-200/80 bg-slate-50/60 px-2.5 py-2 text-left transition-all hover:border-slate-300 hover:bg-white hover:shadow-xs"
                >
                  <span className="text-xs font-semibold text-slate-800 group-hover:text-etec-700 transition-colors">
                    {acc.label}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono mt-0.5">
                    {acc.login}
                  </span>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card className="lg:col-span-6 border-slate-200/80 bg-white shadow-[0_12px_40px_-12px_rgba(15,23,42,0.10)] animate-fade-up-delay">
          <CardHeader className="pb-4">
            <CardTitle className="font-display text-2xl font-extrabold text-slate-900">
              {dict.auth.loginTitle}
            </CardTitle>
            <CardDescription>{dict.auth.loginSubtitle}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex gap-1 rounded-xl bg-slate-100/90 p-1 border border-slate-200/60">
              <button
                type="button"
                onClick={() => {
                  setPinMode(false);
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-all ${
                  !pinMode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Lock className="mr-1.5 inline h-3.5 w-3.5" />
                {dict.auth.passwordLabel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPinMode(true);
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-all ${
                  pinMode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <KeyRound className="mr-1.5 inline h-3.5 w-3.5" />
                4-digit PIN (PWA)
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                {error}
              </div>
            )}

            {!pinMode ? (
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-slate-700">
                    {dict.auth.identifierLabel}
                  </label>
                  <Input
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={dict.auth.identifierPlaceholder}
                    required
                    autoComplete="username"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-semibold text-slate-700">
                      {dict.auth.passwordLabel}
                    </label>
                    <Link
                      href="/forgot-password"
                      className="text-xs font-semibold text-etec-600 hover:underline"
                    >
                      {dict.auth.forgotPassword}
                    </Link>
                  </div>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    autoComplete="current-password"
                  />
                </div>

                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  <LogIn className="h-4 w-4" />
                  {loading ? dict.common.loading : dict.auth.loginButton}
                </Button>
              </form>
            ) : (
              <form onSubmit={handlePinLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-slate-700">
                    {dict.auth.identifierLabel}
                  </label>
                  <Input
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={dict.auth.identifierPlaceholder}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-slate-700">
                    4-значный PIN-код
                  </label>
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    pattern="\d{4}"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="text-center text-xl tracking-[0.6em] font-bold"
                    required
                  />
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  <KeyRound className="h-4 w-4" />
                  {dict.auth.pinLogin}
                </Button>
              </form>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-2 text-slate-400">PWA WebAuthn</span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleBiometricLogin}
              disabled={loading}
            >
              <Fingerprint className="h-4 w-4 text-etec-600" />
              {dict.auth.biometricLogin}
            </Button>

            <div className="flex items-center justify-center gap-2 text-xs text-slate-500 pt-1">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Защищено HTTPS + bcrypt + RBAC</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-slate-500">
        © 2026 {dict.brand.collegeFull} ({dict.brand.collegeShort}) • {dict.brand.systemName}
      </footer>
    </div>
  );
}
