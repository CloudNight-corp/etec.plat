'use client';

import { Bell, BellRing, CheckCheck, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface BannerNotificationItem {
  id: string;
  title: string;
  body: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsBanner({
  initialItems,
  canUseStaffApi = false,
  emptyLabel = 'Новых уведомлений нет',
}: {
  initialItems: BannerNotificationItem[];
  canUseStaffApi?: boolean;
  emptyLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<BannerNotificationItem[]>(initialItems);
  const [pushState, setPushState] = React.useState<'idle' | 'enabled' | 'unsupported'>('idle');

  const unreadCount = items.filter((n) => !n.isRead).length;
  const latestItem = items.find((n) => !n.isRead) ?? items[0] ?? null;

  const fetchNotifications = React.useCallback(async () => {
    if (!canUseStaffApi) return;
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.notifications)) {
        setItems(data.notifications);
      }
    } catch {
      // ignore transient network errors
    }
  }, [canUseStaffApi]);

  React.useEffect(() => {
    if (canUseStaffApi) {
      const id = setInterval(() => void fetchNotifications(), 30000);
      return () => clearInterval(id);
    }
  }, [canUseStaffApi, fetchNotifications]);

  React.useEffect(() => {
    if (typeof window !== 'undefined' && !('PushManager' in window)) {
      setPushState('unsupported');
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      setPushState('enabled');
    }
  }, []);

  async function markOneRead(id: string) {
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, isRead: true } : x)));
    if (!canUseStaffApi) return;
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }).catch(() => {});
  }

  async function markAllRead() {
    setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
    if (!canUseStaffApi) return;
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).catch(() => {});
  }

  async function enableWebPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return;
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) {
      setPushState('enabled');
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidKey,
    });
    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub.toJSON()),
    });
    setPushState('enabled');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'group w-full text-left rounded-2xl border px-4 py-3.5 transition-all duration-150 flex items-center justify-between gap-4 cursor-pointer',
          unreadCount > 0
            ? 'border-etec-200 bg-white shadow-[0_1px_3px_rgba(234,88,12,0.06)] hover:border-etec-300 hover:shadow-md'
            : 'border-slate-200/80 bg-white hover:border-slate-300 hover:shadow-sm'
        )}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={cn(
              'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors',
              unreadCount > 0
                ? 'bg-etec-50 text-etec-600 ring-1 ring-etec-200/80'
                : 'bg-slate-100 text-slate-500'
            )}
          >
            <Bell className="h-4.5 w-4.5" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-etec-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={cn(
                  'text-sm font-bold tracking-tight',
                  unreadCount > 0 ? 'text-slate-900' : 'text-slate-700'
                )}
              >
                {unreadCount > 0
                  ? unreadCount === 1
                    ? 'Новое уведомление'
                    : `Новые уведомления (${unreadCount})`
                  : 'Уведомления'}
              </span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-etec-50 px-2 py-0.5 text-[10px] font-bold text-etec-700 ring-1 ring-etec-200/70">
                  Требует внимания
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {latestItem
                ? `${latestItem.title} — ${latestItem.body}`
                : emptyLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-xs font-semibold text-slate-500 group-hover:text-etec-600 transition-colors">
          <span className="hidden sm:inline">
            {items.length > 0 ? `Все (${items.length})` : 'Открыть'}
          </span>
          <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </div>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          <DialogHeader className="border-b border-slate-100 bg-slate-50/70 px-5 py-4">
            <div className="flex items-center justify-between gap-2 pr-6">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4.5 w-4.5 text-etec-600" />
                Все уведомления
                {unreadCount > 0 && (
                  <span className="rounded-full bg-etec-600 px-2 py-0.5 text-[11px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </DialogTitle>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-etec-700 hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Прочитать все
                </button>
              )}
            </div>
          </DialogHeader>

          <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="p-8 text-center">
                <Bell className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-500">{emptyLabel}</p>
              </div>
            ) : (
              items.map((n) => (
                <Link
                  key={n.id}
                  href={n.link || '/dashboard'}
                  onClick={() => {
                    if (!n.isRead) void markOneRead(n.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'block px-5 py-3.5 transition hover:bg-slate-50',
                    !n.isRead ? 'bg-orange-50/40' : 'bg-white'
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-slate-900 leading-snug">
                      {n.title}
                    </p>
                    {!n.isRead && (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-etec-600" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    {n.body}
                  </p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {new Date(n.createdAt).toLocaleString('ru-RU')}
                  </p>
                </Link>
              ))
            )}
          </div>

          {canUseStaffApi && pushState !== 'unsupported' && (
            <div className="border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => void enableWebPush()}
                disabled={pushState === 'enabled'}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:border-etec-300 hover:text-etec-700 disabled:opacity-60 transition"
              >
                <BellRing className="h-3.5 w-3.5 text-etec-600" />
                {pushState === 'enabled'
                  ? 'Web Push уведомления активны'
                  : 'Включить Web Push в браузере'}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
