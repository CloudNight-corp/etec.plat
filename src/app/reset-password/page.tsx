'use client';

import { CheckCircle2, KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import * as React from 'react';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function ResetPasswordInner() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [newPassword, setNewPassword] = React.useState('');
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не удалось обновить пароль');
        return;
      }
      setDone(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex flex-col">
      <div className="h-14 bg-[#182840] px-6 flex items-center">
        <Link href="/login">
          <EtecSpaceLogo variant="dark" subtitle="ЕТЭК · г. Алматы" />
        </Link>
      </div>
      <div className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-slate-200/90">
        <CardHeader>
          <CardTitle>Установка нового пароля</CardTitle>
          <CardDescription>Одноразовый 15-минутный токен подтверждения</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {done ? (
            <div className="space-y-4 text-center py-4">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <p className="font-semibold text-slate-900">Пароль успешно обновлен!</p>
              <Button asChild className="w-full">
                <Link href="/login">Перейти ко входу</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
                  {error}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-700">
                  Новый пароль (минимум 8 символов)
                </label>
                <Input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading || !token}>
                <KeyRound className="h-4 w-4" />
                {loading ? 'Сохранение...' : 'Сохранить пароль'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <React.Suspense fallback={<div className="p-8 text-center">Загрузка...</div>}>
      <ResetPasswordInner />
    </React.Suspense>
  );
}
