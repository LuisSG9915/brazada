import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { parseMeal } from '../../src/worker/meals/parse';
import type { AiProvider } from '../../src/worker/ai/provider';
import { localDate } from '../../src/shared/dates';
import { newId } from '../../src/shared/ids';

const NOW = '2026-12-09T12:00:00Z';

async function login(userId: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(userId, `${userId}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${userId}`, userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

const fake = (...texts: string[]): AiProvider & { calls: number } => {
  const p = {
    name: 'fake', model: 'fake', calls: 0,
    async complete() { const t = texts[Math.min(p.calls, texts.length - 1)]; p.calls++; return { text: t }; },
  };
  return p;
};
const out = (items: any[], extra: any = {}) => JSON.stringify({ items, hidden_additions: [], question: null, ...extra });
const item = (o: any) => ({ name_es: 'x', match_id: null, grams: 100, confidence: 0.9, visible: true, ...o });
const input = { text: 'algo', slot: 'comida' as const };

beforeEach(resetDb);

it('"2 tortillas y 2 huevos" → 2 ítems con food_id y nutrientes calculados', async () => {
  await login('u1');
  const p = fake(out([
    item({ name_es: 'Tortilla de maíz', match_id: 'usda_2707823', grams: 60 }),
    item({ name_es: 'Huevo entero', match_id: 'usda_171287', grams: 100 }),
  ]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, { ...input, text: '2 tortillas y 2 huevos' });
  expect(r.items).toHaveLength(2);
  expect(r.items[0].food_id).toBe('usda_2707823');
  expect(r.items[0].nutrients!.kcal).toBeCloseTo(218 * 0.6, 0);
  expect(r.items[1].nutrients!.kcal).toBe(143);
  expect(r.error).toBeUndefined();
});

it('match_id inventado se ignora y se resuelve por FTS', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'tortilla de maiz', match_id: 'inventado_123', grams: 30 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0].food_id).toBe('usda_2707823');
});

it('grams 5000 → 2000 con flag', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Huevo', match_id: 'usda_171287', grams: 5000 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ grams: 2000, ai_grams: 5000, flag: 'gramos_fuera_de_rango' });
});

it('nombre sin coincidencia → food_id null, flag sin_coincidencia', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'zzqxw', grams: 80 })]));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r.items[0]).toMatchObject({ food_id: null, nutrients: null, flag: 'sin_coincidencia', grams: 80 });
});

it('hidden_additions se resuelven igual', async () => {
  await login('u1');
  const p = fake(out([item({ name_es: 'Huevo', match_id: 'usda_171287' })],
    { hidden_additions: [{ name_es: 'zzqxw aceite', grams: 10, reason: 'frito' }] }));
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, { ...input, cooking_method: 'frito' });
  expect(r.hidden_additions[0]).toMatchObject({ food_id: null, flag: 'sin_coincidencia', confidence: 0.5 });
});

it('modelo devuelve basura dos veces → {items:[], error:"no_entendido"}', async () => {
  await login('u1');
  const p = fake('basura', '{"nope":1}');
  const r: any = await parseMeal({ env, userId: 'u1', provider: p }, input);
  expect(r).toEqual({ items: [], hidden_additions: [], question: null, error: 'no_entendido' });
});

it('ruta: cuerpo inválido → 400', async () => {
  const h = await login('u1');
  const res = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST', headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ text: '', slot: 'comida' }),
  });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'datos_invalidos' });
});

it('cuota → 429', async () => {
  const h = await login('u1');
  const today = localDate(new Date().toISOString(), 'America/Mexico_City');
  await env.DB.batch(Array.from({ length: 60 }, () =>
    env.DB.prepare("INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','ok',?,'2026-12-09T00:00:00Z')").bind(newId(), today)));
  const res = await SELF.fetch('https://x/api/meals/parse', {
    method: 'POST', headers: { ...h, 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'dos huevos', slot: 'comida' }),
  });
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: 'cuota_ia' });
});
