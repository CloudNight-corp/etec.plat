'use client';

import { startAuthentication } from '@simplewebauthn/browser';
import { Eye, EyeOff, ScanFace } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { EtecCrestSvg } from '@/components/etecspace-logo';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dictionary } from '@/lib/i18n';
import { AppLocale } from '@/lib/utils';

/**
 * Low-contrast Kazakh national ornament (қошқар мүйіз motif) SVG strip for the login backdrop.
 */
function KazakhOrnamentPattern() {
  return (
    <svg
      className="pointer-events-none select-none absolute inset-0 h-full w-full opacity-[0.07]"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id="kz-ornament-bottom"
          x="0"
          y="0"
          width="96"
          height="64"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M48 8 C38 8, 30 16, 30 26 C30 34, 36 38, 41 36 C45 34, 46 28, 42 25 C39 23, 36 25, 37 28 M48 8 C58 8, 66 16, 66 26 C66 34, 60 38, 55 36 C51 34, 50 28, 54 25 C57 23, 60 25, 59 28 M48 8 L48 54 M24 54 C32 42, 40 42, 48 54 C56 42, 64 42, 72 54 M12 32 C4 32, 0 24, 6 18 C12 12, 20 18, 16 26 M84 32 C92 32, 96 24, 90 18 C84 12, 76 18, 80 26"
            fill="none"
            stroke="#94D2DC"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </pattern>
      </defs>
      {/* Bottom border ornament band */}
      <rect x="0" y="84%" width="100%" height="16%" fill="url(#kz-ornament-bottom)" />
      {/* Subtle left and right side strips */}
      <rect x="0" y="0" width="72" height="100%" fill="url(#kz-ornament-bottom)" opacity="0.55" />
      <rect x="calc(100% - 72px)" y="0" width="72" height="100%" fill="url(#kz-ornament-bottom)" opacity="0.55" />
    </svg>
  );
}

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
  const [showPassword, setShowPassword] = React.useState(false);
  const [rememberMe, setRememberMe] = React.useState(true);
  const [pinMode, setPinMode] = React.useState(false);
  const [pinDigits, setPinDigits] = React.useState<string[]>(['', '', '', '']);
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
    <div className="relative min-h-screen flex flex-col overflow-hidden bg-gradient-to-br from-[#0F2C38] via-[#133A4B] to-[#0B202C] text-white">
      <KazakhOrnamentPattern />

      {/* Top Bar: Language Switcher Only (Қаз | Рус | Eng) */}
      <div className="relative z-10 mx-auto flex w-full max-w-[1160px] items-center justify-end px-6 pt-5">
        <LanguageSwitcher currentLocale={locale} variant="dark-inline" />
      </div>

      {/* Center Stage: Left Brand Emblem + Right White Auth Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 lg:py-12">
        <div className="w-full max-w-[960px] grid gap-10 lg:grid-cols-12 items-center">
          {/* Left Column: Official Large Shield-Orbit Emblem + White etecSpace + College Name */}
          <div className="lg:col-span-6 flex flex-col items-center text-center space-y-4">
            <EtecCrestSvg className="h-32 w-32 sm:h-40 sm:w-40 drop-shadow-[0_10px_28px_rgba(234,88,12,0.22)]" />
            <div className="space-y-1.5">
              <h1 className="font-display text-4xl sm:text-[42px] font-extrabold tracking-tight text-white leading-none">
                etecSpace
              </h1>
              <p className="text-sm sm:text-[15px] text-slate-300/90 font-normal">
                {dict.brand.collegeFull}
              </p>
            </div>
          </div>

          {/* Right Column: Crisp White Auth Card (TZ Section 3) */}
          <div className="lg:col-span-6 flex justify-center lg:justify-end">
            <div className="w-full max-w-[400px] rounded-xl bg-white text-[#182840] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.45)] p-6 sm:p-7 space-y-5">
              <h2 className="font-display text-xl font-extrabold text-[#182840]">
                Авторизация
              </h2>

              {/* Underline Tabs with Orange Active Indicator */}
              <div className="grid grid-cols-2 border-b border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setPinMode(false);
                    setError('');
                  }}
                  className={`pb-2.5 text-xs font-semibold text-center transition-colors border-b-2 -mb-px ${
                    !pinMode
                      ? 'border-[#EA580C] text-[#182840]'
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
                  className={`pb-2.5 text-xs font-semibold text-center transition-colors border-b-2 -mb-px ${
                    pinMode
                      ? 'border-[#EA580C] text-[#182840]'
                      : 'border-transparent text-slate-400 hover:text-[#182840]'
                  }`}
                >
                  По PIN-коду
                </button>
              </div>

              {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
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
                      placeholder="ИИН или логин"
                      required
                      autoComplete="username"
                      className="h-10 rounded-md border-slate-200 bg-white text-sm text-[#182840]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#182840]">
                      Пароль
                    </label>
                    <div className="relative">
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Введите пароль"
                        required
                        autoComplete="current-password"
                        className="h-10 rounded-md border-slate-200 bg-white pr-10 text-sm text-[#182840]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#182840] transition"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-[#EA580C]"
                      />
                      Запомнить меня
                    </label>
                    <Link
                      href="/forgot-password"
                      className="font-semibold text-[#EA580C] hover:underline"
                    >
                      {dict.auth.forgotPassword}
                    </Link>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <Button
                      type="submit"
                      size="lg"
                      className="w-full h-10 rounded-md bg-[#EA580C] hover:bg-[#D44E0E] text-white font-semibold"
                      disabled={loading}
                    >
                      {loading ? dict.common.loading : 'Войти'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="w-full h-10 rounded-md border-slate-200 text-[#182840] hover:bg-slate-50"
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
                      placeholder="ИИН или логин"
                      required
                      className="h-10 rounded-md border-slate-200 bg-white text-sm text-[#182840]"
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
                          className="h-12 w-full rounded-md border border-slate-200 bg-white text-center text-xl font-extrabold text-[#182840] focus:border-[#EA580C] focus:outline-none focus:ring-2 focus:ring-[#EA580C]/20"
                          aria-label={`Цифра ${idx + 1}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <Button
                      type="submit"
                      size="lg"
                      className="w-full h-10 rounded-md bg-[#EA580C] hover:bg-[#D44E0E] text-white font-semibold"
                      disabled={loading}
                    >
                      {loading ? dict.common.loading : 'Войти'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="w-full h-10 rounded-md border-slate-200 text-[#182840] hover:bg-slate-50"
                      onClick={handleBiometricLogin}
                      disabled={loading}
                    >
                      <ScanFace className="h-4 w-4 text-slate-500" />
                      Войти по Face ID / Touch ID
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Bottom Institutional Copyright */}
      <footer className="relative z-10 py-4 px-6 text-center text-[11px] text-slate-300/70">
        © {dict.brand.collegeFull} — etecSpace
      </footer>
    </div>
  );
}
