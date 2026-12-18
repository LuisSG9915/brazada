import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetDb } from './helpers';
import { deleteAccountData } from '../../src/worker/account/routes';

const EMAIL = 'borrar@example.com';
let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await resetDb();
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => logSpy.mockRestore());

const post = (path: string, body: unknown, cookie?: string) =>
  SELF.fetch(`https://x${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

async function login(): Promise<{ cookie: string; userId: string }> {
  await post('/api/auth/request', { email: EMAIL });
  const line = logSpy.mock.calls.map((c: any[]) => String(c[0])).reverse().find((l: string) => l.startsWith(`[otp] ${EMAIL}`));
  const code = line!.split(' ').pop()!;
  const res = await post('/api/auth/verify', { email: EMAIL, code });
  const { userId } = await res.json<{ userId: string }>();
  return { cookie: res.headers.get('set-cookie')!.split(';')[0], userId };
}

it('rechaza borrar sin sesión o sin confirmación', async () => {
  expect((await post('/api/account/delete', { confirm: 'ELIMINAR' })).status).toBe(401);
  const { cookie } = await login();
  expect((await post('/api/account/delete', { confirm: 'si' }, cookie)).status).toBe(400);
  expect((await post('/api/account/delete', {}, cookie)).status).toBe(400);
  expect(await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(EMAIL).first()).not.toBeNull();
});

it('borra datos de salud, fotos, alimentos personales y la cuenta; conserva y anonimiza aportes compartidos', async () => {
  const { cookie, userId } = await login();
  const other = 'u_otro';
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES (?, 'otro@example.com', '2026-12-01T00:00:00Z')").bind(other),
    env.DB.prepare(
      "INSERT INTO meals (id, user_id, local_date, eaten_at, slot, input_mode, photo_key, updated_at) VALUES ('m1', ?, '2026-12-10', '2026-12-10T14:00:00Z', 'comida', 'photo', ?, '2026-12-10T14:00:00Z')",
    ).bind(userId, `${userId}/meal.webp`),
    env.DB.prepare(
      "INSERT INTO meal_items (id, meal_id, user_id, grams, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('mi1', 'm1', ?, 100, 200, 10, 20, 5, '2026-12-10T14:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO body_metrics (id, user_id, local_date, weight_kg, updated_at) VALUES ('bm1', ?, '2026-12-10', 75, '2026-12-10T14:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, label_photo_key, updated_at) VALUES ('f_mio', ?, 'user', 'Mi pan', 250, 8, 40, 4, ?, '2026-12-10T14:00:00Z')",
    ).bind(userId, `labels/${userId}/mio.webp`),
    env.DB.prepare(
      "INSERT INTO food_portions (food_id, label, grams, sort) VALUES ('f_mio', '1 rebanada', 30, 1)",
    ),
    env.DB.prepare(
      "INSERT INTO food_embeddings (food_id, embedded_at) VALUES ('f_mio', '2026-12-10T14:00:00Z')",
    ),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, created_by, source, name_es, kcal, protein_g, carbs_g, fat_g, label_photo_key, updated_at) VALUES ('f_comp', NULL, ?, 'user', 'Barrita compartida', 200, 10, 25, 6, ?, '2026-12-10T14:00:00Z')",
    ).bind(userId, `labels/${userId}/comp.webp`),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f_global', NULL, 'usda', 'Manzana', 52, 0.3, 14, 0.2, '2026-12-10T14:00:00Z')",
    ),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f_otro', ?, 'user', 'De otro', 100, 1, 1, 1, '2026-12-10T14:00:00Z')",
    ).bind(other),
    env.DB.prepare("INSERT INTO exercises (id, owner_user_id, name, muscle_groups) VALUES ('ex_mio', ?, 'Mío', '[]')").bind(userId),
    env.DB.prepare("INSERT INTO integrations (user_id, provider, ingest_token_hash) VALUES (?, 'health_ingest', 'h')").bind(userId),
    env.DB.prepare("INSERT INTO passkeys (id, user_id, public_key, name, created_at) VALUES ('pk1', ?, 'k', 'tel', '2026-12-10T00:00:00Z')").bind(userId),
    env.DB.prepare("INSERT INTO plans (id, user_id, name, start_date, weeks, days_per_week, status, updated_at) VALUES ('pl1', ?, 'Plan', '2026-12-07', 4, 3, 'activo', '2026-12-10T00:00:00Z')").bind(userId),
    env.DB.prepare("INSERT INTO cycle_logs (id, user_id, local_date, flow, updated_at) VALUES ('cy1', ?, '2026-12-10', 2, '2026-12-10T00:00:00Z')").bind(userId),
    env.DB.prepare("INSERT INTO practice_logs (id, user_id, local_date, kind, pattern, minutes, logged_at, updated_at) VALUES ('pr1', ?, '2026-12-10', 'respiracion', 'caja', 3, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')").bind(userId),
    env.DB.prepare("INSERT INTO wellness (user_id, local_date, mood, updated_at) VALUES (?, '2026-12-10', 4, '2026-12-10T00:00:00Z')").bind(userId),
  ]);
  await env.PHOTOS.put(`${userId}/meal.webp`, 'foto');
  await env.PHOTOS.put(`labels/${userId}/mio.webp`, 'etiqueta');
  await env.PHOTOS.put(`labels/${userId}/comp.webp`, 'etiqueta compartida');
  await env.PHOTOS.put(`${other}/meal.webp`, 'otro');
  await env.PHOTOS.put(`labels/${other}/x.webp`, 'otro');

  const res = await post('/api/account/delete', { confirm: 'ELIMINAR' }, cookie);
  expect(res.status).toBe(204);
  expect(res.headers.get('set-cookie')).toMatch(/sid=;.*Max-Age=0/i);

  for (const t of ['meals', 'meal_items', 'body_metrics', 'integrations', 'passkeys', 'sessions', 'profiles', 'plans', 'cycle_logs', 'practice_logs', 'wellness']) {
    const row = await env.DB.prepare(`SELECT count(*) n FROM ${t} WHERE user_id = ?`).bind(userId).first<{ n: number }>();
    expect(row!.n, t).toBe(0);
  }
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeNull();
  expect(await env.DB.prepare("SELECT id FROM foods WHERE id = 'f_mio'").first()).toBeNull();
  expect(await env.DB.prepare("SELECT id FROM foods WHERE id = 'f_otro'").first()).not.toBeNull();
  expect(await env.DB.prepare("SELECT id FROM foods WHERE id = 'f_global'").first()).not.toBeNull();
  const shared = await env.DB.prepare("SELECT created_by, label_photo_key FROM foods WHERE id = 'f_comp'").first<{ created_by: string | null; label_photo_key: string | null }>();
  expect(shared).toEqual({ created_by: null, label_photo_key: null });
  expect(await env.DB.prepare("SELECT food_id FROM food_portions WHERE food_id = 'f_mio'").first()).toBeNull();
  expect(await env.DB.prepare("SELECT food_id FROM food_embeddings WHERE food_id = 'f_mio'").first()).toBeNull();
  expect(await env.DB.prepare("SELECT id FROM exercises WHERE id = 'ex_mio'").first()).toBeNull();

  expect(await env.PHOTOS.get(`${userId}/meal.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`labels/${userId}/mio.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`labels/${userId}/comp.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`${other}/meal.webp`)).not.toBeNull();
  expect(await env.PHOTOS.get(`labels/${other}/x.webp`)).not.toBeNull();
  expect((await SELF.fetch('https://x/api/me', { headers: { cookie } })).status).toBe(401);
});

it('deleteAccountData borra los vectores de los alimentos personales si hay índice', async () => {
  const { userId } = await login();
  await env.DB.prepare(
    "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f_vec', ?, 'user', 'Vec', 10, 1, 1, 1, '2026-12-10T00:00:00Z')",
  ).bind(userId).run();
  const deleteByIds = vi.fn(async () => ({ count: 1, ids: [] }));
  const res = await deleteAccountData({ DB: env.DB, PHOTOS: env.PHOTOS, FOODS_INDEX: { deleteByIds } as unknown as VectorizeIndex }, userId);
  expect(res.foods).toBe(1);
  expect(deleteByIds).toHaveBeenCalledWith(['f_vec']);
});

it('sin binding PHOTOS el borrado de cuenta sigue funcionando', async () => {
  const { userId } = await login();
  const res = await deleteAccountData({ DB: env.DB }, userId);
  expect(res.photos).toBe(0);
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeNull();
});
