'use client';

import { startAuthentication } from '@simplewebauthn/browser';
import { ChevronDown, ChevronRight, ScanFace } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dictionary } from '@/lib/i18n';
import { AppLocale } from '@/lib/utils';

const DEMO_ACCOUNTS = [
  { role: 'DIRECTOR', label: 'Директор колледжа', login: 'director', iin: '760910300999' },
  { role: 'REGISTRAR', label: 'Офис-регистратор (+Дисп.)', login: 'registrar', iin: '880314400222' },
  { role: 'DISPATCHER', label: 'Диспетчер расписания', login: 'dispatcher', iin: '910422400888' },
  { role: 'DEPT_HEAD', label: 'Зав. отделением (+Преп.)', login: 'depthead', iin: '820720400333' },
  { role: 'TEACHER', label: 'Преподаватель + Куратор (Рамазанов Е. Е.)', login: 'teacher1', iin: '900511400444' },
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
  const [rememberMe, setRememberMe] = React.useState(true);
  const [pinMode, setPinMode] = React.useState(false);
  const [pinDigits, setPinDigits] = React.useState<string[]>(['', '', '', '']);
  const [demoOpen, setDemoOpen] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const pinRefs = React.useRef<Array<HTMLInputElement | null>>([]);

  const pin = pinDigits.join('');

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
        if (rememberMe) {
          localStorage.setItem('etec_last_identifier', identifier);
        } else {
          localStorage.removeItem('etec_last_identifier');
        }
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
    if (pin.length !== 4) {
      setError('Введите 4-значный PIN-код');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/pin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Неверный PIN-код');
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
      setError('Укажите ИИН или логин для входа по Face ID / Touch ID');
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

  function handlePinBoxChange(index: number, val: string) {
    const digit = val.replace(/\D/g, '').slice(-1);
    setPinDigits((prev) => {
      const next = [...prev];
      next[index] = digit;
      return next;
    });
    if (digit && index < 3) {
      pinRefs.current[index + 1]?.focus();
    }
  }

  function handlePinKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !pinDigits[index] && index > 0) {
      pinRefs.current[index - 1]?.focus();
    }
  }

  React.useEffect(() => {
    const saved = localStorage.getItem('etec_last_identifier');
    if (saved) setIdentifier(saved);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F5F8] text-[#182840]">
      {/* Desktop Two-Tier Institutional Header */}
      <div className="hidden lg:block">
        <div className="bg-[#182840] text-white">
          <div className="mx-auto flex h-9 max-w-[1160px] items-center justify-between px-6 text-[11px]">
            <span className="text-slate-300">
              {dict.brand.collegeFull} · г. Алматы
            </span>
            <LanguageSwitcher currentLocale={locale} variant="dark-full" />
          </div>
        </div>
        <div className="bg-white border-b border-slate-200/90">
          <div className="mx-auto flex h-16 max-w-[1160px] items-center px-6">
            <EtecSpaceLogo
              variant="light"
              subtitle="Автоматизированная информационная система колледжа"
            />
          </div>
        </div>
      </div>

      {/* Mobile Compact Dark Navy Header (PWA style) */}
      <div className="lg:hidden bg-[#182840] text-white px-4 h-14 flex items-center justify-between">
        <EtecSpaceLogo variant="dark" />
        <LanguageSwitcher currentLocale={locale} variant="dark-inline" />
      </div>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 lg:py-14">
        <div className="w-full max-w-[1040px] grid gap-10 lg:grid-cols-12 items-start lg:items-center">
          {/* Desktop Left Column — Institutional Overview */}
          <div className="hidden lg:block lg:col-span-6 space-y-6 pr-6 animate-fade-up">
            <div className="space-y-3">
              <h1 className="font-display text-[32px] font-extrabold tracking-tight text-[#182840] leading-[1.18]">
                Вход в информационную систему колледжа
              </h1>
              <p className="text-sm leading-relaxed text-slate-500 max-w-md">
                Управление учебным процессом ТиПО: расписание, электронный журнал по
                100-балльной шкале, ведомости по Приказу №130, справки и обращения.
              </p>
            </div>

            <div className="divide-y divide-slate-200/80 border-t border-b border-slate-200/80 text-xs">
              <div className="grid grid-cols-12 py-3.5 gap-3">
                <span className="col-span-4 text-slate-400 font-medium">
                  Пользователи
                </span>
                <span className="col-span-8 text-slate-700 leading-relaxed">
                  Дирекция, офис-регистратор, диспетчер, преподаватели, кураторы,
                  студенты, родители
                </span>
              </div>
              <div className="grid grid-cols-12 py-3.5 gap-3">
                <span className="col-span-4 text-slate-400 font-medium">
                  Нормативная база
                </span>
                <span className="col-span-8 text-slate-700 leading-relaxed">
                  ТиПО РК · Приказ МОН РК №130 · 100-балльная шкала оценивания
                </span>
              </div>
              <div className="grid grid-cols-12 py-3.5 gap-3">
                <span className="col-span-4 text-slate-400 font-medium">
                  Поддержка
                </span>
                <span className="col-span-8 text-slate-700 leading-relaxed">
                  Офис-регистратор колледжа · +7 (727) 300-00-00 · support@etec.edu.kz
                </span>
              </div>
            </div>
          </div>

          {/* Mobile Title Header */}
          <div className="lg:hidden space-y-1">
            <h1 className="font-display text-2xl font-extrabold text-[#182840]">
              Вход в систему
            </h1>
            <p className="text-xs text-slate-500">{dict.brand.collegeFull}</p>
          </div>

          {/* Right Column — Crisp White Auth Card */}
          <div className="lg:col-span-6 flex lg:justify-end animate-fade-up-delay">
            <div className="w-full max-w-[420px] rounded-xl border border-slate-200/90 bg-white shadow-[0_4px_20px_-6px_rgba(24,40,64,0.08)] p-6 sm:p-7 space-y-5">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#182840]">
                  Авторизация
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Используйте ИИН или логин, выданный колледжем
                </p>
              </div>

              {/* Clean Underline Tabs */}
              <div className="flex items-center gap-6 border-b border-slate-200/90">
                <button
                  type="button"
                  onClick={() => {
                    setPinMode(false);
                    setError('');
                  }}
                  className={`pb-2.5 text-xs font-semibold transition-colors border-b-2 -mb-px ${
                    !pinMode
                      ? 'border-[#D95B16] text-[#182840]'
                      : 'border-transparent text-slate-400 hover:text-[#182840]'
                  }`}
                >
                  По паролю
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinMode(true);
                    setError('');
                  }}
                  className={`pb-2.5 text-xs font-semibold transition-colors border-b-2 -mb-px ${
                    pinMode
                      ? 'border-[#D95B16] text-[#182840]'
                      : 'border-transparent text-slate-400 hover:text-[#182840]'
                  }`}
                >
                  По PIN-коду
                </button>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              {!pinMode ? (
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      ИИН или логин
                    </label>
                    <Input
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="12 цифр или логин"
                      required
                      autoComplete="username"
                      className="h-10 rounded-lg border-slate-200 bg-white text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      Пароль
                    </label>
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Введите пароль"
                      required
                      autoComplete="current-password"
                      className="h-10 rounded-lg border-slate-200 bg-white text-sm"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-[#182840]"
                      />
                      Запомнить меня
                    </label>
                    <Link
                      href="/forgot-password"
                      className="font-semibold text-[#D95B16] hover:underline"
                    >
                      {dict.auth.forgotPassword}
                    </Link>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <Button
                      type="submit"
                      size="lg"
                      className="w-full h-10 bg-[#182840] hover:bg-[#223552] text-white"
                      disabled={loading}
                    >
                      {loading ? dict.common.loading : 'Войти'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="w-full h-10 border-slate-200 text-[#182840] hover:bg-slate-50"
                      onClick={handleBiometricLogin}
                      disabled={loading}
                    >
                      <ScanFace className="h-4 w-4 text-slate-500" />
                      Войти по Face ID / Touch ID
                    </Button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handlePinLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      ИИН или логин
                    </label>
                    <Input
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="12 цифр или логин"
                      required
                      className="h-10 rounded-lg border-slate-200 bg-white text-sm"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      Введите PIN-код
                    </label>
                    <div className="grid grid-cols-4 gap-2.5">
                      {pinDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={(el) => {
                            pinRefs.current[idx] = el;
                          }}
                          type="password"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handlePinBoxChange(idx, e.target.value)}
                          onKeyDown={(e) => handlePinKeyDown(idx, e)}
                          className="h-12 w-full rounded-lg border border-slate-200 bg-white text-center text-xl font-extrabold text-[#182840] focus:border-[#182840] focus:outline-none focus:ring-2 focus:ring-[#182840]/15"
                          aria-label={`Цифра ${idx + 1}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <Button
                      type="submit"
                      size="lg"
                      className="w-full h-10 bg-[#182840] hover:bg-[#223552] text-white"
                      disabled={loading}
                    >
                      {loading ? dict.common.loading : 'Войти'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="w-full h-10 border-slate-200 text-[#182840] hover:bg-slate-50"
                      onClick={handleBiometricLogin}
                      disabled={loading}
                    >
                      <ScanFace className="h-4 w-4 text-slate-500" />
                      Face ID / Touch ID
                    </Button>
                  </div>
                </form>
              )}

              {/* Collapsible Demo Access Accordion */}
              <div className="border-t border-slate-100 pt-3.5">
                <button
                  type="button"
                  onClick={() => setDemoOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 hover:text-[#182840] transition"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {demoOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Демонстрационный доступ ({DEMO_ACCOUNTS.length} ролей)
                  </span>
                  {demoOpen && (
                    <span className="font-mono text-[11px] text-slate-400">
                      Etec2026!
                    </span>
                  )}
                </button>

                {demoOpen && (
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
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
                        className="flex flex-col items-start rounded-md border border-slate-200/80 bg-[#F7F9FC] px-2.5 py-2 text-left transition hover:border-[#D95B16]/50 hover:bg-white"
                      >
                        <span className="text-[11px] font-semibold text-[#182840] leading-tight">
                          {acc.label}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 mt-0.5">
                          {acc.login}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Clean White Institutional Footer */}
      <footer className="bg-white border-t border-slate-200/90">
        <div className="mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 max-w-[1160px] px-6 py-3.5 text-[11px] text-slate-400">
          <span>© 2026 {dict.brand.collegeFull} ({dict.brand.collegeShort})</span>
          <span>Соединение защищено · Политика конфиденциальности</span>
        </div>
      </footer>
    </div>
  );
}
