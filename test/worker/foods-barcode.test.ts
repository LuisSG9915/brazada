import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { resolveBarcode } from '../../src/worker/foods/barcode';
import type { Fetcher } from '../../src/worker/foods/off';

const NOW = '2026-12-09T12:00:00Z';
const CODE = '5901234123457';
async function login(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
  ]);
  return `sid=s_${u}`;
}
const send = (cookie: string, method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

async function shared(
  id: string,
  by: string,
  status: 'pendiente' | 'aprobado' | 'oculto',
  barcode = CODE,
  source: 'off' | 'user' = 'user',
) {
  await env.DB.prepare(
    `INSERT INTO foods (id, owner_user_id, source, barcode, name_es, aliases, kcal, protein_g, carbs_g, fat_g,
       verified, updated_at, created_by, review_status)
     VALUES (?, NULL, ?, ?, ?, '', 410, 12, 72, 7.5, 0, ?, ?, ?)`,
  )
    .bind(id, source, barcode, `Galleta ${id}`, NOW, by, status)
    .run();
}
async function own(id: string, uid: string, barcode = CODE) {
  await env.DB.prepare(
    `INSERT INTO foods (id, owner_user_id, source, barcode, name_es, aliases, kcal, protein_g, carbs_g, fat_g, verified, updated_at)
     VALUES (?, ?, 'user', ?, ?, '', 300, 5, 50, 5, 0, ?)`,
  )
    .bind(id, uid, barcode, `Propio ${id}`, NOW)
    .run();
}

const offBody = (extra: Record<string, unknown> = {}) => ({
  status: 1,
  product: {
    product_name: 'Galleta Maria',
    brands: 'Gamesa',
    serving_quantity: 30,
    serving_size: '30 g',
    nutriments: { 'energy-kcal_100g': 430, proteins_100g: 7, carbohydrates_100g: 75, fat_100g: 11, sodium_100g: 0.4 },
    ...extra,
  },
});
const okFetcher =
  (body: unknown, calls?: { n: number }): Fetcher =>
  async () => {
    if (calls) calls.n++;
    return new Response(JSON.stringify(body), { status: 200 });
  };
const noCall: Fetcher = async () => {
  throw new Error('no debía consultar OFF');
};
const ctx = (userId: string, fetcher?: Fetcher) => ({ env, userId, fetcher });

beforeEach(resetDb);

it('el propio gana sobre el compartido aprobado', async () => {
  await login('u1');
  await login('u2');
  await shared('s1', 'u1', 'aprobado');
  await own('mine', 'u2');
  const r: any = await resolveBarcode(ctx('u2', noCall), CODE);
  expect(r.status).toBe('found');
  expect(r.food.id).toBe('mine');
  expect(r.food.owner).toBe('mio');
});

it('compartido aprobado → found', async () => {
  await login('u1');
  await login('u2');
  await shared('s1', 'u1', 'aprobado');
  const r: any = await resolveBarcode(ctx('u2', noCall), CODE);
  expect(r.status).toBe('found');
  expect(r.food).toMatchObject({ id: 's1', owner: 'global', barcode: CODE, review_status: 'aprobado' });
});

it('pendiente propio → found; pendiente ajeno → in_review', async () => {
  await login('u1');
  await login('u2');
  await shared('s1', 'u2', 'pendiente');
  const mine: any = await resolveBarcode(ctx('u2', noCall), CODE);
  expect(mine).toMatchObject({ status: 'found' });
  expect(mine.food).toMatchObject({ id: 's1', owner: 'mio', review_status: 'pendiente' });
  await env.DB.prepare("UPDATE foods SET created_by = 'u1' WHERE id = 's1'").run();
  expect(await resolveBarcode(ctx('u2', noCall), CODE)).toEqual({ status: 'in_review' });
});

it('pendiente ajeno que vino de Open Food Facts → borrador para revisar', async () => {
  await login('u1');
  await login('u2');
  await shared('s1', 'u1', 'pendiente', CODE, 'off');
  const r: any = await resolveBarcode(ctx('u2', noCall), CODE);
  expect(r.status).toBe('draft');
  expect(r.draft).toMatchObject({ barcode: CODE });
  expect(r.draft).not.toHaveProperty('id');
});

it('oculto de otro → not_found sin consultar OFF', async () => {
  await login('u1');
  await login('u2');
  await shared('s1', 'u1', 'oculto');
  expect(await resolveBarcode(ctx('u2', noCall), CODE)).toEqual({ status: 'not_found', barcode: CODE });
});

it('OFF completo inserta compartido pendiente y la segunda llamada no consulta', async () => {
  await login('u2');
  const calls = { n: 0 };
  const r: any = await resolveBarcode(ctx('u2', okFetcher(offBody(), calls)), CODE);
  expect(r.status).toBe('found');
  expect(r.food).toMatchObject({
    name_es: 'Galleta Maria',
    brand: 'Gamesa',
    barcode: CODE,
    owner: 'mio',
    review_status: 'pendiente',
  });
  const row = await env.DB.prepare(
    'SELECT owner_user_id, source, review_status, created_by, portion_source FROM foods WHERE id = ?',
  )
    .bind(r.food.id)
    .first<any>();
  expect(row).toEqual({
    owner_user_id: null,
    source: 'off',
    review_status: 'pendiente',
    created_by: 'u2',
    portion_source: 'off',
  });
  const r2: any = await resolveBarcode(ctx('u2', noCall), CODE);
  expect(r2.status).toBe('found');
  expect(r2.food.id).toBe(r.food.id);
  expect(calls.n).toBe(1);
});

it('OFF parcial → draft sin insertar; missing → not_found', async () => {
  await login('u2');
  const partial = offBody({ nutriments: { 'energy-kcal_100g': 430 } });
  const r: any = await resolveBarcode(ctx('u2', okFetcher(partial)), CODE);
  expect(r.status).toBe('draft');
  expect(r.draft).toMatchObject({ name_es: 'Galleta Maria', kcal: 430, barcode: CODE });
  expect((await env.DB.prepare('SELECT count(*) n FROM foods WHERE barcode = ?').bind(CODE).first<any>()).n).toBe(0);
  expect(await resolveBarcode(ctx('u2', okFetcher({ status: 0 })), CODE)).toEqual({
    status: 'not_found',
    barcode: CODE,
  });
});

it('carrera en inserción OFF: no lanza y devuelve in_review', async () => {
  await login('u1');
  await login('u2');
  const racing: Fetcher = async () => {
    await shared('race', 'u1', 'pendiente');
    return new Response(JSON.stringify(offBody()), { status: 200 });
  };
  expect(await resolveBarcode(ctx('u2', racing), CODE)).toEqual({ status: 'in_review' });
});

it('GET /api/foods/barcode/123 → 400 codigo_invalido; válido → lookup', async () => {
  const c = await login('u1');
  const bad = await send(c, 'GET', '/api/foods/barcode/123');
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: 'codigo_invalido' });
  await shared('s1', 'u2', 'aprobado');
  const ok = await send(c, 'GET', `/api/foods/barcode/${CODE}`);
  expect(ok.status).toBe(200);
  expect((await ok.json<any>()).status).toBe('found');
});

const base = { name_es: 'Galleta nueva', aliases: '', kcal: 400, protein_g: 6, carbs_g: 70, fat_g: 10 };

it('POST con barcode y sin compartido → compartido pendiente', async () => {
  const c = await login('u1');
  const res = await send(c, 'POST', '/api/foods', { ...base, barcode: CODE });
  expect(res.status).toBe(201);
  const f = await res.json<any>();
  expect(f.owner).toBe('mio');
  const row = await env.DB.prepare('SELECT owner_user_id, review_status, created_by, source FROM foods WHERE id = ?')
    .bind(f.id)
    .first<any>();
  expect(row).toEqual({ owner_user_id: null, review_status: 'pendiente', created_by: 'u1', source: 'user' });
});

it('POST con barcode ya compartido → privado', async () => {
  const c = await login('u2');
  await login('u1');
  await shared('s1', 'u1', 'aprobado');
  const res = await send(c, 'POST', '/api/foods', { ...base, barcode: CODE });
  expect(res.status).toBe(201);
  const f = await res.json<any>();
  const row = await env.DB.prepare('SELECT owner_user_id, review_status FROM foods WHERE id = ?')
    .bind(f.id)
    .first<any>();
  expect(row).toEqual({ owner_user_id: 'u2', review_status: null });
});

it('POST sin barcode es privado y borra la foto de etiqueta enviada', async () => {
  const c = await login('u1');
  const key = 'labels/u1/x.jpg';
  await env.PHOTOS.put(key, 'img');
  const res = await send(c, 'POST', '/api/foods', { ...base, label_photo_key: key });
  expect(res.status).toBe(201);
  const f = await res.json<any>();
  const row = await env.DB.prepare('SELECT owner_user_id, label_photo_key FROM foods WHERE id = ?')
    .bind(f.id)
    .first<any>();
  expect(row).toEqual({ owner_user_id: 'u1', label_photo_key: null });
  expect(await env.PHOTOS.get(key)).toBeNull();
});

it('POST compartido conserva label_photo_key', async () => {
  const c = await login('u1');
  const key = 'labels/u1/y.jpg';
  await env.PHOTOS.put(key, 'img');
  const f = await (
    await send(c, 'POST', '/api/foods', { ...base, barcode: CODE, label_photo_key: key, portion_source: 'etiqueta' })
  ).json<any>();
  const row = await env.DB.prepare('SELECT label_photo_key, portion_source FROM foods WHERE id = ?')
    .bind(f.id)
    .first<any>();
  expect(row).toEqual({ label_photo_key: key, portion_source: 'etiqueta' });
  expect(await env.PHOTOS.get(key)).not.toBeNull();
});

it('POST con barcode inválido → 400 datos_invalidos', async () => {
  const c = await login('u1');
  const res = await send(c, 'POST', '/api/foods', { ...base, barcode: '123' });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'datos_invalidos' });
});

it('la marca se agrega a aliases y es buscable sin duplicar', async () => {
  const c = await login('u1');
  const f = await (
    await send(c, 'POST', '/api/foods', { ...base, name_es: 'Pan blanco rebanado', brand: 'Bimbo' })
  ).json<any>();
  const hits = await (await send(c, 'GET', '/api/foods?q=bimbo')).json<any[]>();
  expect(hits.map((h) => h.id)).toContain(f.id);
  const g = await (
    await send(c, 'POST', '/api/foods', { ...base, name_es: 'Pan integral', aliases: 'bimbo integral', brand: 'Bimbo' })
  ).json<any>();
  const row = await env.DB.prepare('SELECT aliases FROM foods WHERE id = ?').bind(g.id).first<any>();
  expect(row.aliases).toBe('bimbo integral');
});

it('PUT: u1 edita su compartido pendiente; aprobado 404; u2 no edita el de u1', async () => {
  const c1 = await login('u1');
  const c2 = await login('u2');
  const f = await (await send(c1, 'POST', '/api/foods', { ...base, barcode: CODE })).json<any>();
  const upd = await send(c1, 'PUT', `/api/foods/${f.id}`, { ...base, barcode: CODE, name_es: 'Galleta editada' });
  expect(upd.status).toBe(200);
  expect((await upd.json<any>()).name_es).toBe('Galleta editada');
  expect((await send(c2, 'PUT', `/api/foods/${f.id}`, { ...base, barcode: CODE })).status).toBe(404);
  expect((await send(c2, 'PUT', `/api/foods/${f.id}`, { ...base, barcode: '4006381333931' })).status).toBe(404);
  await env.DB.prepare("UPDATE foods SET review_status = 'aprobado' WHERE id = ?").bind(f.id).run();
  expect((await send(c1, 'PUT', `/api/foods/${f.id}`, { ...base, barcode: CODE })).status).toBe(404);
});

it('PUT sobre compartido pendiente: el código es inmutable', async () => {
  const c1 = await login('u1');
  const f = await (await send(c1, 'POST', '/api/foods', { ...base, barcode: CODE })).json<any>();
  await shared('other', 'u2', 'aprobado', '4006381333931');
  const diff = await send(c1, 'PUT', `/api/foods/${f.id}`, { ...base, barcode: '4006381333931' });
  expect(diff.status).toBe(400);
  expect(await diff.json()).toEqual({ error: 'codigo_no_editable' });
  const omit = await send(c1, 'PUT', `/api/foods/${f.id}`, { ...base });
  expect(omit.status).toBe(400);
  expect(await omit.json()).toEqual({ error: 'codigo_no_editable' });
  const same = await send(c1, 'PUT', `/api/foods/${f.id}`, { ...base, barcode: CODE, kcal: 123 });
  expect(same.status).toBe(200);
  const row = await env.DB.prepare('SELECT kcal, barcode FROM foods WHERE id = ?').bind(f.id).first<any>();
  expect(row).toEqual({ kcal: 123, barcode: CODE });
});

it('POST compartido solo acepta label_photo_key con el prefijo del usuario', async () => {
  const c = await login('u1');
  const bad = await (
    await send(c, 'POST', '/api/foods', { ...base, barcode: CODE, label_photo_key: 'labels/otro/x.webp' })
  ).json<any>();
  expect(
    (await env.DB.prepare('SELECT label_photo_key k FROM foods WHERE id = ?').bind(bad.id).first<any>()).k,
  ).toBeNull();
  await env.DB.prepare('DELETE FROM foods WHERE id = ?').bind(bad.id).run();
  const ok = await (
    await send(c, 'POST', '/api/foods', { ...base, barcode: CODE, label_photo_key: 'labels/u1/x.webp' })
  ).json<any>();
  expect((await env.DB.prepare('SELECT label_photo_key k FROM foods WHERE id = ?').bind(ok.id).first<any>()).k).toBe(
    'labels/u1/x.webp',
  );
});
