import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { PwaRegister } from '@/components/pwa-register';
import { getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { prisma } from '@/lib/prisma';
import './globals.css';

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.etecedu.kz').replace(
  /\/+$/,
  ''
);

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

async function getSeoVerificationCodes(): Promise<{
  yandex?: string;
  google?: string;
}> {
  const envYandex = process.env.YANDEX_VERIFICATION?.trim();
  const envGoogle = process.env.GOOGLE_SITE_VERIFICATION?.trim();

  try {
    const rows = await prisma.systemSetting.findMany({
      where: {
        key: { in: ['seo_yandex_verification', 'seo_google_verification'] },
      },
      select: { key: true, value: true },
    });
    const map = new Map(rows.map((r) => [r.key, r.value.trim()]));
    return {
      yandex: map.get('seo_yandex_verification') || envYandex || undefined,
      google: map.get('seo_google_verification') || envGoogle || undefined,
    };
  } catch {
    return {
      yandex: envYandex || undefined,
      google: envGoogle || undefined,
    };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const codes = await getSeoVerificationCodes();
  const title = 'etecSpace — Евразийский технико-экономический колледж (ЕТЭК, г. Алматы)';
  const description =
    'Официальный образовательный портал etecSpace Учреждения «Евразийский технико-экономический колледж» (ЕТЭК, г. Алматы): электронный журнал, расписание занятий, ведомости, справки с ЭЦП и QR-проверкой.';

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: title,
      template: '%s | etecSpace — ЕТЭК Алматы',
    },
    description,
    keywords: [
      'etecSpace',
      'ЕТЭК',
      'Евразийский технико-экономический колледж',
      'Еуразия технико-экономикалық колледжі',
      'портал ЕТЭК',
      'portal.etecedu.kz',
      'колледж Алматы',
      'электронный журнал ЕТЭК',
      'расписание ЕТЭК',
      'ТиПО Казахстан',
      'справка с QR ЕТЭК',
    ],
    applicationName: 'etecSpace',
    authors: [{ name: 'Учреждение «Евразийский технико-экономический колледж»' }],
    creator: 'ЕТЭК (г. Алматы)',
    publisher: 'ЕТЭК (г. Алматы)',
    alternates: {
      canonical: '/',
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-snippet': -1,
        'max-image-preview': 'large',
        'max-video-preview': -1,
      },
    },
    openGraph: {
      type: 'website',
      locale: 'ru_KZ',
      alternateLocale: ['kk_KZ', 'en_US'],
      url: SITE_URL,
      siteName: 'etecSpace — ЕТЭК',
      title,
      description,
      images: [
        {
          url: '/icons/icon-512.png',
          width: 512,
          height: 512,
          alt: 'etecSpace — Евразийский технико-экономический колледж',
        },
      ],
    },
    twitter: {
      card: 'summary',
      title,
      description,
      images: ['/icons/icon-512.png'],
    },
    verification: {
      ...(codes.google ? { google: codes.google } : {}),
      ...(codes.yandex ? { yandex: codes.yandex } : {}),
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title: 'etecSpace',
    },
    icons: {
      icon: '/icons/icon-192.png',
      apple: '/icons/apple-touch-icon.png',
    },
  };
}

export const viewport: Viewport = {
  themeColor: '#182840',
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

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    name: 'Евразийский технико-экономический колледж (ЕТЭК)',
    alternateName: ['etecSpace', 'Еуразия технико-экономикалық колледжі', 'ETEC Almaty'],
    url: SITE_URL,
    logo: `${SITE_URL}/icons/icon-512.png`,
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Алматы',
      addressCountry: 'KZ',
    },
  };

  return (
    <html lang={locale} className={`${inter.variable} ${jakarta.variable}`}>
      <body className="min-h-screen bg-[#F3F5F8] font-sans text-[#182840]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
        <PwaRegister
          installLabel={dict.common.installApp}
          iosHint={dict.common.installIosHint}
        />
      </body>
    </html>
  );
}
