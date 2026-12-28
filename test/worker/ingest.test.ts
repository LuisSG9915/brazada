import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb, grantConsent } from './helpers';
import { applyMutations } from '../../src/worker/sync/apply';
import { mapWorkoutType } from '../../src/worker/ingest/routes';

const NOW = '2026-12-09T12:00:00Z';
async function user(u: string, tz = 'America/Mexico_City') {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,tz) VALUES (?,?,?,?)').bind(u, `${u}@x.com`, NOW, tz),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    grantConsent(u),
  ]);
}
const session = (u: string) => ({ cookie: `sid=s_${u}`, 'content-type': 'application/json' });
async function token(u: string): Promise<string> {
  const r = await SELF.fetch('https://x/api/integrations/ingest-token', {
    method: 'POST',
    headers: session(u),
    body: '{}',
  });
  return ((await r.json()) as any).token;
}
const ingest = (tok: string | null, body: unknown) =>
  SELF.fetch('https://x/api/ingest/health', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const payload = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-09',
  sleep: { start: '2026-12-08T23:40:00-06:00', end: '2026-12-09T06:55:00-06:00', deep_min: 85 },
  resting_hr: 54,
  hrv_ms: 48,
  workouts: [
    {
      external_id: 'hw-123',
      type: 'swim_pool',
      start: '2026-12-09T07:30:00-06:00',
      duration_s: 3120,
      moving_s: 2580,
      distance_m: 2000,
      avg_hr: 138,
      swolf: 41,
      kcal: 480,
    },
  ],
  ...over,
});
const wellness = (u: string) =>
  env.DB.prepare('SELECT * FROM wellness WHERE user_id = ?')
    .bind(u)
    .all<any>()
    .then((r) => r.results);
const workouts = (u: string) =>
  env.DB.prepare('SELECT * FROM workouts WHERE user_id = ? ORDER BY started_at')
    .bind(u)
    .all<any>()
    .then((r) => r.results);

beforeEach(resetDb);

it('tipos del puente → actividad de Tali Fitness', () => {
  expect(mapWorkoutType('swim_pool')).toEqual({ kind: 'swim', activity: 'natacion' });
  expect(mapWorkoutType('strength')).toEqual({ kind: 'gym', activity: 'fuerza' });
  expect(mapWorkoutType('Run')).toEqual({ kind: 'other', activity: 'carrera' });
  expect(mapWorkoutType('walk')).toEqual({ kind: 'other', activity: 'caminata' });
  expect(mapWorkoutType('cycling')).toEqual({ kind: 'other', activity: 'bici' });
  expect(mapWorkoutType('soccer')).toEqual({ kind: 'other', activity: 'futbol' });
  expect(mapWorkoutType('americanFootball')).toEqual({ kind: 'other', activity: 'otro' });
  expect(mapWorkoutType('yoga')).toEqual({ kind: 'other', activity: 'otro' });
});

it('token: se crea, se muestra una vez, solo se guarda su hash y se puede revocar', async () => {
  await user('u1');
  expect(
    await (await SELF.fetch('https://x/api/integrations/ingest-token', { headers: session('u1') })).json(),
  ).toEqual({ configured: false });
  const tok = await token('u1');
  expect(tok).toMatch(/^bz_[A-Za-z0-9_-]{40,}$/);
  const row = await env.DB.prepare('SELECT ingest_token_hash FROM integrations WHERE user_id = ?')
    .bind('u1')
    .first<any>();
  expect(row.ingest_token_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(row.ingest_token_hash).not.toContain(tok);
  expect(
    await (await SELF.fetch('https://x/api/integrations/ingest-token', { headers: session('u1') })).json(),
  ).toEqual({ configured: true });
  const tok2 = await token('u1'); // rotar invalida el anterior
  expect((await ingest(tok, payload())).status).toBe(401);
  expect((await ingest(tok2, payload())).status).toBe(200);
  await SELF.fetch('https://x/api/integrations/ingest-token', { method: 'DELETE', headers: session('u1') });
  expect((await ingest(tok2, payload())).status).toBe(401);
});

it('exige un token válido y la gestión del token exige sesión', async () => {
  await user('u1');
  expect((await ingest(null, payload())).status).toBe(401);
  expect((await ingest('bz_inventado_inventado_inventado', payload())).status).toBe(401);
  const old = new Date(Date.now() - 20 * 60_000).toISOString();
  await env.DB.prepare(
    "INSERT INTO sessions (id,user_id,expires_at,created_at) VALUES ('s_old','u1','2999-01-01T00:00:00Z',?)",
  )
    .bind(old)
    .run();
  const denied = await SELF.fetch('https://x/api/integrations/ingest-token', {
    method: 'POST',
    headers: { cookie: 'sid=s_old', 'content-type': 'application/json' },
    body: '{}',
  });
  expect(denied.status).toBe(403);
  expect(await denied.json()).toEqual({ error: 'reautenticacion_requerida' });
  expect(
    (
      await SELF.fetch('https://x/api/ingest/health', {
        method: 'POST',
        headers: { authorization: 'Bearer xyz', 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await SELF.fetch('https://x/api/integrations/ingest-token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
  ).toBe(401);
});

it('guarda fases de sueño: minutos, despertares y segmentos', async () => {
  await user('u1');
  const stages = [
    ['light', '2026-12-08T23:40:00-06:00', '2026-12-09T01:00:00-06:00'],
    ['awake', '2026-12-09T01:00:00-06:00', '2026-12-09T01:10:00-06:00'],
    ['deep', '2026-12-09T01:10:00-06:00', '2026-12-09T02:00:00-06:00'],
  ];
  const sleep = {
    start: '2026-12-08T23:40:00-06:00',
    end: '2026-12-09T06:55:00-06:00',
    deep_min: 50,
    rem_min: 90,
    light_min: 80,
    awake_min: 10,
    awakenings: 1,
    stages,
  };
  expect((await ingest(await token('u1'), payload({ sleep, workouts: [] }))).status).toBe(200);
  const [row] = await wellness('u1');
  expect(row).toMatchObject({ deep_min: 50, rem_min: 90, light_min: 80, awake_min: 10, awakenings: 1 });
  expect(JSON.parse(row.sleep_stages)).toEqual(stages);
  expect(
    (
      await ingest(
        await token('u1'),
        payload({ sleep: { ...sleep, stages: [['nap', sleep.start, sleep.end]] }, workouts: [] }),
      )
    ).status,
  ).toBe(400);
});

it('guarda sueño, FC/VFC y el entreno de natación con datos del reloj', async () => {
  await user('u1');
  const r = await ingest(await token('u1'), payload());
  expect(await r.json()).toEqual({ ok: true, wellness: 1, workouts: 1 });
  expect(await wellness('u1')).toEqual([
    expect.objectContaining({
      local_date: '2026-12-09',
      sleep_h: 7.25,
      bed_time: '23:40',
      wake_time: '06:55',
      resting_hr: 54,
      hrv_ms: 48,
      source: 'bridge',
    }),
  ]);
  expect(await workouts('u1')).toEqual([
    expect.objectContaining({
      local_date: '2026-12-09',
      kind: 'swim',
      activity: 'natacion',
      duration_min: 52,
      moving_min: 43,
      distance_m: 2000,
      avg_hr: 138,
      swolf: 41,
      kcal_device: 480,
      source: 'bridge',
      external_id: 'hw-123',
      rpe: null,
      kcal_net: null,
    }),
  ]);
});

it('es idempotente: repetir no duplica y actualiza los datos del reloj', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload());
  await ingest(tok, payload());
  const again = payload({
    workouts: [
      {
        external_id: 'hw-123',
        type: 'swim_pool',
        start: '2026-12-09T07:30:00-06:00',
        duration_s: 3300,
        distance_m: 2100,
      },
    ],
  });
  await ingest(tok, again);
  expect(await workouts('u1')).toHaveLength(1);
  expect((await workouts('u1'))[0]).toMatchObject({ duration_min: 55, distance_m: 2100 });
  expect(await wellness('u1')).toHaveLength(1);
});

it('un entreno borrado por la persona no resucita', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload());
  await env.DB.prepare("UPDATE workouts SET deleted_at = ? WHERE user_id = 'u1'").bind(NOW).run();
  await ingest(tok, payload());
  expect((await workouts('u1'))[0].deleted_at).toBe(NOW);
});

it('un día de bienestar borrado por la persona no resucita con la ingesta', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload());
  await env.DB.prepare("UPDATE wellness SET deleted_at = ?, sleep_h = NULL WHERE user_id = 'u1'").bind(NOW).run();
  await ingest(tok, payload());
  const w = (await wellness('u1'))[0];
  expect(w.deleted_at).toBe(NOW);
  expect(w.sleep_h).toBeNull();
});

it('lo capturado a mano no se pisa; el puente solo llena huecos', async () => {
  await user('u1');
  await env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,fatigue,source,updated_at) VALUES ('u1','2026-12-09',6,3,'manual',?)",
  )
    .bind(NOW)
    .run();
  await ingest(await token('u1'), payload());
  expect((await wellness('u1'))[0]).toMatchObject({
    sleep_h: 6,
    fatigue: 3,
    source: 'manual',
    resting_hr: 54,
    hrv_ms: 48,
  });
});

it('el entreno cae en la fecha local del usuario, no en la UTC', async () => {
  await user('u1', 'America/Mexico_City');
  await ingest(
    await token('u1'),
    payload({
      sleep: undefined,
      workouts: [{ external_id: 'late', type: 'run', start: '2026-12-10T02:30:00Z', duration_s: 1800 }],
    }),
  );
  expect((await workouts('u1'))[0]).toMatchObject({ local_date: '2026-12-09', activity: 'carrera', kind: 'other' });
});

it('rechaza datos inválidos o demasiado grandes', async () => {
  await user('u1');
  const tok = await token('u1');
  expect((await ingest(tok, '{no json')).status).toBe(400);
  expect((await ingest(tok, payload({ date: 'hoy' }))).status).toBe(400);
  expect((await ingest(tok, payload({ resting_hr: 400 }))).status).toBe(400);
  expect(
    (await ingest(tok, payload({ sleep: { start: '2026-12-09T06:55:00-06:00', end: '2026-12-08T23:40:00-06:00' } })))
      .status,
  ).toBe(400);
  expect(
    (
      await ingest(
        tok,
        payload({
          workouts: Array.from({ length: 51 }, (_, i) => ({
            external_id: `w${i}`,
            type: 'run',
            start: NOW,
            duration_s: 60,
          })),
        }),
      )
    ).status,
  ).toBe(400);
  expect((await ingest(tok, JSON.stringify({ ...payload(), pad: 'x'.repeat(210_000) }))).status).toBe(413);
  expect(await workouts('u1')).toEqual([]);
});

it('los datos ingeridos quedan disponibles para sincronizar con el teléfono', async () => {
  await user('u1');
  await ingest(await token('u1'), payload());
  const r = await SELF.fetch('https://x/api/sync', {
    method: 'POST',
    headers: session('u1'),
    body: JSON.stringify({ mutations: [], cursor: null }),
  });
  const body: any = await r.json();
  const entities = (body.changes ?? []).map((c: any) => c.entity);
  expect(entities).toContain('workout');
  expect(entities).toContain('wellness');
});

it('un usuario no puede escribir en la cuenta de otro', async () => {
  await user('u1');
  await user('u2');
  await ingest(await token('u1'), payload());
  expect(await workouts('u2')).toEqual([]);
  expect(await wellness('u2')).toEqual([]);
});

it('POST /api/integrations/health-sync acepta la misma ingesta con sesión (sin token)', async () => {
  await user('u1');
  const res = await SELF.fetch('https://x/api/integrations/health-sync', {
    method: 'POST',
    headers: session('u1'),
    body: JSON.stringify(payload({ source: 'health_connect' })),
  });
  expect(res.status).toBe(200);
  expect((await wellness('u1'))[0].source).toBe('health_connect');
  expect(await workouts('u1')).toHaveLength(1);
  const anon = await SELF.fetch('https://x/api/integrations/health-sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload()),
  });
  expect(anon.status).toBe(401);
});

it('guarda SpO₂ y kcal activas; un envío sin ellas no las borra y lo manual no se pisa', async () => {
  await user('u1');
  const tok = await token('u1');
  const energy = () =>
    env.DB.prepare('SELECT local_date, active_kcal, source FROM daily_energy WHERE user_id = ?')
      .bind('u1')
      .all<any>()
      .then((r) => r.results);
  expect((await ingest(tok, payload({ spo2_pct: 96.4, active_kcal: 420 }))).status).toBe(200);
  expect((await ingest(tok, payload())).status).toBe(200);
  expect((await wellness('u1'))[0]).toMatchObject({ spo2_pct: 96.4 });
  expect(await energy()).toEqual([{ local_date: '2026-12-09', active_kcal: 420, source: 'bridge' }]);
  await env.DB.prepare("UPDATE wellness SET source = 'manual', spo2_pct = 95 WHERE user_id = 'u1'").run();
  await ingest(tok, payload({ spo2_pct: 99, active_kcal: 510 }));
  expect((await wellness('u1'))[0]).toMatchObject({ spo2_pct: 95 });
  expect((await energy())[0].active_kcal).toBe(510);
  expect((await ingest(tok, payload({ spo2_pct: 12 }))).status).toBe(400);
});

it('solo kcal activas no crea un registro de bienestar', async () => {
  await user('u1');
  const tok = await token('u1');
  expect((await ingest(tok, { date: '2026-12-09', active_kcal: 300 })).status).toBe(200);
  expect(await wellness('u1')).toHaveLength(0);
});

it('la reingesta no pisa una nota escrita antes, y si nada cambió no toca la fila', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload());
  await env.DB.prepare(
    "UPDATE workouts SET updated_at = '2026-12-09T14:00:00.000Z', synced_at = 'antes' WHERE user_id = 'u1'",
  ).run();
  await ingest(tok, payload());
  expect((await workouts('u1'))[0]).toMatchObject({ updated_at: '2026-12-09T14:00:00.000Z', synced_at: 'antes' });
  await ingest(
    tok,
    payload({
      workouts: [
        {
          external_id: 'hw-123',
          type: 'swim_pool',
          start: '2026-12-09T07:30:00-06:00',
          duration_s: 3300,
          distance_m: 2100,
        },
      ],
    }),
  );
  const w = (await workouts('u1'))[0];
  expect(w).toMatchObject({ distance_m: 2100, updated_at: '2026-12-09T14:00:00.000Z' });
  expect(w.synced_at).not.toBe('antes');
});

it('reenviar lo mismo no reescribe el bienestar, y nunca adelanta su updated_at', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload());
  await env.DB.prepare("UPDATE wellness SET synced_at = '2026-01-01', updated_at = '2026-01-01T00:00:00Z'").run();
  await ingest(tok, payload());
  expect((await wellness('u1'))[0]).toMatchObject({ synced_at: '2026-01-01', updated_at: '2026-01-01T00:00:00Z' });
  await ingest(tok, payload({ resting_hr: 57 }));
  const [w] = await wellness('u1');
  expect(w).toMatchObject({ resting_hr: 57, updated_at: '2026-01-01T00:00:00Z' });
  expect(w.synced_at).not.toBe('2026-01-01');
});

it('las horas dormidas no incluyen el rato despierto', async () => {
  await user('u1');
  await ingest(
    await token('u1'),
    payload({ sleep: { start: '2026-12-08T23:00:00-06:00', end: '2026-12-09T07:00:00-06:00', awake_min: 45 } }),
  );
  expect((await wellness('u1'))[0].sleep_h).toBe(7.25);
});

it('el mismo entreno escrito por dos apps cuenta una vez, y reenviarlo no lo revive', async () => {
  await user('u1');
  const tok = await token('u1');
  const w = payload().workouts[0];
  const twice = payload({
    workouts: [
      w,
      { ...w, external_id: 'otra-app', start: '2026-12-09T07:32:00-06:00', swolf: undefined, avg_hr: undefined },
    ],
  });
  await ingest(tok, twice);
  await ingest(tok, twice);
  const live = (await workouts('u1')).filter((x: any) => !x.deleted_at);
  expect(live.map((x: any) => x.external_id)).toEqual(['hw-123']);
});

const device = (u: string, data: Record<string, unknown>, manual?: string[]) =>
  applyMutations(env.DB, u, [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: new Date().toISOString(),
      data: { local_date: '2026-12-09', source: 'manual', ...data, ...(manual ? { manual } : {}) },
    },
  ]);

it('tras el check-in, el reloj sigue completando la noche que la persona no tocó', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload({ sleep: { start: '2026-12-08T23:00:00-06:00', end: '2026-12-09T03:00:00-06:00' } }));
  await device('u1', { sleep_quality: 2, fatigue: 2, stress: 2, soreness: 2, sleep_h: 4 }, []);
  await ingest(tok, payload({ sleep: { start: '2026-12-08T23:00:00-06:00', end: '2026-12-09T07:00:00-06:00' } }));
  expect((await wellness('u1'))[0]).toMatchObject({ sleep_h: 8, wake_time: '07:00', sleep_quality: 2 });
});

it('lo que la persona corrige o borra a mano no lo vuelve a poner el reloj', async () => {
  await user('u1');
  const tok = await token('u1');
  await ingest(tok, payload());
  await device('u1', { sleep_h: 6, resting_hr: null }, ['sleep_h', 'resting_hr']);
  await ingest(tok, payload({ hrv_ms: 51 }));
  expect((await wellness('u1'))[0]).toMatchObject({ sleep_h: 6, resting_hr: null, hrv_ms: 51 });
});
