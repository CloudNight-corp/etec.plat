'use client';

import { Bell, BellRing, CheckCheck } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { Dictionary } from '@/lib/i18n';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export function NotificationBell({ dict }: { dict: Dictionary }) {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const [unread, setUnread] = React.useState(0);
  const [pushState, setPushState] = React.useState<'idle' | 'enabled' | 'unsupported'>('idle');

  const fetchNotifications = React.useCallback(async () => {
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.notifications || []);
      setUnread(data.unreadCount || 0);
    } catch {
      // ignore polling hiccup
    }
  }, []);

  React.useEffect(() => {
    void fetchNotifications();
    const id = setInterval(() => void fetchNotifications(), 30000);
    if (typeof window !== 'undefined' && !('PushManager' in window)) {
      setPushState('unsupported');
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      setPushState('enabled');
    }
    return () => clearInterval(id);
  }, [fetchNotifications]);

  async function markAllRead() {
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
    setUnread(0);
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
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-etec-200 bg-white text-slate-700 hover:bg-etec-50 hover:text-etec-700"
        aria-label={dict.notifications.title}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-etec-600 px-1 text-[11px] font-bold text-white shadow">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl z-50 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 bg-etec-50/70 px-4 py-3">
            <span className="text-sm font-bold text-slate-900">
              {dict.notifications.title} ({unread})
            </span>
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex items-center gap-1 text-xs font-semibold text-etec-700 hover:underline"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              {dict.notifications.markAllRead}
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">
                {dict.notifications.empty}
              </p>
            ) : (
              items.map((n) => (
                <Link
                  key={n.id}
                  href={n.link || '/dashboard'}
                  onClick={() => setOpen(false)}
                  className={`block px-4 py-3 transition hover:bg-etec-50/60 ${
                    n.isRead ? 'bg-white' : 'bg-orange-50/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">{n.title}</p>
                    {!n.isRead && (
                      <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-etec-600" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">{n.body}</p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {new Date(n.createdAt).toLocaleString('ru-RU')}
                  </p>
                </Link>
              ))
            )}
          </div>

          {pushState !== 'unsupported' && (
            <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5">
              <button
                type="button"
                onClick={enableWebPush}
                disabled={pushState === 'enabled'}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-etec-200 bg-white py-1.5 text-xs font-semibold text-etec-700 hover:bg-etec-50 disabled:opacity-60"
              >
                <BellRing className="h-3.5 w-3.5" />
                {pushState === 'enabled'
                  ? dict.notifications.pushEnabled
                  : dict.notifications.enablePush}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
