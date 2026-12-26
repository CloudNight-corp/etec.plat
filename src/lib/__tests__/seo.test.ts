import { describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import {
  buildCanonicalUrl,
  buildPageMetadata,
  buildRootMetadata,
  buildSitemapEntries,
  DEFAULT_SEO_TITLE,
  DEFAULT_VERIFICATION_CODES,
  resolveVerificationCodes,
  sanitizeVerificationCode,
} from '@/lib/seo';

describe('Б-38 SEO-настройки страницы (seo.ts)', () => {
  it('1. Login canonical & og:url point to https://portal.etecedu.kz/login and sitemap has ONLY /login', () => {
    const loginMeta = buildPageMetadata({
      path: '/login',
      title: DEFAULT_SEO_TITLE,
      useAbsoluteTitle: true,
    });
    expect(loginMeta.alternates?.canonical).toBe('https://portal.etecedu.kz/login');
    expect(loginMeta.openGraph?.url).toBe('https://portal.etecedu.kz/login');

    const entries = sitemap();
    expect(entries).toHaveLength(1);
    expect(entries[0].url).toBe('https://portal.etecedu.kz/login');
  });

  it('2. Exact required title on root and login page', () => {
    const expected =
      'Портал ЕТЭК – etecSpace | Евразийский технико-экономический колледж, Алматы';
    expect(DEFAULT_SEO_TITLE).toBe(expected);

    const rootMeta = buildRootMetadata();
    expect(rootMeta.title).toEqual({
      default: expected,
      template: '%s | Портал ЕТЭК – etecSpace',
    });
    expect(rootMeta.openGraph?.title).toBe(expected);
  });

  it('3. Sanitizes verification codes so content holds ONLY pure tokens', () => {
    // Strip dirty DNS TXT prefixes currently in live DB
    expect(
      sanitizeVerificationCode(
        'google-site-verification=Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8',
        'google'
      )
    ).toBe('Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8');

    expect(
      sanitizeVerificationCode('yandex-verification: 20c9df761e0db4c9', 'yandex')
    ).toBe('20c9df761e0db4c9');

    // Strip full <meta ...> HTML tag paste
    expect(
      sanitizeVerificationCode(
        '<meta name="google-site-verification" content="Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8" />',
        'google'
      )
    ).toBe('Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8');

    expect(
      sanitizeVerificationCode(
        '<meta name="yandex-verification" content="20c9df761e0db4c9" />',
        'yandex'
      )
    ).toBe('20c9df761e0db4c9');

    // Default fallback & root metadata
    const resolved = resolveVerificationCodes({
      google: 'google-site-verification=Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8',
      yandex: 'yandex-verification: 20c9df761e0db4c9',
    });
    expect(resolved).toEqual(DEFAULT_VERIFICATION_CODES);

    const rootMeta = buildRootMetadata({
      google: 'google-site-verification=Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8',
      yandex: 'yandex-verification: 20c9df761e0db4c9',
    });
    expect(rootMeta.verification?.google).toBe(
      'Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8'
    );
    expect(rootMeta.verification?.yandex).toBe('20c9df761e0db4c9');
  });

  it('4. /verify/[code] pages emit noindex/nofollow without breaking QR verification route', () => {
    const verifyMeta = buildPageMetadata({
      path: '/verify/ETEC-2026-0001',
      title: 'Проверка электронного документа',
      noIndex: true,
    });
    expect(verifyMeta.robots).toMatchObject({
      index: false,
      follow: false,
      nocache: true,
      googleBot: {
        index: false,
        follow: false,
        noimageindex: true,
      },
    });
    expect(verifyMeta.alternates?.canonical).toBe(
      'https://portal.etecedu.kz/verify/ETEC-2026-0001'
    );
  });

  it('5. Reusable block Б-38 can be applied cleanly to any other page', () => {
    const custom = buildPageMetadata({
      path: '/abiturient',
      title: 'Приёмная комиссия',
      description: 'Поступление в ЕТЭК',
      siteUrl: 'https://portal.etecedu.kz/',
    });
    expect(custom.title).toBe('Приёмная комиссия');
    expect(custom.alternates?.canonical).toBe('https://portal.etecedu.kz/abiturient');
    expect(custom.openGraph?.url).toBe('https://portal.etecedu.kz/abiturient');
    expect(custom.robots).toMatchObject({ index: true, follow: true });

    const multiSitemap = buildSitemapEntries([
      { path: '/login', priority: 1 },
      { path: '/abiturient', priority: 0.8 },
    ]);
    expect(multiSitemap.map((e) => e.url)).toEqual([
      'https://portal.etecedu.kz/login',
      'https://portal.etecedu.kz/abiturient',
    ]);
    expect(buildCanonicalUrl('/')).toBe('https://portal.etecedu.kz');
  });
});
