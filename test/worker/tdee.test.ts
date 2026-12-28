import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { markComplete, resetDb } from './helpers';
import { estimateTdeeWeek, runWeeklyTdee } from '../../src/worker/tdee/estimate';
import { bmr } from '../../src/shared/targets';

const NOW = '2026-12-09T12:00:00Z';
const W1 = '2026-12-07'; // lunes
const W2 = '2026-12-14';
let n = 0;

async function user(u: string, profile = true) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,tz) VALUES (?,?,?,?)').bind(
      u,
      `${u}@x.com`,
      NOW,
      'America/Mexico_City',
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    ...(profile
      ? [
          env.DB.prepare(
            "INSERT INTO profiles (user_id,sex,birth_date,height_cm,goal,protein_g_per_kg,updated_at) VALUES (?,'M','1991-03-15',178,'mantener',1.8,?)",
          ).bind(u, NOW),
        ]
      : []),
  ]);
}
const weigh = (u: string, date: string, kg: number) =>
  env.DB.prepare('INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES (?,?,?,?,?)')
    .bind(`b${++n}`, u, date, kg, NOW)
    .run();
async function eat(u: string, date: string, kcal: number, complete = true) {
  if (complete) await markComplete(u, date);
  const id = `m${++n}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES (?,?,?,?,'comida','manual',?)",
    ).bind(id, u, date, NOW, NOW),
    env.DB.prepare(
      'INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES (?,?,?,100,?,5,10,5,?)',
    ).bind(`i${n}`, id, u, kcal, NOW),
  ]);
}
const days = (start: string, count: number) =>
  Array.from({ length: count }, (_, i) => new Date(Date.parse(start) + i * 86_400_000).toISOString().slice(0, 10));
const rows = (u: string) =>
  env.DB.prepare('SELECT * FROM tdee_estimates WHERE user_id = ? ORDER BY week_start')
    .bind(u)
    .all<any>()
    .then((r) => r.results);
const priorFormula = () => bmr({ sex: 'M', weightKg: 80, heightCm: 178, age: 35 }) * 1.2;

/** Semana válida con peso estable en 80 kg y 2500 kcal por día en 6 días. */
async function goodWeek(u: string, start: string, kcal = 2500) {
  for (const d of days(start, 6)) await eat(u, d, kcal);
  await weigh(u, days(start, 3)[2], 80);
  await weigh(u, days(start, 6)[5], 80);
}

beforeEach(resetDb);

it('primera semana: parte de BMR×1.2 y mezcla 70/30 con lo medido', async () => {
  await user('u1');
  await weigh('u1', '2026-12-06', 80);
  await goodWeek('u1', W1);
  const r = await estimateTdeeWeek(env.DB, 'u1', W1);
  expect(r).toMatchObject({ status: 'ok', measured: 2500, loggedDays: 6, intakeAvg: 2500 });
  const expected = Math.round(Math.min(priorFormula() + 150, 0.7 * priorFormula() + 0.3 * 2500));
  expect(await rows('u1')).toEqual([
    expect.objectContaining({
      week_start: W1,
      tdee_kcal: expected,
      method: 'adaptive',
      days_logged: 6,
      intake_avg_kcal: 2500,
      exercise_avg_kcal: 0,
    }),
  ]);
});

it('segunda semana parte de la estimación anterior y es idempotente', async () => {
  await user('u1');
  await weigh('u1', '2026-12-06', 80);
  await goodWeek('u1', W1);
  await goodWeek('u1', W2);
  await estimateTdeeWeek(env.DB, 'u1', W1);
  const first = (await rows('u1'))[0].tdee_kcal;
  await estimateTdeeWeek(env.DB, 'u1', W2);
  const second = (await rows('u1'))[1].tdee_kcal;
  expect(second).toBe(Math.round(Math.min(first + 150, 0.7 * first + 0.3 * 2500)));
  await estimateTdeeWeek(env.DB, 'u1', W2);
  expect(await rows('u1')).toHaveLength(2);
  expect((await rows('u1'))[1].tdee_kcal).toBe(second);
});

it('si baja la tendencia de peso, el TDEE medido sube', async () => {
  await user('u1');
  await weigh('u1', '2026-12-06', 82);
  for (const d of days(W1, 6)) await eat('u1', d, 2500);
  await weigh('u1', '2026-12-08', 80);
  await weigh('u1', '2026-12-12', 78);
  const r = await estimateTdeeWeek(env.DB, 'u1', W1);
  expect(r.status === 'ok' && r.measured).toBeGreaterThan(2500);
});

it('semana inválida: pocos días, pocos pesajes, sin tendencia previa o perfil incompleto; no guarda nada', async () => {
  await user('u1');
  await user('u2', false);
  await weigh('u1', '2026-12-06', 80);
  for (const d of days(W1, 4)) await eat('u1', d, 2500);
  await weigh('u1', '2026-12-08', 80);
  await weigh('u1', '2026-12-09', 80);
  expect(await estimateTdeeWeek(env.DB, 'u1', W1)).toEqual({ status: 'invalid', reason: 'pocos_registros' });
  await eat('u1', days(W1, 5)[4], 2500);
  await env.DB.prepare('DELETE FROM body_metrics WHERE user_id = ? AND local_date = ?').bind('u1', '2026-12-09').run();
  expect(await estimateTdeeWeek(env.DB, 'u1', W1)).toEqual({ status: 'invalid', reason: 'pocos_pesajes' });
  expect(await estimateTdeeWeek(env.DB, 'u2', W1)).toEqual({ status: 'invalid', reason: 'perfil_incompleto' });
  await user('u3');
  await goodWeek('u3', W1);
  expect(await estimateTdeeWeek(env.DB, 'u3', W1)).toEqual({ status: 'invalid', reason: 'sin_tendencia_previa' });
  expect(await rows('u1')).toEqual([]);
});

it('el cron estima la última semana completa de cada persona sin mezclar usuarios', async () => {
  await user('u1');
  await user('u2');
  await weigh('u1', '2026-12-06', 80);
  await goodWeek('u1', W1);
  expect(await runWeeklyTdee(env, new Date('2026-12-14T10:00:00Z'))).toBe(1);
  expect((await rows('u1')).map((r) => r.week_start)).toEqual([W1]);
  expect(await rows('u2')).toEqual([]);
});

it('las metas del día usan el TDEE adaptativo cuando existe', async () => {
  await user('u1');
  await weigh('u1', '2026-12-06', 80);
  await goodWeek('u1', W1);
  const before: any = await (
    await SELF.fetch('https://x/api/day/2026-12-14', { headers: { cookie: 'sid=s_u1' } })
  ).json();
  expect(before.targets.kcal).toBe(Math.round(priorFormula()));
  await estimateTdeeWeek(env.DB, 'u1', W1);
  const tdee = (await rows('u1'))[0].tdee_kcal;
  const after: any = await (
    await SELF.fetch('https://x/api/day/2026-12-14', { headers: { cookie: 'sid=s_u1' } })
  ).json();
  expect(after.targets.kcal).toBe(tdee);
  const basis = await env.DB.prepare(
    "SELECT basis FROM daily_targets WHERE user_id='u1' AND local_date='2026-12-14'",
  ).first<any>();
  expect(JSON.parse(basis.basis).tdee_source).toBe('adaptive');
});

it('los días sin marcar como completos no cuentan ni bajan el promedio', async () => {
  await user('u1');
  await weigh('u1', '2026-12-06', 80);
  for (const d of days(W1, 4)) await eat('u1', d, 2500);
  for (const d of days(W1, 7).slice(4)) await eat('u1', d, 300, false);
  await weigh('u1', '2026-12-09', 80);
  await weigh('u1', '2026-12-12', 80);
  expect(await estimateTdeeWeek(env.DB, 'u1', W1)).toEqual({ status: 'invalid', reason: 'pocos_registros' });
  await eat('u1', '2026-12-11', 2200);
  expect(await estimateTdeeWeek(env.DB, 'u1', W1)).toMatchObject({ status: 'ok', loggedDays: 5, intakeAvg: 2500 });
});

it('en embarazo no se estima el gasto ni se usa una estimación guardada', async () => {
  await user('u1');
  await env.DB.prepare("UPDATE profiles SET conditions = '[\"embarazo\"]' WHERE user_id = 'u1'").run();
  expect(await estimateTdeeWeek(env.DB, 'u1', W1)).toEqual({ status: 'invalid', reason: 'embarazo' });
});
