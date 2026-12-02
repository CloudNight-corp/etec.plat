import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'АИС «ETEC Platonus»',
    short_name: 'ETEC Platonus',
    description:
      'Автоматизированная информационная система управления учебным процессом ЕТЭК',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#FFF7ED',
    theme_color: '#EA580C',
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
