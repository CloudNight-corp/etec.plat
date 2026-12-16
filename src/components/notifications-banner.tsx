'use client';

import { Bell, BellRing, CheckCheck } from 'lucide-react';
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
      // ignore transient errors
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

  // TZ 2.3: Hide empty blocks completely (no full-width "Новых уведомлений нет" strip)
  if (items.length === 0) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'group w-full text-left rounded-lg border px-4 py-3 transition-colors flex items-center justify-between gap-4 cursor-pointer',
          unreadCount > 0 || latestItem
            ? 'border-[#F3DFC8] bg-[#FDF6EE] hover:border-[#E8CBA8]'
            : 'border-slate-200 bg-white hover:border-slate-300'
        )}
      >
        <div className="flex items-start gap-3 min-w-0">
          <Bell className="h-4 w-4 text-[#C25314] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-[#182840] leading-snug truncate">
              {latestItem
                ? latestItem.title
                : unreadCount > 0
                ? 'Новое уведомление'
                : 'Уведомления'}
            </p>
            <p className="text-xs text-slate-600 truncate mt-0.5">
              {latestItem ? latestItem.body : emptyLabel}
            </p>
          </div>
        </div>

        <span className="text-xs font-semibold text-[#C25314] group-hover:underline shrink-0 whitespace-nowrap">
          Все уведомления ({items.length})
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          <DialogHeader className="border-b border-slate-100 bg-[#F7F9FC] px-5 py-4">
            <div className="flex items-center justify-between gap-2 pr-6">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-[#D95B16]" />
                Все уведомления
                {unreadCount > 0 && (
                  <span className="rounded bg-[#FDF2EA] px-1.5 py-0.5 text-[11px] font-bold text-[#C25314]">
                    {unreadCount}
                  </span>
                )}
              </DialogTitle>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#D95B16] hover:underline"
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
                <Bell className="h-7 w-7 text-slate-300 mx-auto mb-2" />
                <p className="text-sm text-slate-500">{emptyLabel}</p>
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
                    'block px-5 py-3.5 transition hover:bg-[#F7F9FC]',
                    !n.isRead ? 'bg-[#FDF6EE]/70' : 'bg-white'
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold text-[#182840] leading-snug">
                      {n.title}
                    </p>
                    {!n.isRead && (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#D95B16]" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    {n.body}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {new Date(n.createdAt).toLocaleString('ru-RU')}
                  </p>
                </Link>
              ))
            )}
          </div>

          {canUseStaffApi && pushState !== 'unsupported' && (
            <div className="border-t border-slate-100 bg-[#F7F9FC] px-5 py-3">
              <button
                type="button"
                onClick={() => void enableWebPush()}
                disabled={pushState === 'enabled'}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white py-2 text-xs font-semibold text-[#182840] hover:border-slate-300 disabled:opacity-60 transition"
              >
                <BellRing className="h-3.5 w-3.5 text-[#D95B16]" />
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
