import type { Metadata, Viewport } from 'next';
import { getRequestLocale } from '@/lib/auth';
import { PwaRegister } from '@/components/pwa-register';
import { getDictionary } from '@/lib/i18n';
import './globals.css';

export const metadata: Metadata = {
  title: 'АИС «ETEC Platonus» — Евразийский технико-экономический колледж',
  description:
    'Автоматизированная информационная система управления учебным процессом ТиПО (ЕТЭК, г. Алматы)',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'ETEC Platonus',
  },
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#EA580C',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getRequestLocale('ru');
  const dict = getDictionary(locale);

  return (
    <html lang={locale}>
      <body className="min-h-screen bg-[#FFFDFB] text-slate-900">
        {children}
        <PwaRegister
          installLabel={dict.common.installApp}
          iosHint={dict.common.installIosHint}
        />
      </body>
    </html>
  );
}
