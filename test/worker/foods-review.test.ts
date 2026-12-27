import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { isReviewer } from '../../src/worker/foods/review';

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
  photo: string | null = null,
  at = NOW,
) {
  await env.DB.prepare(
    `INSERT INTO foods (id, owner_user_id, source, barcode, name_es, aliases, kcal, protein_g, carbs_g, fat_g,
       verified, updated_at, created_by, review_status, label_photo_key)
     VALUES (?, NULL, 'off', ?, ?, '', 410, 12, 72, 7.5, 0, ?, ?, ?, ?)`,
  )
    .bind(id, barcode, `Galleta ${id}`, at, by, status, photo)
    .run();
}

let rev: string, u1: string, u2: string;
beforeEach(async () => {
  await resetDb();
  rev = await login('rev');
  u1 = await login('u1');
  u2 = await login('u2');
});

it('no revisor: 403 en los tres endpoints', async () => {
  for (const [m, p] of [
    ['GET', '/api/foods/review'],
    ['POST', '/api/foods/review/f1'],
    ['GET', '/api/foods/review/photo/labels/u1/a.jpg'],
  ] as const) {
    const r = await send(u1, m, p, m === 'POST' ? { action: 'aprobar' } : undefined);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'solo_revisores' });
  }
});

it('isReviewer ignora mayúsculas y espacios', async () => {
  const e = { ...env, REVIEWER_EMAILS: ' Rev@X.com ,otro@x.com' };
  expect(await isReviewer(e, 'rev')).toBe(true);
  expect(await isReviewer(e, 'u1')).toBe(false);
  expect(await isReviewer({ ...env, REVIEWER_EMAILS: undefined }, 'rev')).toBe(false);
});

it('GET lista solo pendientes con el correo del creador, más antiguos primero', async () => {
  await shared('f2', 'u1', 'pendiente', '4006381333931', 'labels/u1/a.jpg', '2026-12-09T13:00:00Z');
  await shared('f1', 'u1', 'pendiente', CODE, null, '2026-12-09T11:00:00Z');
  await shared('f3', 'u1', 'aprobado', '7501055363057');
  const r = await send(rev, 'GET', '/api/foods/review');
  const list = (await r.json()) as any[];
  expect(list.map((f) => f.id)).toEqual(['f1', 'f2']);
  expect(list[0].created_by_email).toBe('u1@x.com');
  expect(list[0].label_photo_url).toBeNull();
  expect(list[1].label_photo_url).toBe('/api/foods/review/photo/' + encodeURIComponent('labels/u1/a.jpg'));
  expect(list[0].source).toBe('off');
});

it('aprobar deja el alimento visible para otros', async () => {
  await shared('f1', 'u1', 'pendiente');
  const r = await send(rev, 'POST', '/api/foods/review/f1', { action: 'aprobar' });
  expect(r.status).toBe(200);
  expect(((await r.json()) as any).review_status).toBe('aprobado');
  const row = await env.DB.prepare('SELECT reviewed_by, reviewed_at FROM foods WHERE id = ?').bind('f1').first<any>();
  expect(row.reviewed_by).toBe('rev');
  expect(row.reviewed_at).not.toBeNull();
  const s = (await (await send(u2, 'GET', '/api/foods?q=galleta')).json()) as any[];
  expect(s.map((f) => f.id)).toContain('f1');
});

it('aprobar con values guarda la corrección; inválidos dan 400', async () => {
  await shared('f1', 'u1', 'pendiente');
  const bad = await send(rev, 'POST', '/api/foods/review/f1', { action: 'aprobar', values: { name_es: 'x' } });
  expect(bad.status).toBe(400);
  const ok = await send(rev, 'POST', '/api/foods/review/f1', {
    action: 'aprobar',
    values: { name_es: 'Galleta corregida', kcal: 400, protein_g: 12, carbs_g: 70, fat_g: 7, barcode: '4006381333931' },
  });
  expect(ok.status).toBe(200);
  const f = (await ok.json()) as any;
  expect(f.kcal).toBe(400);
  expect(f.name_es).toBe('Galleta corregida');
  expect(f.barcode).toBe(CODE);
  expect(f.review_status).toBe('aprobado');
});

it('ocultar: u2 no lo ve y el creador sí', async () => {
  await shared('f1', 'u1', 'pendiente');
  const r = await send(rev, 'POST', '/api/foods/review/f1', { action: 'ocultar' });
  expect(((await r.json()) as any).review_status).toBe('oculto');
  const q = async (c: string) =>
    ((await (await send(c, 'GET', '/api/foods?q=galleta')).json()) as any[]).map((f) => f.id);
  expect(await q(u2)).not.toContain('f1');
  expect(await q(u1)).toContain('f1');
});

it('POST sobre no pendiente o inexistente: 404', async () => {
  await shared('f1', 'u1', 'aprobado');
  expect((await send(rev, 'POST', '/api/foods/review/f1', { action: 'ocultar' })).status).toBe(404);
  expect((await send(rev, 'POST', '/api/foods/review/nada', { action: 'aprobar' })).status).toBe(404);
});

it('foto: revisor recibe bytes; fuera de labels/ es 404', async () => {
  await env.PHOTOS.put('labels/u1/a.jpg', new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/jpeg' } });
  await env.PHOTOS.put('u1/meal.jpg', new Uint8Array([9]), { httpMetadata: { contentType: 'image/jpeg' } });
  const r = await send(rev, 'GET', '/api/foods/review/photo/' + encodeURIComponent('labels/u1/a.jpg'));
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toBe('image/jpeg');
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([1, 2, 3]);
  expect((await send(rev, 'GET', '/api/foods/review/photo/' + encodeURIComponent('u1/meal.jpg'))).status).toBe(404);
  expect((await send(rev, 'GET', '/api/foods/review/photo/labels/u1/nada.jpg')).status).toBe(404);
});

it('/api/me expone is_reviewer', async () => {
  expect(((await (await send(rev, 'GET', '/api/me')).json()) as any).is_reviewer).toBe(true);
  expect(((await (await send(u1, 'GET', '/api/me')).json()) as any).is_reviewer).toBe(false);
});
