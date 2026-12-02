'use client';

import { Download, Smartphone, X } from 'lucide-react';
import * as React from 'react';
import { Button } from './ui/button';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaRegister({
  installLabel,
  iosHint,
}: {
  installLabel: string;
  iosHint: string;
}) {
  const [deferredPrompt, setDeferredPrompt] =
    React.useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [isStandalone, setIsStandalone] = React.useState(false);

  React.useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (isStandalone || dismissed) return null;
  if (!deferredPrompt && !isIos) return null;

  return (
    <div className="fixed bottom-20 right-4 z-40 max-w-xs rounded-2xl border border-etec-200 bg-white p-3.5 shadow-xl md:bottom-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-etec-100 text-etec-600">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-900">PWA • ETEC Platonus</p>
            <p className="text-[11px] text-slate-600">
              {deferredPrompt ? installLabel : iosHint}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100"
          aria-label="Закрыть"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {deferredPrompt && (
        <Button
          size="sm"
          className="mt-2.5 w-full"
          onClick={async () => {
            await deferredPrompt.prompt();
            await deferredPrompt.userChoice;
            setDeferredPrompt(null);
          }}
        >
          <Download className="h-4 w-4" />
          {installLabel}
        </Button>
      )}
    </div>
  );
}
