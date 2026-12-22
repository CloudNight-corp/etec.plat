import type { MetadataRoute } from 'next';

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.etecedu.kz').replace(
  /\/+$/,
  ''
);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/login', '/verify/'],
        disallow: [
          '/api/',
          '/admin',
          '/dashboard',
          '/journal',
          '/schedule',
          '/statements',
          '/registrar',
          '/orders',
          '/finance',
          '/academic-debts',
          '/unlock-requests',
          '/rup',
          '/vychetka',
          '/umkd',
          '/assignments',
          '/services',
          '/transcript',
          '/gpa',
          '/mail',
          '/security',
          '/curator-analytics',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
