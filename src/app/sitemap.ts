import type { MetadataRoute } from 'next';
import { buildSitemapEntries } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  return buildSitemapEntries([
    {
      path: '/login',
      changeFrequency: 'weekly',
      priority: 1,
    },
  ]);
}
