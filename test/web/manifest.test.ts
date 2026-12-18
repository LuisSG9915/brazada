import { it, expect } from 'vitest';
import { manifest } from '../../src/web/pwa-manifest';

it('manifiesto instalable: standalone, es-MX, iconos 192/512 y maskable', () => {
  expect(manifest).toMatchObject({ name: 'Tali Fitness', display: 'standalone', lang: 'es-MX', start_url: '/' });
  const sizes = manifest.icons.map((i) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose?.includes('maskable'))).toBe(true);
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
});

it('manifiesto declara share_target para recibir capturas de imagen por POST', () => {
  expect(manifest.share_target).toEqual({
    action: '/share-target',
    method: 'POST',
    enctype: 'multipart/form-data',
    params: {
      files: [{ name: 'image', accept: ['image/*'] }],
    },
  });
});
