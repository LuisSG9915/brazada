import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { defaultTrainingProfile } from '../../src/shared/training-profile';

const NOW = '2026-12-10T12:00:00Z';
let cookie = '';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,tz,created_at) VALUES (?,?,?,?)').bind(
      userId,
      `${userId}@x.com`,
      'America/Mexico_City',
      NOW,
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  cookie = `sid=s_${userId}`;
}

const call = (method: string, path: string, body?: unknown) =>
  SELF.fetch(`https://x.test${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeEach(async () => {
  await resetDb();
  await login('u1');
});

it('GET sin fila devuelve el perfil por defecto pendiente', async () => {
  const r = await (await call('GET', '/api/training-profile')).json<any>();
  expect(r.onboarding_state).toBe('pending');
  expect(r.updated_at).toBeNull();
  expect(r.equipment.natacion).toContain('aletas');
});

it('PUT guarda y GET lo devuelve; datos inválidos → 400', async () => {
  const p = { ...defaultTrainingProfile(), activities: ['natacion'], onboarding_state: 'done' };
  const put = await call('PUT', '/api/training-profile', p);
  expect(put.status).toBe(200);
  const got = await (await call('GET', '/api/training-profile')).json<any>();
  expect(got.activities).toEqual(['natacion']);
  expect(got.onboarding_state).toBe('done');
  expect(got.updated_at).toBeTruthy();

  const bad = { ...p, week: p.week.map((d, i) => (i === 0 ? { ...d, minutes: 50 } : d)) };
  expect((await call('PUT', '/api/training-profile', bad)).status).toBe(400);
});

it('remove-equipment quita aletas de natación y actualiza updated_at', async () => {
  await call('PUT', '/api/training-profile', { ...defaultTrainingProfile(), onboarding_state: 'done' });
  await env.DB.prepare("UPDATE training_profiles SET updated_at = '2020-01-01T00:00:00.000Z'").run();
  const r = await (
    await call('POST', '/api/training-profile/remove-equipment', { place: 'natacion', item: 'aletas' })
  ).json<any>();
  expect(r.equipment.natacion).not.toContain('aletas');
  expect(r.equipment.natacion).toContain('paletas');
  expect(r.updated_at > '2020-01-01').toBe(true);
  const got = await (await call('GET', '/api/training-profile')).json<any>();
  expect(got.equipment.natacion).not.toContain('aletas');
});

it('remove-equipment del último equipo de casa deja casa vacío; desconocido es no-op; inválido 400', async () => {
  const p = defaultTrainingProfile();
  await call('PUT', '/api/training-profile', { ...p, equipment: { ...p.equipment, casa: ['ligas'] } });
  const r = await (
    await call('POST', '/api/training-profile/remove-equipment', { place: 'casa', item: 'ligas' })
  ).json<any>();
  expect(r.equipment.casa).toEqual([]);
  const noop = await call('POST', '/api/training-profile/remove-equipment', { place: 'casa', item: 'nada' });
  expect(noop.status).toBe(200);
  expect((await call('POST', '/api/training-profile/remove-equipment', { place: 'x', item: 'a' })).status).toBe(400);
  expect((await call('POST', '/api/training-profile/remove-equipment', { place: 'casa', item: '' })).status).toBe(400);
});

it('ya no queda ningún ejercicio con place = gimnasio', async () => {
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM exercises WHERE place = 'gimnasio'").first<{ n: number }>();
  expect(r!.n).toBe(0);
});

const DETAIL = {
  bench: 'no',
  extras: ['cuerda'],
  dumbbells: { fixed: [{ kg: 5, count: 2 }], adjustable: null },
  kettlebells: { fixed: [], adjustable: null },
};

it('home-gear guarda el inventario sin tocar semana ni actividades', async () => {
  const d = defaultTrainingProfile();
  const week = d.week.map((x, i) => (i === 0 ? { ...x, activity: 'casa' } : x));
  await call('PUT', '/api/training-profile', { ...d, activities: ['casa'], week, onboarding_state: 'done' });
  const put = await call('PUT', '/api/training-profile/home-gear', { casa: ['mancuernas'], casa_detalle: DETAIL });
  expect(put.status).toBe(200);
  const got = await (await call('GET', '/api/training-profile')).json<any>();
  expect(got.equipment.casa).toEqual(['mancuernas']);
  expect(got.equipment.casa_detalle).toEqual(DETAIL);
  expect(got.activities).toEqual(['casa']);
  expect(got.week[0].activity).toBe('casa');
  expect(got.onboarding_state).toBe('done');
});

it('una app anterior guarda el perfil sin detalle y no borra el inventario', async () => {
  await call('PUT', '/api/training-profile/home-gear', { casa: ['mancuernas'], casa_detalle: DETAIL });
  const d = defaultTrainingProfile();
  const put = await (
    await call('PUT', '/api/training-profile', { ...d, equipment: { ...d.equipment, casa: ['mancuernas'] } })
  ).json<any>();
  expect(put.equipment.casa_detalle).toEqual(DETAIL);
  const got = await (await call('GET', '/api/training-profile')).json<any>();
  expect(got.equipment.casa_detalle).toEqual(DETAIL);
});

it('home-gear inválido → 400 y no guarda', async () => {
  const bad = { ...DETAIL, dumbbells: { fixed: [{ kg: 101, count: 2 }], adjustable: null } };
  const r = await call('PUT', '/api/training-profile/home-gear', { casa: ['mancuernas'], casa_detalle: bad });
  expect(r.status).toBe(400);
  const got = await (await call('GET', '/api/training-profile')).json<any>();
  expect(got.equipment.casa_detalle).toBeUndefined();
});

it('una copia vieja que no tocó el equipo no revierte lo que se marcó en otro teléfono', async () => {
  const d = defaultTrainingProfile();
  await call('PUT', '/api/training-profile/home-gear', { casa: ['mancuernas', 'ligas'], casa_detalle: DETAIL });
  const old = { ...d, activities: ['casa'], equipment: { ...d.equipment, casa: ['mancuernas'] } };
  const put = await (await call('PUT', '/api/training-profile', { ...old, keep_home: true })).json<any>();
  expect(put.equipment.casa).toEqual(['mancuernas', 'ligas']);
  expect(put.activities).toEqual(['casa']);
  const edited = await (await call('PUT', '/api/training-profile', old)).json<any>();
  expect(edited.equipment.casa).toEqual(['mancuernas']);
});
