import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { PwaRegister } from '@/components/pwa-register';
import { getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import './globals.css';

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-sans',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin', 'cyrillic-ext'],
  variable: '--font-display',
  weight: ['600', '700', '800'],
  display: 'swap',
});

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
  themeColor: '#0F172A',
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
    <html lang={locale} className={`${inter.variable} ${jakarta.variable}`}>
      <body className="min-h-screen bg-[#F8FAFC] font-sans text-slate-900">
        {children}
        <PwaRegister
          installLabel={dict.common.installApp}
          iosHint={dict.common.installIosHint}
        />
      </body>
    </html>
  );
}
