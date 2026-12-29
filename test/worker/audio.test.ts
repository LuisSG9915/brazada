import { env, SELF } from 'cloudflare:test';
import { Hono } from 'hono';
import { beforeEach, expect, it } from 'vitest';
import type { AppEnv } from '../../src/worker/env';
import { audioRoutes } from '../../src/worker/audio/routes';

const FILE = 'olas-1234abcd.m4a';
const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

/** El bucket de verdad de las pruebas (R2 local), con el nombre que tiene en producción. */
const app = new Hono<AppEnv>();
app.use('*', async (c, next) => {
  c.env = { ...env, EXERCISE_VIDEOS: env.PHOTOS } as AppEnv['Bindings'];
  await next();
});
app.route('/audio', audioRoutes);

beforeEach(async () => {
  await env.PHOTOS.put(`audio/${FILE}`, bytes);
});

it('sirve la pista completa, pública e inmutable', async () => {
  const res = await app.request(`/audio/${FILE}`);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('audio/mp4');
  expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('content-length')).toBe('10');
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
});

it('Range: un tramo responde 206 y uno imposible, 416', async () => {
  const part = await app.request(`/audio/${FILE}`, { headers: { Range: 'bytes=2-4' } });
  expect(part.status).toBe(206);
  expect(part.headers.get('content-type')).toBe('audio/mp4');
  expect(part.headers.get('content-range')).toBe('bytes 2-4/10');
  expect(new Uint8Array(await part.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4]));

  const bad = await app.request(`/audio/${FILE}`, { headers: { Range: 'bytes=99-' } });
  expect(bad.status).toBe(416);
  expect(bad.headers.get('content-range')).toBe('bytes */10');
});

it('HEAD da el tamaño sin cuerpo', async () => {
  const res = await app.request(`/audio/${FILE}`, { method: 'HEAD' });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-length')).toBe('10');
  expect((await res.arrayBuffer()).byteLength).toBe(0);
});

it('404 con un nombre inválido o una pista que no existe', async () => {
  await env.PHOTOS.put('audio/olas.m4a', bytes);
  await env.PHOTOS.put('x-1234abcd.m4a', bytes);
  for (const file of [
    'olas.m4a',
    'olas-1234abcd.mp4',
    '..%2Fx-1234abcd.m4a',
    'OLAS-1234abcd.m4a',
    'lluvia-1234abcd.m4a',
  ])
    expect((await app.request(`/audio/${file}`)).status, file).toBe(404);
});

it('en la app es pública: sin sesión da 404 y no 401 ni la página', async () => {
  const res = await SELF.fetch('https://x/audio/lluvia-1234abcd.m4a');
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type') ?? '').not.toContain('text/html');
});
