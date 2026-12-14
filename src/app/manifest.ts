import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'etecSpace',
    short_name: 'etecSpace',
    description:
      'Автоматизированная информационная система управления учебным процессом ЕТЭК',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#F3F5F8',
    theme_color: '#182840',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
