import { APP_NAME, APP_SHORT_NAME } from '../shared/brand';

export type ManifestIcon = { src: string; sizes: string; type: string; purpose?: string };
export type ManifestShortcut = {
  name: string;
  short_name?: string;
  description?: string;
  url: string;
  icons?: ManifestIcon[];
};

export const manifest = {
  name: APP_NAME,
  short_name: APP_SHORT_NAME,
  description: 'Comida, natación, gimnasio y descanso en un solo lugar.',
  lang: 'es-MX',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  orientation: 'portrait' as const,
  background_color: '#f7f3eb',
  theme_color: '#f7f3eb',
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
  shortcuts: [
    {
      name: '+250 ml agua',
      short_name: '+250 ml',
      description: 'Registra un vaso de agua al instante.',
      url: '/?quick=water',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Dictar entreno o agua',
      short_name: 'Dictado',
      description: 'Dicta entreno, agua o molestias en una frase.',
      url: '/?quick=voice',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Modo piscina',
      short_name: 'Piscina',
      description: 'Abre el reloj y bloques para entrenar en alberca.',
      url: '/entreno/piscina',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Nueva comida',
      short_name: 'Comida',
      description: 'Registra una comida nueva.',
      url: '/comida',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    },
  ] as ManifestShortcut[],
};
