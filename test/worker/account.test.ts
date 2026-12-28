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
  const line = logSpy.mock.calls
    .map((c: any[]) => String(c[0]))
    .reverse()
    .find((l: string) => l.startsWith(`[otp] ${EMAIL}`));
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
    env.DB.prepare(
      "INSERT INTO users (id, email, created_at) VALUES (?, 'otro@example.com', '2026-12-01T00:00:00Z')",
    ).bind(other),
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
    env.DB.prepare("INSERT INTO food_portions (food_id, label, grams, sort) VALUES ('f_mio', '1 rebanada', 30, 1)"),
    env.DB.prepare("INSERT INTO food_embeddings (food_id, embedded_at) VALUES ('f_mio', '2026-12-10T14:00:00Z')"),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, created_by, source, name_es, kcal, protein_g, carbs_g, fat_g, label_photo_key, updated_at) VALUES ('f_comp', NULL, ?, 'user', 'Barrita compartida', 200, 10, 25, 6, ?, '2026-12-10T14:00:00Z')",
    ).bind(userId, `labels/${userId}/comp.webp`),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f_global', NULL, 'usda', 'Manzana', 52, 0.3, 14, 0.2, '2026-12-10T14:00:00Z')",
    ),
    env.DB.prepare(
      "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f_otro', ?, 'user', 'De otro', 100, 1, 1, 1, '2026-12-10T14:00:00Z')",
    ).bind(other),
    env.DB.prepare(
      "INSERT INTO exercises (id, owner_user_id, name, muscle_groups) VALUES ('ex_mio', ?, 'Mío', '[]')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO integrations (user_id, provider, ingest_token_hash) VALUES (?, 'health_ingest', 'h')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO passkeys (id, user_id, public_key, name, created_at) VALUES ('pk1', ?, 'k', 'tel', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO plans (id, user_id, name, start_date, weeks, days_per_week, status, updated_at) VALUES ('pl1', ?, 'Plan', '2026-12-07', 4, 3, 'activo', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO goals (id, user_id, kind, target_value, target_weeks, start_value, start_date, updated_at) VALUES ('go1', ?, 'weekly', 3, 4, 0, '2026-12-10', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO routines (id, user_id, name, exercises, updated_at) VALUES ('rt1', ?, 'Mi pecho', '[]', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO habits (id, user_id, name, kind, updated_at) VALUES ('hb1', ?, 'Leer', 'check', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO habit_logs (id, user_id, habit_id, local_date, value, updated_at) VALUES ('hb1_2026-12-10', ?, 'hb1', '2026-12-10', 1, '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO week_goals (id, user_id, week_start, kind, target, updated_at) VALUES ('wg1', ?, '2026-12-07', 'workouts', 3, '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO cycle_logs (id, user_id, local_date, flow, updated_at) VALUES ('cy1', ?, '2026-12-10', 2, '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO medications (id, user_id, name, kind, updated_at) VALUES ('md1', ?, 'Vitamina D', 'suplemento', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO medication_logs (id, user_id, medication_id, local_date, taken_at, updated_at) VALUES ('md1_2026-12-10', ?, 'md1', '2026-12-10', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO practice_logs (id, user_id, local_date, kind, pattern, minutes, logged_at, updated_at) VALUES ('pr1', ?, '2026-12-10', 'respiracion', 'caja', 3, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')",
    ).bind(userId),
    env.DB.prepare(
      "INSERT INTO wellness (user_id, local_date, mood, updated_at) VALUES (?, '2026-12-10', 4, '2026-12-10T00:00:00Z')",
    ).bind(userId),
  ]);
  await env.PHOTOS.put(`${userId}/meal.webp`, 'foto');
  await env.PHOTOS.put(`labels/${userId}/mio.webp`, 'etiqueta');
  await env.PHOTOS.put(`labels/${userId}/comp.webp`, 'etiqueta compartida');
  await env.PHOTOS.put(`${other}/meal.webp`, 'otro');
  await env.PHOTOS.put(`${userId}/progress/p1.webp`, 'cuerpo');
  await env.DB.prepare("INSERT INTO progress_photos VALUES ('p1', ?, '2026-12-10', 'frente', ?, 'x')")
    .bind(userId, `${userId}/progress/p1.webp`)
    .run();
  // Una clave ajena escrita en una comida propia no puede borrar la foto de otra persona.
  await env.DB.prepare('UPDATE meals SET photo_key = ? WHERE user_id = ?').bind(`${other}/meal.webp`, userId).run();
  await env.PHOTOS.put(`labels/${other}/x.webp`, 'otro');

  const res = await post('/api/account/delete', { confirm: 'ELIMINAR' }, cookie);
  expect(res.status).toBe(204);
  expect(res.headers.get('set-cookie')).toMatch(/sid=;.*Max-Age=0/i);

  for (const t of [
    'meals',
    'meal_items',
    'body_metrics',
    'integrations',
    'passkeys',
    'sessions',
    'profiles',
    'plans',
    'cycle_logs',
    'practice_logs',
    'medications',
    'medication_logs',
    'wellness',
    'habits',
    'habit_logs',
    'routines',
    'goals',
    'week_goals',
    'progress_photos',
  ]) {
    const row = await env.DB.prepare(`SELECT count(*) n FROM ${t} WHERE user_id = ?`)
      .bind(userId)
      .first<{ n: number }>();
    expect(row!.n, t).toBe(0);
  }
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeNull();
  expect(await env.DB.prepare("SELECT id FROM foods WHERE id = 'f_mio'").first()).toBeNull();
  expect(await env.DB.prepare("SELECT id FROM foods WHERE id = 'f_otro'").first()).not.toBeNull();
  expect(await env.DB.prepare("SELECT id FROM foods WHERE id = 'f_global'").first()).not.toBeNull();
  const shared = await env.DB.prepare("SELECT created_by, label_photo_key FROM foods WHERE id = 'f_comp'").first<{
    created_by: string | null;
    label_photo_key: string | null;
  }>();
  expect(shared).toEqual({ created_by: null, label_photo_key: null });
  expect(await env.DB.prepare("SELECT food_id FROM food_portions WHERE food_id = 'f_mio'").first()).toBeNull();
  expect(await env.DB.prepare("SELECT food_id FROM food_embeddings WHERE food_id = 'f_mio'").first()).toBeNull();
  expect(await env.DB.prepare("SELECT id FROM exercises WHERE id = 'ex_mio'").first()).toBeNull();

  expect(await env.PHOTOS.get(`${userId}/meal.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`labels/${userId}/mio.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`labels/${userId}/comp.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`${userId}/progress/p1.webp`)).toBeNull();
  expect(await env.PHOTOS.get(`${other}/meal.webp`)).not.toBeNull();
  expect(await env.PHOTOS.get(`labels/${other}/x.webp`)).not.toBeNull();
  expect((await SELF.fetch('https://x/api/me', { headers: { cookie } })).status).toBe(401);
});

it('deleteAccountData borra los vectores de los alimentos personales si hay índice', async () => {
  const { userId } = await login();
  await env.DB.prepare(
    "INSERT INTO foods (id, owner_user_id, source, name_es, kcal, protein_g, carbs_g, fat_g, updated_at) VALUES ('f_vec', ?, 'user', 'Vec', 10, 1, 1, 1, '2026-12-10T00:00:00Z')",
  )
    .bind(userId)
    .run();
  const deleteByIds = vi.fn(async () => ({ count: 1, ids: [] }));
  const res = await deleteAccountData(
    { DB: env.DB, PHOTOS: env.PHOTOS, FOODS_INDEX: { deleteByIds } as unknown as VectorizeIndex },
    userId,
  );
  expect(res.foods).toBe(1);
  expect(deleteByIds).toHaveBeenCalledWith(['f_vec']);
});

it('sin binding PHOTOS el borrado de cuenta sigue funcionando', async () => {
  const { userId } = await login();
  const res = await deleteAccountData({ DB: env.DB }, userId);
  expect(res.photos).toBe(0);
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeNull();
});

const getJson = (path: string, cookie: string) => SELF.fetch(`https://x${path}`, { headers: { cookie } });
const sidOf = (cookie: string) => cookie.split('=')[1];
async function hashOf(sid: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sid));
  return 'h:' + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

it('borrar cuenta con sesión vieja (>15 min) pide reautenticación y no borra nada', async () => {
  const { cookie, userId } = await login();
  const old = new Date(Date.now() - 20 * 60_000).toISOString();
  await env.DB.prepare('UPDATE sessions SET created_at = ? WHERE user_id = ?').bind(old, userId).run();
  const r = await post('/api/account/delete', { confirm: 'ELIMINAR' }, cookie);
  expect(r.status).toBe(403);
  expect(((await r.json()) as { error: string }).error).toBe('reautenticacion_requerida');
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeTruthy();
});

it('la sesión se guarda con hash, no con el id de la cookie', async () => {
  const { cookie, userId } = await login();
  const rows = await env.DB.prepare('SELECT id FROM sessions WHERE user_id = ?').bind(userId).all<{ id: string }>();
  expect(rows.results).toHaveLength(1);
  expect(rows.results[0]!.id).toBe(await hashOf(sidOf(cookie)));
  expect(rows.results[0]!.id).not.toContain(sidOf(cookie));
});

it('mandar el hash guardado como cookie no autentica', async () => {
  const { cookie, userId } = await login();
  const row = await env.DB.prepare('SELECT id FROM sessions WHERE user_id = ?').bind(userId).first<{ id: string }>();
  expect((await getJson('/api/sessions', `sid=${row!.id}`)).status).toBe(401);
  expect((await getJson('/api/sessions', cookie)).status).toBe(200);
});

it('sesión vieja con id en claro sigue valiendo y se pasa a hash al primer uso', async () => {
  const { userId } = await login();
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, expires_at) VALUES ('raw-old-sid', ?, '2999-01-01T00:00:00.000Z')",
  )
    .bind(userId)
    .run();
  expect((await getJson('/api/sessions', 'sid=raw-old-sid')).status).toBe(200);
  const gone = await env.DB.prepare("SELECT id FROM sessions WHERE id = 'raw-old-sid'").first();
  expect(gone).toBeNull();
  expect(
    await env.DB.prepare('SELECT id FROM sessions WHERE id = ?')
      .bind(await hashOf('raw-old-sid'))
      .first(),
  ).toBeTruthy();
});

it('lista sesiones, cierra otra, no la actual, y revoke-others conserva la actual', async () => {
  const a = await login();
  const b = await login();
  const list = (await (await getJson('/api/sessions', a.cookie)).json()) as {
    sessions: { id: string; current: boolean }[];
  };
  expect(list.sessions).toHaveLength(2);
  const mine = list.sessions.find((s) => s.current)!;
  const other = list.sessions.find((s) => !s.current)!;
  const del = (id: string, cookie: string) =>
    SELF.fetch(`https://x/api/sessions/${id}`, { method: 'DELETE', headers: { cookie } });
  expect((await del(mine.id, a.cookie)).status).toBe(400);
  expect((await del(other.id, a.cookie)).status).toBe(204);
  expect((await getJson('/api/sessions', b.cookie)).status).toBe(401);
  const c3 = await login();
  expect((await post('/api/sessions/revoke-others', {}, c3.cookie)).status).toBe(204);
  expect((await getJson('/api/sessions', c3.cookie)).status).toBe(200);
  expect((await getJson('/api/sessions', a.cookie)).status).toBe(401);
});

it('si R2 falla, la cuenta igual se borra, queda lo pendiente y el cron lo termina', async () => {
  const { userId } = await login();
  await env.PHOTOS.put(`${userId}/meal.webp`, 'foto');
  const flaky: R2Bucket = new Proxy(env.PHOTOS, {
    get: (t, p) =>
      p === 'delete'
        ? async () => {
            throw new Error('r2 caído');
          }
        : (t as any)[p].bind(t),
  });
  const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  await deleteAccountData({ DB: env.DB, PHOTOS: flaky }, userId);
  errSpy.mockRestore();
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeNull();
  const pend = await env.DB.prepare('SELECT kind, attempts FROM pending_deletions WHERE user_id = ?')
    .bind(userId)
    .all<{ kind: string; attempts: number }>();
  expect(pend.results.length).toBeGreaterThan(0);
  expect(pend.results.every((r) => r.attempts === 1)).toBe(true);
  expect(await env.PHOTOS.get(`${userId}/meal.webp`)).not.toBeNull();
  // Más tarde R2 vuelve: el cron termina el trabajo.
  const { processPendingDeletions } = await import('../../src/worker/account/pending');
  await processPendingDeletions({ DB: env.DB, PHOTOS: env.PHOTOS }, new Date(Date.now() + 25 * 3_600_000));
  expect(await env.PHOTOS.get(`${userId}/meal.webp`)).toBeNull();
  expect(
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM pending_deletions WHERE user_id = ?')
      .bind(userId)
      .first<{ n: number }>())!.n,
  ).toBe(0);
});

it('borrar cuenta deja un marcador en R2; si un restore de D1 la revive, se vuelve a borrar y el GC no toca el marcador', async () => {
  const { userId } = await login();
  await deleteAccountData({ DB: env.DB, PHOTOS: env.PHOTOS }, userId);
  expect(await env.PHOTOS.get(`deletions/${userId}`)).not.toBeNull();

  // «Restore»: la cuenta reaparece en D1.
  await env.DB.prepare(
    "INSERT INTO users (id, email, created_at, tz) VALUES (?, 'revivida@example.com', '2026-12-01T00:00:00Z', 'America/Mexico_City')",
  )
    .bind(userId)
    .run();
  const { reapplyDeletions } = await import('../../src/worker/account/restore-guard');
  const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  const r = await reapplyDeletions({ DB: env.DB, PHOTOS: env.PHOTOS });
  errSpy.mockRestore();
  expect(r.reapplied).toBe(1);
  expect(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first()).toBeNull();

  // El GC de fotos huérfanas (que borra lo no referenciado en D1) deja el marcador.
  const { runR2OrphanGc } = await import('../../src/worker/meals/r2-gc');
  const gc = () => runR2OrphanGc({ DB: env.DB, PHOTOS: env.PHOTOS }, { now: new Date(Date.now() + 31 * 86_400_000) });
  // Era la única cuenta: con la base vacía el freno no deja borrar fotos sin registro.
  await env.PHOTOS.put('otra/huerfana.webp', 'x');
  await expect(gc()).rejects.toThrow(/no hay cuentas en la base/);
  expect(await env.PHOTOS.head('otra/huerfana.webp')).not.toBeNull();
  // Con otra cuenta en la base, la limpieza corre normal.
  await env.DB.prepare(
    "INSERT INTO users (id, email, created_at) VALUES ('otra', 'otra@example.com', '2026-12-01T00:00:00Z')",
  ).run();
  await gc();
  expect(await env.PHOTOS.head('otra/huerfana.webp')).toBeNull();
  expect(await env.PHOTOS.get(`deletions/${userId}`)).not.toBeNull();

  // Sin cuenta que revivir no hace nada; pasados 60 días el marcador se retira.
  expect((await reapplyDeletions({ DB: env.DB, PHOTOS: env.PHOTOS })).reapplied).toBe(0);
  const late = await reapplyDeletions({ DB: env.DB, PHOTOS: env.PHOTOS }, new Date(Date.now() + 61 * 86_400_000));
  expect(late.expired).toBeGreaterThanOrEqual(1);
  expect(await env.PHOTOS.get(`deletions/${userId}`)).toBeNull();
});

const askCode = async (email: string) => {
  await post('/api/auth/request', { email });
  const line = logSpy.mock.calls
    .map((c: any[]) => String(c[0]))
    .reverse()
    .find((l: string) => l.startsWith(`[otp] ${email}`));
  return line!.split(' ').pop()!;
};
const del = (body: object, cookie?: string) => post('/api/auth/delete-account', body, cookie);
const userRow = (email: string) => env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();

it('sin sesión: el código del correo y ELIMINAR borran la cuenta, y el código no sirve otra vez', async () => {
  const { cookie } = await login();
  const code = await askCode(EMAIL);
  expect((await del({ email: EMAIL, code })).status).toBe(400);
  const wrong = code === '000000' ? '111111' : '000000';
  expect((await del({ email: EMAIL, code: wrong, confirm: 'ELIMINAR' })).status).toBe(401);
  expect(await userRow(EMAIL)).not.toBeNull();
  const res = await del({ email: ' Borrar@Example.com ', code, confirm: 'ELIMINAR' });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ deleted: true, current: false });
  expect(res.headers.get('set-cookie')).toBeNull();
  expect(await userRow(EMAIL)).toBeNull();
  expect((await SELF.fetch('https://x/api/me', { headers: { cookie } })).status).toBe(401);
  expect((await del({ email: EMAIL, code, confirm: 'ELIMINAR' })).status).toBe(401);
});

it('dice si la cuenta borrada era la de este navegador, y no toca la sesión de otra', async () => {
  const { cookie } = await login();
  const otro = 'otro@example.com';
  await post('/api/auth/verify', { email: otro, code: await askCode(otro) });
  const a = await del({ email: otro, code: await askCode(otro), confirm: 'ELIMINAR' }, cookie);
  expect(await a.json()).toEqual({ deleted: true, current: false });
  expect((await SELF.fetch('https://x/api/me', { headers: { cookie } })).status).toBe(200);
  const b = await del({ email: EMAIL, code: await askCode(EMAIL), confirm: 'ELIMINAR' }, cookie);
  expect(await b.json()).toEqual({ deleted: true, current: true });
  expect(b.headers.get('set-cookie')).toMatch(/sid=;.*Max-Age=0/i);
});

it('un correo sin cuenta no crea una para borrarla', async () => {
  const code = await askCode('nadie@example.com');
  const res = await del({ email: 'nadie@example.com', code, confirm: 'ELIMINAR' });
  expect(await res.json()).toEqual({ deleted: false, current: false });
  expect(await userRow('nadie@example.com')).toBeNull();
});
