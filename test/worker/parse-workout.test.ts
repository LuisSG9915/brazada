import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { grantConsent, resetDb } from './helpers';
import { parseWorkoutScreenshot } from '../../src/worker/workouts/parse-screenshot';
import type { AiProvider } from '../../src/worker/ai/provider';
import { applyMutations } from '../../src/worker/sync/apply';

const NOW = '2026-12-10T12:00:00Z';
const DATA_URL = 'data:image/webp;base64,AAAA';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
    grantConsent(userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

const fake = (...texts: string[]): AiProvider & { calls: number; lastReq?: any } => {
  const p: AiProvider & { calls: number; lastReq?: any } = {
    name: 'fake',
    model: 'fake',
    calls: 0,
    async complete(req) {
      p.lastReq = req;
      const t = texts[Math.min(p.calls, texts.length - 1)];
      p.calls++;
      return { text: t };
    },
  };
  return p;
};

const EMPTY_OUT = {
  activity: null,
  date: null,
  start_time: null,
  duration_min: null,
  distance_km: null,
  kcal_active: null,
  kcal_total: null,
  avg_hr: null,
  max_hr: null,
  steps: null,
  avg_cadence_spm: null,
  ascent_m: null,
  descent_m: null,
  aerobic_te: null,
  anaerobic_te: null,
  vo2max: null,
  recovery_h: null,
  hr_zones_min: null,
  swolf: null,
  stroke: null,
  note: null,
};
const out = (over: Record<string, unknown> = {}) => JSON.stringify({ ...EMPTY_OUT, ...over });

beforeEach(resetDb);

it('lee una caminata de Huawei Health y normaliza los datos del reloj', async () => {
  await login('u1');
  const p = fake(
    out({
      activity: 'caminata',
      date: '2026-12-10',
      start_time: '7:58',
      duration_min: 50.45,
      distance_km: 3.01,
      kcal_total: 407,
      avg_hr: 151,
      max_hr: 189,
      steps: 3006,
      avg_cadence_spm: 59,
      ascent_m: 81.2,
      descent_m: 45.3,
      aerobic_te: 3.1,
      anaerobic_te: 1.3,
      vo2max: 41,
      recovery_h: 21,
      hr_zones_min: [17, 15, 4, 2, 0.5],
    }),
  );
  const r = await parseWorkoutScreenshot({ env, userId: 'u1', provider: p }, { image: DATA_URL });
  expect(p.lastReq.images).toEqual([DATA_URL]);
  expect(r).toMatchObject({
    activity: 'caminata',
    date: '2026-12-10',
    start_time: '07:58',
    duration_min: 50.45,
    distance_m: 3010,
    kcal_device: 407,
    avg_hr: 151,
    max_hr: 189,
    steps: 3006,
    avg_cadence_spm: 59,
    ascent_m: 81.2,
    descent_m: 45.3,
    aerobic_te: 3.1,
    anaerobic_te: 1.3,
    vo2max: 41,
    recovery_h: 21,
    hr_zones: [17, 15, 4, 2, 0.5],
    ai_run_id: expect.any(String),
  });
  expect((r as any).error).toBeUndefined();
});

it('reconoce un partido de fútbol', async () => {
  await login('u1');
  const p = fake(out({ activity: 'futbol', duration_min: 70, avg_hr: 148 }));
  const r: any = await parseWorkoutScreenshot({ env, userId: 'u1', provider: p }, { image: DATA_URL });
  expect(r).toMatchObject({ activity: 'futbol', duration_min: 70 });
});

it('prefiere calorías activas, descarta valores fuera de rango y zonas incompletas', async () => {
  await login('u1');
  const p = fake(
    out({ duration_min: 30, kcal_active: 250, kcal_total: 400, avg_hr: 999, hr_zones_min: [1, 2], date: '10/12/2026' }),
  );
  const r: any = await parseWorkoutScreenshot({ env, userId: 'u1', provider: p }, { image: DATA_URL });
  expect(r.kcal_device).toBe(250);
  expect(r.avg_hr).toBeNull();
  expect(r.hr_zones).toBeNull();
  expect(r.date).toBeNull();
});

it('devuelve no_entendido si la captura no es un entreno', async () => {
  await login('u1');
  const p = fake(out({ note: 'Es una foto de comida.' }));
  const r: any = await parseWorkoutScreenshot({ env, userId: 'u1', provider: p }, { image: DATA_URL });
  expect(r.error).toBe('no_entendido');
  expect(r.note).toBe('Es una foto de comida.');
});

it('ruta POST /api/workouts/parse-screenshot: 401 sin sesión y 400 imagen inválida', async () => {
  const unauth = await SELF.fetch('https://x/api/workouts/parse-screenshot', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ image: DATA_URL }),
  });
  expect(unauth.status).toBe(401);
  const h = await login('u1');
  const bad = await SELF.fetch('https://x/api/workouts/parse-screenshot', {
    method: 'POST',
    headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ image: 'x' }),
  });
  expect(bad.status).toBe(400);
});

it('sync guarda los datos del reloj y calcula kcal con el MET de caminata', async () => {
  await login('u1');
  await env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,source,updated_at) VALUES ('b1','u1','2026-12-01',80,'manual',?)",
  )
    .bind(NOW)
    .run();
  const r = await applyMutations(env.DB, 'u1', [
    {
      id: 'w1',
      entity: 'workout',
      op: 'upsert',
      updated_at: NOW,
      data: {
        id: 'w1',
        local_date: '2026-12-10',
        kind: 'other',
        activity: 'caminata',
        duration_min: 60,
        distance_m: 3010,
        rpe: 3,
        avg_hr: 151,
        max_hr: 189,
        steps: 3006,
        avg_cadence_spm: 59,
        ascent_m: 81.2,
        descent_m: 45.3,
        aerobic_te: 3.1,
        anaerobic_te: 1.3,
        vo2max: 41,
        recovery_h: 21,
        hr_zones: '[17,15,4,2,0.5]',
        kcal_device: 407,
        source: 'screenshot',
      },
    },
  ]);
  expect(r.rejected).toEqual([]);
  const row = await env.DB.prepare(
    'SELECT activity, max_hr, steps, vo2max, hr_zones, kcal_net FROM workouts WHERE id = ?',
  )
    .bind('w1')
    .first<any>();
  expect(row).toEqual({
    activity: 'caminata',
    max_hr: 189,
    steps: 3006,
    vo2max: 41,
    hr_zones: '[17,15,4,2,0.5]',
    kcal_net: 160,
  });
});
