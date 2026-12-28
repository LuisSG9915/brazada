import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { resetDb } from './helpers';
import worker from '../../src/worker/index';
import { runR2OrphanGc } from '../../src/worker/meals/r2-gc';
import { runPhotoCopy } from '../../src/worker/photo-copy';
import { PHOTO_CONTROL } from '../../src/shared/photo-control';
import type { StatusReport } from '../../src/shared/status';

const PHOTOS = env.PHOTOS;
const COPY = env.PHOTOS_COPY!;
const DAY = 86_400_000;
const later = (days: number) => new Date(Date.now() + days * DAY);
const e = { DB: env.DB, PHOTOS, PHOTOS_COPY: COPY };

const keys = async (b: R2Bucket, prefix = '') => (await b.list({ prefix })).objects.map((o) => o.key);
const text = async (b: R2Bucket, k: string) => (await b.get(k))?.text();
const meal = (id: string, key: string, deleted: string | null = null) =>
  env.DB.prepare(
    "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,photo_key,updated_at,deleted_at) VALUES (?,'u1','2026-12-08','2026-12-08T14:00:00Z','comida','photo',?,'2026-12-08T14:00:00Z',?)",
  ).bind(id, key, deleted);

beforeEach(async () => {
  await resetDb();
  for (const b of [PHOTOS, COPY]) {
    const all = await keys(b);
    if (all.length) await b.delete(all);
  }
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','rev@x.com','2026-12-01')").run();
});

it('copia las fotos nuevas con su tipo, sin marcadores ni órdenes, y no repite las que ya están', async () => {
  await PHOTOS.put('u1/a.webp', 'A', { httpMetadata: { contentType: 'image/webp' } });
  await PHOTOS.put('labels/u1/l.webp', 'L');
  await PHOTOS.put('deletions/u9', '');
  await PHOTOS.put(PHOTO_CONTROL.pause, '');
  expect(await runPhotoCopy(e)).toMatchObject({ copied: 2, pending: 0 });
  expect(await keys(COPY, 'vivas/')).toEqual(['vivas/labels/u1/l.webp', 'vivas/u1/a.webp']);
  expect((await COPY.get('vivas/u1/a.webp'))!.httpMetadata?.contentType).toBe('image/webp');
  expect(await runPhotoCopy(e)).toMatchObject({ copied: 0 });
});

it('reparte el trabajo en varias vueltas y dice cuánto falta', async () => {
  for (const k of ['a', 'b', 'c']) await PHOTOS.put(`u1/${k}`, k);
  expect(await runPhotoCopy(e, { maxOps: 2 })).toMatchObject({ copied: 2, pending: 1 });
  expect(await runPhotoCopy(e, { maxOps: 2 })).toMatchObject({ copied: 1, pending: 0 });
});

it('una foto borrada queda 27 días en la copia y luego desaparece', async () => {
  await PHOTOS.put('u1/a.webp', 'A');
  await runPhotoCopy(e);
  await PHOTOS.delete('u1/a.webp');
  await runPhotoCopy(e);
  expect(await keys(COPY, 'vivas/')).toEqual([]);
  expect(await text(COPY, 'borradas/u1/a.webp')).toBe('A');
  await runPhotoCopy(e, { now: later(26.9) });
  expect(await keys(COPY, 'borradas/')).toHaveLength(1);
  await runPhotoCopy(e, { now: later(27.1) });
  expect(await keys(COPY, 'borradas/')).toEqual([]);
});

it('recuperar devuelve solo lo que la base todavía usa y nunca lo de una cuenta borrada', async () => {
  for (const k of ['u1/viva.webp', 'u1/quitada.webp', 'u2/x.webp']) await PHOTOS.put(k, k);
  await runPhotoCopy(e);
  await PHOTOS.delete(['u1/viva.webp', 'u1/quitada.webp', 'u2/x.webp']);
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u2','b@x.com','2026-12-01')").run();
  await env.DB.batch([
    meal('m1', 'u1/viva.webp'),
    meal('m2', 'u1/quitada.webp', '2026-12-09'),
    meal('m3', 'u2/x.webp'),
  ]);
  await PHOTOS.put('deletions/u2', '');
  await runPhotoCopy(e);
  expect(await PHOTOS.head('u1/viva.webp')).toBeNull(); // sin la orden no se toca nada

  await COPY.put(PHOTO_CONTROL.restore, '');
  expect(await runPhotoCopy(e)).toMatchObject({ restored: 1 });
  expect(await text(PHOTOS, 'u1/viva.webp')).toBe('u1/viva.webp');
  expect(await PHOTOS.head('u1/quitada.webp')).toBeNull();
  expect(await PHOTOS.head('u2/x.webp')).toBeNull();
  expect(await COPY.head(PHOTO_CONTROL.restore)).toBeNull(); // la orden se cumple una vez
  expect(await text(COPY, 'vivas/u1/viva.webp')).toBe('u1/viva.webp');
});

it('recuperar muchas sigue en la vuelta siguiente', async () => {
  for (const k of ['a', 'b', 'c']) {
    await PHOTOS.put(`u1/${k}`, k);
    await meal(k, `u1/${k}`).run();
  }
  await runPhotoCopy(e);
  await PHOTOS.delete(['u1/a', 'u1/b', 'u1/c']);
  await COPY.put(PHOTO_CONTROL.restore, '');
  await runPhotoCopy(e, { maxOps: 2 });
  expect(await COPY.head(PHOTO_CONTROL.restore)).not.toBeNull();
  await runPhotoCopy(e, { maxOps: 2 });
  await runPhotoCopy(e, { maxOps: 2 });
  expect(await keys(PHOTOS)).toEqual(['u1/a', 'u1/b', 'u1/c']);
  expect(await COPY.head(PHOTO_CONTROL.restore)).toBeNull();
});

it('sin almacén de copia no hace nada', async () => {
  expect(await runPhotoCopy({ DB: env.DB, PHOTOS })).toBeNull();
});

const orphans = async (n: number) => {
  for (let i = 0; i < n; i++) await PHOTOS.put(`u1/h${i}`, 'x');
};

it('la limpieza se detiene si muchas fotos perdieron su registro, pero sí quita las que la persona borró', async () => {
  await orphans(12);
  await PHOTOS.put('u1/borrada', 'x');
  await meal('m1', 'u1/borrada', '2026-12-09').run();
  await expect(runR2OrphanGc(e, { now: later(31) })).rejects.toThrow(/limpieza de fotos detenida/);
  expect(await keys(PHOTOS)).toHaveLength(12);
  // Aceptarla vale para una sola limpieza.
  await PHOTOS.put(PHOTO_CONTROL.force, '');
  expect(await runR2OrphanGc(e, { now: later(31) })).toMatchObject({ deleted: 12 });
  expect(await keys(PHOTOS)).toEqual([]);
});

it('unas pocas huérfanas se limpian como siempre; con la base sin cuentas no se borra ninguna', async () => {
  await orphans(3);
  await env.DB.prepare('DELETE FROM users').run();
  await expect(runR2OrphanGc(e, { now: later(31) })).rejects.toThrow(/no hay cuentas/);
  expect(await keys(PHOTOS)).toHaveLength(3);
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','rev@x.com','2026-12-01')").run();
  expect(await runR2OrphanGc(e, { now: later(31) })).toMatchObject({ deleted: 3 });
});

it('en pausa la limpieza no borra nada', async () => {
  await orphans(1);
  await PHOTOS.put(PHOTO_CONTROL.pause, '');
  expect(await runR2OrphanGc(e, { now: later(31) })).toMatchObject({ deleted: 0 });
  expect(await keys(PHOTOS, 'u1/')).toHaveLength(1);
});

it('Estado de la app dice cuándo fue la última copia y si la limpieza está en pausa', async () => {
  await env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s1','u1','2999-01-01T00:00:00Z')").run();
  const get = async () =>
    (await (
      await (worker as any).fetch(
        new Request('https://x/api/status', { headers: { cookie: 'sid=s1' } }),
        env,
        createExecutionContext(),
      )
    ).json()) as StatusReport;
  expect((await get()).photos).toEqual({ last: null, cleanup_paused: false });
  await PHOTOS.put('u1/a', 'x');
  await PHOTOS.put(PHOTO_CONTROL.pause, '');
  await runPhotoCopy(e);
  expect((await get()).photos).toMatchObject({ last: { total: 1, pending: 0 }, cleanup_paused: true });
});

it('ensayo: restaurar la base a ayer sin perder las fotos de hoy', async () => {
  await PHOTOS.put('u1/ayer', 'ayer');
  await meal('ayer', 'u1/ayer').run();
  await runPhotoCopy(e);
  // Hoy se borra por error la foto de ayer y se sube otra.
  await PHOTOS.put('u1/hoy', 'hoy');
  await PHOTOS.delete('u1/ayer');
  await runPhotoCopy(e);
  // La base vuelve a ayer: conoce la foto borrada, no la de hoy.
  await PHOTOS.put(PHOTO_CONTROL.pause, '');
  await COPY.put(PHOTO_CONTROL.restore, '');
  await runR2OrphanGc(e, { now: later(31) });
  await runPhotoCopy(e);
  expect(await keys(PHOTOS, 'u1/')).toEqual(['u1/ayer', 'u1/hoy']);
});

it('si desaparecen muchas de golpe avisa, y aun así las guarda en la copia', async () => {
  await orphans(12);
  await runPhotoCopy(e);
  await PHOTOS.delete(Array.from({ length: 12 }, (_, i) => `u1/h${i}`));
  await expect(runPhotoCopy(e)).rejects.toThrow(/desaparecieron 12 de 12 fotos/);
  expect(await keys(COPY, 'borradas/')).toHaveLength(12);
  expect(await runPhotoCopy(e)).toMatchObject({ copied: 0 });
});

it('una foto recuperada no pierde su copia aunque se acabe el tope de la vuelta', async () => {
  await PHOTOS.put('u1/a', 'A');
  await meal('m1', 'u1/a').run();
  await runPhotoCopy(e);
  await PHOTOS.delete('u1/a');
  await runPhotoCopy(e);
  await COPY.put(PHOTO_CONTROL.restore, '');
  expect(await runPhotoCopy(e, { maxOps: 1 })).toMatchObject({ restored: 1, pending: 1 });
  expect(await keys(COPY, 'borradas/')).toEqual(['borradas/u1/a']);
  await runPhotoCopy(e);
  await runPhotoCopy(e);
  expect(await keys(COPY, 'vivas/')).toEqual(['vivas/u1/a']);
  expect(await keys(COPY, 'borradas/')).toEqual([]);
});
