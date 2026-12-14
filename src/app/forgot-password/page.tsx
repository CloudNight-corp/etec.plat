'use client';

import { ArrowLeft, Mail } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  const [status, setStatus] = React.useState<string>('');
  const [devPreviewUrl, setDevPreviewUrl] = React.useState<string>('');
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setStatus('');
    setDevPreviewUrl('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Ошибка');
        return;
      }
      setStatus(data.message);
      if (data.devPreviewUrl) {
        setDevPreviewUrl(data.devPreviewUrl);
      }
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
          <CardTitle>Восстановление пароля</CardTitle>
          <CardDescription>
            Одноразовый токен действует 15 минут и отправляется на привязанный Email.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {status && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800 space-y-2">
              <p>{status}</p>
              {devPreviewUrl && (
                <div className="text-xs bg-white p-2 rounded border border-emerald-200 break-all">
                  <span className="font-semibold block mb-1">Dev Preview (SMTP не настроен):</span>
                  <Link href={devPreviewUrl.replace(/^https?:\/\/[^/]+/, '')} className="text-etec-600 underline font-semibold">
                    Перейти к сбросу пароля
                  </Link>
                </div>
              )}
            </div>
          )}
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-slate-700">
                Привязанный Email
              </label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student1@etec.edu.kz"
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              <Mail className="h-4 w-4" />
              {loading ? 'Отправка...' : 'Отправить токен сброса'}
            </Button>
          </form>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D95B16] hover:text-[#C25314]"
          >
            <ArrowLeft className="h-4 w-4" />
            Вернуться ко входу
          </Link>
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
