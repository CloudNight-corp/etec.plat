'use client';

import { startRegistration } from '@simplewebauthn/browser';
import { CheckCircle2, Fingerprint, KeyRound, ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function SecurityPage() {
  const [pin, setPin] = React.useState('');
  const [pinSaved, setPinSaved] = React.useState(false);
  const [bioSaved, setBioSaved] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');

  async function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Не удалось сохранить PIN');
      return;
    }
    setPinSaved(true);
    setPin('');
    setMessage('4-значный PIN-код успешно настроен для быстрого входа в PWA!');
  }

  async function handleRegisterBiometric() {
    setError('');
    setMessage('');
    try {
      const optRes = await fetch('/api/auth/webauthn/register');
      if (!optRes.ok) {
        setError('Не удалось получить параметры WebAuthn');
        return;
      }
      const options = await optRes.json();
      const attResp = await startRegistration({ optionsJSON: options });

      const verifyRes = await fetch('/api/auth/webauthn/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attResp),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        setError(verifyData.error || 'Регистрация биометрии отклонена');
        return;
      }
      setBioSaved(true);
      setMessage('Биометрический ключ (Face ID / Touch ID / Windows Hello) привязан!');
    } catch {
      setError('Устройство или браузер отменили регистрацию WebAuthn');
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          Быстрый вход в PWA и безопасность
        </h1>
        <p className="text-sm text-slate-600">
          Настройте локальный 4-значный PIN-код или биометрический вход (Face ID / Touch ID через WebAuthn)
        </p>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-etec-600" />
              4-значный PIN-код
            </CardTitle>
            <CardDescription>
              Быстрая разблокировка мобильного PWA без повторного ввода сложного пароля
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSavePin} className="space-y-4">
              <Input
                type="password"
                inputMode="numeric"
                maxLength={4}
                pattern="\d{4}"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="Введите 4 цифры"
                className="text-center text-xl tracking-[0.5em] font-bold"
                required
              />
              <Button type="submit" className="w-full">
                {pinSaved ? 'Обновить PIN-код' : 'Сохранить 4-значный PIN'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Fingerprint className="h-5 w-5 text-etec-600" />
              Биометрия (WebAuthn)
            </CardTitle>
            <CardDescription>
              Вход по Face ID, Touch ID или отпечатку пальца Android / Windows Hello
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl bg-etec-50/70 p-3 text-xs text-slate-600 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-etec-600 shrink-0 mt-0.5" />
              <span>
                Приватный ключ хранится в защищенном модуле вашего смартфона и не покидает устройство.
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleRegisterBiometric}
            >
              <Fingerprint className="h-4 w-4 text-etec-600" />
              {bioSaved ? 'Добавить еще одно устройство' : 'Привязать Face ID / Touch ID'}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
