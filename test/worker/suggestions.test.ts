import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { generateWorkoutSuggestion } from '../../src/worker/suggestions/suggest';
import type { AiProvider } from '../../src/worker/ai/provider';

const NOW = '2026-12-10T12:00:00Z';
const D = '2026-12-10';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${userId}`, userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

const get = (path: string, h?: { cookie: string }) =>
  SELF.fetch(`https://x${path}`, { headers: h });

const post = (path: string, body: unknown, h?: { cookie: string }) =>
  SELF.fetch(`https://x${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...h },
    body: JSON.stringify(body),
  });

const patch = (path: string, body: unknown, h?: { cookie: string }) =>
  SELF.fetch(`https://x${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...h },
    body: JSON.stringify(body),
  });

beforeEach(resetDb);

it('rutas de sugerencia requieren sesión', async () => {
  expect((await get(`/api/suggestions/workout?date=${D}`)).status).toBe(401);
  expect((await post('/api/suggestions/workout', { date: D })).status).toBe(401);
});

it('POST /api/suggestions/workout persiste en suggestions y GET /workout + /api/day lo devuelven', async () => {
  const h = await login('u1');
  await env.DB.prepare(
    "INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,pool_length_m,updated_at) VALUES ('u1','M','1991-03-15',178,'rendimiento',1.8,25,?)",
  ).bind(NOW).run();
  await env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('bm1','u1',?,78,?)",
  ).bind(D, NOW).run();

  const initial = await (await get(`/api/suggestions/workout?date=${D}`, h)).json<any>();
  expect(initial.suggestion).toBeNull();
  expect(initial.has_checkin).toBe(false);

  const createdRes = await post('/api/suggestions/workout', { date: D, mode: 'swim', duration_min: 45 }, h);
  expect(createdRes.status).toBe(201);
  const created = await createdRes.json<any>();
  expect(created.id).toBeTruthy();
  expect(created.workout.kind).toBe('swim');
  expect(created.workout.swim_blocks.length).toBeGreaterThan(0);

  const fetched = await (await get(`/api/suggestions/workout?date=${D}`, h)).json<any>();
  expect(fetched.suggestion.id).toBe(created.id);
  expect(fetched.suggestion.workout.title).toBe(created.workout.title);

  const day = await (await get(`/api/day/${D}`, h)).json<any>();
  expect(day.workout_suggestion).toMatchObject({
    id: created.id,
    kind: 'swim',
    title: created.workout.title,
    accepted: null,
  });
});

it('IA que viola restricciones (paletas con dolor de hombro >= 4) se rechaza y cae a plan determinístico seguro', async () => {
  await login('u1');
  await env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,sleep_quality,fatigue,stress,soreness,hooper,pain_regions,updated_at) VALUES ('u1',?,7.5,2,2,2,3,9,?,?)",
  ).bind(D, JSON.stringify([{ region: 'hombro_der', level: 5 }]), NOW).run();

  const unsafeProvider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'swim_aer_02',
          title: 'Fondo con paletas',
          target_rpe: 6,
          rationale_es: 'Con paletas.',
          blocks: [
            { block: 'principal', reps: 6, distance_m: 200, stroke: 'mariposa', rest_s: 20, send_off_s: null, equipment: ['paletas'], notes: null },
          ],
        }),
        inputTokens: 100,
        outputTokens: 80,
      };
    },
  };

  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: unsafeProvider },
    { date: D, mode: 'swim', duration_min: 45, focus: 'auto', place: 'cualquiera' },
  );

  expect(res.source).toBe('deterministic');
  expect(res.constraints.codes).toEqual(expect.arrayContaining(['sin_paletas', 'sin_mariposa', 'pull_limitado']));
  for (const b of res.workout.swim_blocks ?? []) {
    expect(b.equipment).not.toContain('paletas');
    expect(b.stroke).not.toBe('mariposa');
    expect(b.stroke).not.toBe('pull');
  }
});

it('IA válida para ejercicios en casa devuelve ejercicios reales con nombre e imágenes del catálogo', async () => {
  await login('u1');
  const validGymProvider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      return {
        text: JSON.stringify({
          template_id: 'gym_casa_fuerza_core',
          title: 'Fuerza en casa personalizada',
          target_rpe: 5,
          rationale_es: 'Buen descanso para trabajar fuerza general en casa.',
          exercises: [
            { exercise_id: 'ex_lagartijas', sets: 3, reps: 12, rir: 2, rest_s: 60, notes: null },
            { exercise_id: 'ex_plancha', sets: 3, reps: 40, rir: 2, rest_s: 45, notes: 'Core firme' },
            { exercise_id: 'fx_Dead_Bug', sets: 3, reps: 12, rir: 3, rest_s: 45, notes: null },
          ],
        }),
        inputTokens: 120,
        outputTokens: 90,
      };
    },
  };

  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: validGymProvider },
    { date: D, mode: 'gym', duration_min: 30, focus: 'auto', place: 'casa' },
  );

  expect(res.source).toBe('ai');
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.gym_exercises![0]).toMatchObject({
    exercise_id: 'ex_lagartijas',
    name: 'Lagartijas',
  });
  expect(res.workout.gym_exercises![0].images.length).toBeGreaterThan(0);
});

it('si falla la IA o hay error de proveedor hace fallback determinístico sin error HTTP', async () => {
  await login('u1');
  const failingProvider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete() {
      throw new Error('upstream_down');
    },
  };
  const res = await generateWorkoutSuggestion(
    { env, userId: 'u1', provider: failingProvider },
    { date: D, mode: 'gym', duration_min: 45, focus: 'auto', place: 'ligas' },
  );
  expect(res.source).toBe('deterministic');
  expect(res.workout.kind).toBe('gym');
  expect(res.workout.gym_exercises!.length).toBeGreaterThanOrEqual(3);
});

it('PATCH /api/suggestions/:id actualiza accepted y aísla por usuario', async () => {
  const h1 = await login('u1');
  const h2 = await login('u2');
  const created = await (await post('/api/suggestions/workout', { date: D, mode: 'swim', duration_min: 30 }, h1)).json<any>();

  const p1 = await patch(`/api/suggestions/${created.id}`, { accepted: 1 }, h1);
  expect(p1.status).toBe(200);
  expect(await p1.json()).toEqual({ ok: true, accepted: 1 });

  const p2 = await patch(`/api/suggestions/${created.id}`, { accepted: 0 }, h2);
  expect(p2.status).toBe(404);
});

it('la prueba CSS entra al prompt de natación como ritmos por 100 m; sin prueba va null', async () => {
  await login('u1');
  const prompts: any[] = [];
  const spy: AiProvider = { name: 'fake', model: 'm', async complete(req) { prompts.push(JSON.parse(req.user)); return { text: '{}' }; } };
  const run = () => generateWorkoutSuggestion({ env, userId: 'u1', provider: spy }, { date: D, mode: 'swim', duration_min: 45, focus: 'auto', place: 'cualquiera' });
  await run();
  expect(prompts.at(-1).ritmos_100m_s).toBeNull();
  await env.DB.prepare("INSERT INTO benchmarks (id,user_id,protocol,result,local_date) VALUES ('b1','u1','css_400_200',?,?)")
    .bind(JSON.stringify({ t400_s: 400, t200_s: 190, css_pace_100_s: 105 }), '2026-12-01').run();
  await run();
  expect(prompts.at(-1).ritmos_100m_s).toEqual({ rapido: 100, umbral: 105, aerobico: 113, tecnica: 117 });
});
