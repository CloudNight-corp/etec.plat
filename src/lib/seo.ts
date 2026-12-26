import type { Metadata, MetadataRoute } from 'next';

/**
 * Block Б-38: «SEO-настройки страницы»
 * Reusable SEO metadata & sitemap builder that can be applied to any page in etecSpace.
 */

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.etecedu.kz'
).replace(/\/+$/, '');

export const DEFAULT_SEO_TITLE =
  'Портал ЕТЭК – etecSpace | Евразийский технико-экономический колледж, Алматы';

export const DEFAULT_SEO_TITLE_TEMPLATE =
  '%s | Портал ЕТЭК – etecSpace';

export const DEFAULT_SEO_DESCRIPTION =
  'Официальный образовательный портал etecSpace Учреждения «Евразийский технико-экономический колледж» (ЕТЭК, г. Алматы): электронный журнал, расписание занятий, ведомости, справки с ЭЦП и QR-проверкой.';

export const DEFAULT_SEO_KEYWORDS: string[] = [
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
];

export const DEFAULT_VERIFICATION_CODES = {
  google: 'Oqhl-rkgEz7vY5k1oV79Eps_a5nCywjyICuMoizgji8',
  yandex: '20c9df761e0db4c9',
} as const;

export interface SeoVerificationCodes {
  google?: string;
  yandex?: string;
}

export interface PageSeoOptions {
  /** Route path relative to SITE_URL, e.g. '/login' or '/verify/ETEC-123'. */
  path: string;
  /** Page title. Falls back to DEFAULT_SEO_TITLE. */
  title?: string;
  /** When true, bypasses the layout title template so the exact title is rendered. */
  useAbsoluteTitle?: boolean;
  /** Meta description override. */
  description?: string;
  /** When true, marks the page noindex/nofollow so search engines do not index it. */
  noIndex?: boolean;
  /** Optional custom keywords list. */
  keywords?: string[];
  /** Optional site verification meta tags (sanitized automatically). */
  verification?: SeoVerificationCodes;
  /** Optional base URL override for testing or secondary domains. */
  siteUrl?: string;
}

export interface SitemapPageConfig {
  path: string;
  changeFrequency?: MetadataRoute.Sitemap[number]['changeFrequency'];
  priority?: number;
  lastModified?: Date;
}

/**
 * Strips full <meta ... content="..."> wrappers, DNS TXT prefixes
 * ("google-site-verification=", "yandex-verification:"), quotes, and whitespace
 * so only the pure verification token ends up in <meta content="...">.
 */
export function sanitizeVerificationCode(
  raw: string | null | undefined,
  provider: 'google' | 'yandex'
): string | undefined {
  if (!raw) return undefined;
  let value = String(raw).trim();
  if (!value) return undefined;

  // Extract content="..." if an entire <meta ...> HTML tag was pasted
  const metaContentMatch = value.match(/content\s*=\s*["']([^"']+)["']/i);
  if (metaContentMatch?.[1]) {
    value = metaContentMatch[1].trim();
  }

  // Strip surrounding quotes if present
  value = value.replace(/^["']+|["']+$/g, '').trim();

  // Strip provider prefixes ("google-site-verification=", "yandex-verification:", etc.)
  const prefixPattern =
    provider === 'google'
      ? /^google-site-verification\s*[:=]\s*/i
      : /^yandex-verification\s*[:=]\s*/i;

  while (prefixPattern.test(value)) {
    value = value.replace(prefixPattern, '').trim();
  }

  value = value.replace(/^["']+|["']+$/g, '').trim();
  return value || undefined;
}

/**
 * Resolves clean Google & Yandex verification tokens from DB/env overrides with safe fallbacks.
 */
export function resolveVerificationCodes(overrides?: {
  google?: string | null;
  yandex?: string | null;
}): { google: string; yandex: string } {
  const google =
    sanitizeVerificationCode(overrides?.google, 'google') ||
    sanitizeVerificationCode(process.env.GOOGLE_SITE_VERIFICATION, 'google') ||
    DEFAULT_VERIFICATION_CODES.google;

  const yandex =
    sanitizeVerificationCode(overrides?.yandex, 'yandex') ||
    sanitizeVerificationCode(process.env.YANDEX_VERIFICATION, 'yandex') ||
    DEFAULT_VERIFICATION_CODES.yandex;

  return { google, yandex };
}

/**
 * Builds an absolute canonical URL for any route path.
 */
export function buildCanonicalUrl(path: string, siteUrl: string = SITE_URL): string {
  const base = siteUrl.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (cleanPath === '/') return base;
  return `${base}${cleanPath.replace(/\/+$/, '')}`;
}

/**
 * Builds reusable Next.js page-level Metadata (canonical, OpenGraph, Twitter, robots, title).
 * Can be called from any route's `metadata` export or `generateMetadata()`.
 */
export function buildPageMetadata(options: PageSeoOptions): Metadata {
  const siteUrl = (options.siteUrl || SITE_URL).replace(/\/+$/, '');
  const canonicalUrl = buildCanonicalUrl(options.path, siteUrl);
  const titleText = options.title || DEFAULT_SEO_TITLE;
  const description = options.description || DEFAULT_SEO_DESCRIPTION;

  const google = sanitizeVerificationCode(options.verification?.google, 'google');
  const yandex = sanitizeVerificationCode(options.verification?.yandex, 'yandex');

  const robots: Metadata['robots'] = options.noIndex
    ? {
        index: false,
        follow: false,
        nocache: true,
        googleBot: {
          index: false,
          follow: false,
          noimageindex: true,
        },
      }
    : {
        index: true,
        follow: true,
        googleBot: {
          index: true,
          follow: true,
          'max-snippet': -1,
          'max-image-preview': 'large',
          'max-video-preview': -1,
        },
      };

  return {
    title: options.useAbsoluteTitle ? { absolute: titleText } : titleText,
    description,
    ...(options.keywords ? { keywords: options.keywords } : {}),
    alternates: {
      canonical: canonicalUrl,
    },
    robots,
    openGraph: {
      type: 'website',
      locale: 'ru_KZ',
      alternateLocale: ['kk_KZ', 'en_US'],
      url: canonicalUrl,
      siteName: 'etecSpace — ЕТЭК',
      title: titleText,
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
      title: titleText,
      description,
      images: ['/icons/icon-512.png'],
    },
    ...(google || yandex
      ? {
          verification: {
            ...(google ? { google } : {}),
            ...(yandex ? { yandex } : {}),
          },
        }
      : {}),
  };
}

/**
 * Builds root layout metadata for the portal with sanitized verification tags
 * and default canonical pointing to /login.
 */
export function buildRootMetadata(overrides?: {
  google?: string | null;
  yandex?: string | null;
  siteUrl?: string;
}): Metadata {
  const siteUrl = (overrides?.siteUrl || SITE_URL).replace(/\/+$/, '');
  const codes = resolveVerificationCodes(overrides);
  const loginCanonical = buildCanonicalUrl('/login', siteUrl);

  return {
    metadataBase: new URL(siteUrl),
    title: {
      default: DEFAULT_SEO_TITLE,
      template: DEFAULT_SEO_TITLE_TEMPLATE,
    },
    description: DEFAULT_SEO_DESCRIPTION,
    keywords: DEFAULT_SEO_KEYWORDS,
    applicationName: 'etecSpace',
    authors: [{ name: 'Учреждение «Евразийский технико-экономический колледж»' }],
    creator: 'ЕТЭК (г. Алматы)',
    publisher: 'ЕТЭК (г. Алматы)',
    alternates: {
      canonical: loginCanonical,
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
      url: loginCanonical,
      siteName: 'etecSpace — ЕТЭК',
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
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
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
      images: ['/icons/icon-512.png'],
    },
    verification: {
      google: codes.google,
      yandex: codes.yandex,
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

/**
 * Generates sitemap.xml entries. By default includes ONLY /login because "/" redirects to "/login".
 */
export function buildSitemapEntries(
  pages: SitemapPageConfig[] = [
    { path: '/login', changeFrequency: 'weekly', priority: 1 },
  ],
  siteUrl: string = SITE_URL
): MetadataRoute.Sitemap {
  const now = new Date();
  return pages.map((p) => ({
    url: buildCanonicalUrl(p.path, siteUrl),
    lastModified: p.lastModified || now,
    changeFrequency: p.changeFrequency || 'weekly',
    priority: p.priority ?? 0.8,
  }));
}
