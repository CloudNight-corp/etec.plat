import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { PwaRegister } from '@/components/pwa-register';
import { getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { prisma } from '@/lib/prisma';
import { buildRootMetadata, SITE_URL } from '@/lib/seo';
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

async function getDbVerificationOverrides(): Promise<{
  yandex?: string;
  google?: string;
}> {
  try {
    const rows = await prisma.systemSetting.findMany({
      where: {
        key: { in: ['seo_yandex_verification', 'seo_google_verification'] },
      },
      select: { key: true, value: true },
    });
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      yandex: map.get('seo_yandex_verification') || undefined,
      google: map.get('seo_google_verification') || undefined,
    };
  } catch {
    return {};
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const overrides = await getDbVerificationOverrides();
  return buildRootMetadata(overrides);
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
