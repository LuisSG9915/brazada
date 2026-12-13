export type ManifestIcon = { src: string; sizes: string; type: string; purpose?: string };

export const manifest = {
  name: 'Brazada',
  short_name: 'Brazada',
  description: 'Comida, natación, gimnasio y descanso en un solo lugar.',
  lang: 'es-MX',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  orientation: 'portrait' as const,
  background_color: '#e8f2f1',
  theme_color: '#e8f2f1',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ] as ManifestIcon[],
  share_target: {
    action: '/share-target',
    method: 'POST' as const,
    enctype: 'multipart/form-data' as const,
    params: {
      files: [{ name: 'image', accept: ['image/*'] }],
    },
  },
};
