import { env as baseEnv, SELF } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { grantConsent, resetDb } from './helpers';
import { runAi } from '../../src/worker/ai/run';
import { aiBudgetUsd, DEFAULT_AI_BUDGET_USD } from '../../src/worker/ai/budget';
import { transcribeMeal } from '../../src/worker/meals/transcribe';
import { deleteAccountData } from '../../src/worker/account/routes';

const env = { ...baseEnv, AI_DAILY_BUDGET_USD: '0.01' };
const HEADERS = { cookie: 'sid=s_u1', 'content-type': 'application/json' };
const day = () => new Date().toISOString().slice(0, 10);

async function mk(u: string) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES (?,?,'2026-12-09T12:00:00Z')").bind(u, `${u}@x.com`),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    grantConsent(u),
  ]);
}
const spend = (usd: number, d = day()) =>
  env.DB.prepare('INSERT INTO ai_spend_daily (day, cost_usd, runs) VALUES (?, ?, 1)').bind(d, usd).run();
const spent = async () =>
  (await env.DB.prepare('SELECT cost_usd, runs FROM ai_spend_daily WHERE day = ?')
    .bind(day())
    .first<{ cost_usd: number; runs: number }>()) ?? null;

/** Cada llamada cuesta 0.006 USD con las tarifas de la app (5,000 tokens de salida). */
const paid = () => vi.fn(async () => ({ text: '{"a":1}', inputTokens: 0, outputTokens: 5000 }));
const run = (userId: string, complete: () => Promise<any>, kind = 'parse_meal') =>
  runAi(
    { env, userId, kind, provider: { name: 'fake', model: 'm', complete } },
    { system: 's', user: 'u' },
    z.object({ a: z.number() }),
  );

beforeEach(async () => {
  await resetDb();
  await mk('u1');
  await mk('u2');
});

it('suma el gasto de todas las cuentas y al llegar al tope deja de llamar a la IA', async () => {
  const complete = paid();
  expect((await run('u1', complete)).ok).toBe(true);
  expect((await run('u2', complete)).ok).toBe(true);
  expect((await spent())!.cost_usd).toBeCloseTo(0.012);
  expect(await run('u1', complete)).toEqual({ ok: false, error: 'ia_pausada' });
  expect(complete).toHaveBeenCalledTimes(2);
});

it('el tope también cubre etiquetas y porciones', async () => {
  await spend(0.01);
  expect(await run('u1', paid(), 'food_label')).toEqual({ ok: false, error: 'ia_pausada' });
});

it('un intento con error también suma: si no, fallar en bucle no tendría límite', async () => {
  const fails = vi.fn(async () => {
    throw new Error('timeout');
  });
  await run('u1', fails);
  await run('u1', fails);
  await run('u1', fails);
  expect(fails).toHaveBeenCalledTimes(2);
});

it('borrar la cuenta no descuenta lo que ya se gastó', async () => {
  await run('u1', paid());
  await deleteAccountData({ DB: env.DB }, 'u1');
  expect((await spent())!.cost_usd).toBeCloseTo(0.006);
});

it('el gasto de otro día no cuenta', async () => {
  await spend(5, '2026-01-01');
  expect((await run('u1', paid())).ok).toBe(true);
});

it('la voz suma y se detiene con el mismo tope', async () => {
  const transcriber = vi.fn(async () => 'dos huevos');
  const input = { audio: 'data:audio/webm;base64,AAAA' };
  await transcribeMeal({ env, userId: 'u1', transcriber }, input);
  expect((await spent())!.cost_usd).toBeGreaterThan(0);
  await env.DB.prepare('UPDATE ai_spend_daily SET cost_usd = 1').run();
  expect(await transcribeMeal({ env, userId: 'u1', transcriber }, input)).toEqual({ error: 'ia_pausada' });
  expect(transcriber).toHaveBeenCalledTimes(1);
});

it('con 0 la IA queda apagada; sin valor o con uno inválido se usa el tope por defecto', () => {
  expect(aiBudgetUsd({ AI_DAILY_BUDGET_USD: '0' })).toBe(0);
  expect(aiBudgetUsd({ AI_DAILY_BUDGET_USD: '2.5' })).toBe(2.5);
  for (const v of [undefined, '', 'x', '-1'])
    expect(aiBudgetUsd({ AI_DAILY_BUDGET_USD: v })).toBe(DEFAULT_AI_BUDGET_USD);
});

it.each([
  ['meals/parse', { text: 'dos huevos', slot: 'desayuno' }],
  ['foods/portion-estimate', { name_es: 'pan', portion_label: '1 pieza' }],
])('POST /api/%s con el tope alcanzado → 503', async (path, body) => {
  await spend(1000);
  const r = await SELF.fetch(`https://x/api/${path}`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
  expect(r.status).toBe(503);
  expect(await r.json()).toEqual({ error: 'ia_pausada' });
});

it('con el tope alcanzado la sugerencia de entreno sale de las reglas de la app', async () => {
  await spend(1000);
  const r = await SELF.fetch('https://x/api/suggestions/workout', { method: 'POST', headers: HEADERS, body: '{}' });
  expect(r.status).toBe(201);
  expect(await r.json()).toMatchObject({ source: 'deterministic' });
});
