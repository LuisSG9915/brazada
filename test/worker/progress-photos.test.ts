import { SELF, env } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { runR2OrphanGc } from '../../src/worker/meals/r2-gc';
import { MAX_PROGRESS_PHOTOS } from '../../src/shared/progress-photos';

const IMG = `data:image/webp;base64,${btoa('RIFF\x04\x00\x00\x00WEBPVP8 ')}`;
const shot = (over: object = {}) => ({ local_date: '2026-11-01', pose: 'frente', image: IMG, ...over });
const keys = async () => (await env.PHOTOS.list()).objects.map((o) => o.key).filter((k) => k.includes('/progress/'));

function client(u: string) {
  const call = (method: string, path = '', body?: unknown) =>
    SELF.fetch(`https://x/api/progress-photos${path}`, {
      method,
      headers: { cookie: `sid=s_${u}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  return { call, list: async () => (await call('GET')).json<any>() };
}
async function login(u: string, health = true) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES (?,?,'2026-01-01T00:00:00Z')").bind(u, `${u}@x.com`),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    ...(health ? [grantConsent(u)] : []),
  ]);
  return client(u);
}
beforeEach(async () => {
  await resetDb();
  const all = (await env.PHOTOS.list()).objects.map((o) => o.key);
  if (all.length) await env.PHOTOS.delete(all);
});

it('exige el permiso de fotos y el de datos de salud', async () => {
  const a = await login('u1'),
    b = await login('u2', false);
  expect((await a.call('POST', '', shot())).status).toBe(403);
  expect((await b.call('POST', '/consent', {})).status).toBe(403);
  expect((await a.call('POST', '/consent', {})).status).toBe(200);
  expect((await a.call('POST', '', shot())).status).toBe(201);
  await env.DB.prepare("UPDATE profiles SET birth_date = '2015-01-01' WHERE user_id = 'u1'").run();
  expect((await a.call('POST', '', shot({ pose: 'lado' }))).status).toBe(403);
});

it('sube, sirve sin caché, reemplaza la del mismo día y pose, y borra', async () => {
  const a = await login('u1'),
    b = await login('u2');
  await a.call('POST', '/consent', {});
  const first = await (await a.call('POST', '', shot())).json<any>();
  const img = await a.call('GET', `/${first.id}/image`);
  expect(img.headers.get('cache-control')).toBe('private, no-store');
  expect(img.headers.get('content-type')).toBe('image/webp');
  await img.arrayBuffer();
  expect((await b.call('GET', `/${first.id}/image`)).status).toBe(404);
  expect((await b.call('DELETE', `/${first.id}`)).status).toBe(404);
  expect((await b.list()).photos).toEqual([]);

  const second = await (await a.call('POST', '', shot())).json<any>();
  expect(await a.list()).toEqual({
    consent: true,
    photos: [{ id: second.id, local_date: '2026-11-01', pose: 'frente', ext: 'webp' }],
  });
  await vi.waitFor(async () => expect(await keys()).toEqual([`u1/progress/${second.id}.webp`]));
  expect((await a.call('DELETE', `/${second.id}`)).status).toBe(200);
  expect(await keys()).toEqual([]);
});

it('rechaza fecha futura, contenido que no es imagen y pasar del máximo', async () => {
  const a = await login('u1');
  await a.call('POST', '/consent', {});
  expect((await a.call('POST', '', shot({ local_date: '2999-01-01' }))).status).toBe(400);
  expect((await a.call('POST', '', shot({ image: `data:image/webp;base64,${btoa('<html></html>')}` }))).status).toBe(
    400,
  );
  expect((await a.call('POST', '', shot({ pose: 'otra' }))).status).toBe(400);
  await env.DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ${MAX_PROGRESS_PHOTOS})
    INSERT INTO progress_photos SELECT 'p'||i, 'u1', date('2020-01-01', '+'||i||' days'), 'lado', 'u1/progress/p'||i, 'x' FROM n`,
  ).run();
  expect((await a.call('POST', '', shot())).status).toBe(409);
  expect(await keys()).toEqual([]);
});

it('borrar todas retira el permiso y no toca otras fotos', async () => {
  const a = await login('u1');
  await a.call('POST', '/consent', {});
  await a.call('POST', '', shot());
  await a.call('POST', '', shot({ pose: 'lado' }));
  await env.PHOTOS.put('u1/comida.webp', 'x');
  expect((await a.call('DELETE')).status).toBe(200);
  expect(await a.list()).toEqual({ consent: false, photos: [] });
  expect(await keys()).toEqual([]);
  expect(await env.PHOTOS.head('u1/comida.webp')).not.toBeNull();
  expect((await a.call('POST', '', shot())).status).toBe(403);
});

it('la limpieza diaria conserva las fotos de progreso y quita las huérfanas', async () => {
  const a = await login('u1');
  await a.call('POST', '/consent', {});
  const p = await (await a.call('POST', '', shot())).json<any>();
  await env.PHOTOS.put('u1/progress/huerfana.webp', 'x');
  await runR2OrphanGc(env, { now: new Date(Date.now() + 3 * 86_400_000) });
  expect(await keys()).toEqual([`u1/progress/${p.id}.webp`]);
});
