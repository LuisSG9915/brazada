import { env, SELF } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { grantConsent, resetDb } from './helpers';
import { runAi } from '../../src/worker/ai/run';
import { transcribeMeal } from '../../src/worker/meals/transcribe';
import type { AiProvider } from '../../src/worker/ai/provider';

const HEADERS = { cookie: 'sid=s1', 'content-type': 'application/json' };
const IMAGE = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n0000000000000000')}`;

beforeEach(async () => {
  await resetDb();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')"),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s1','u1','2999-01-01T00:00:00Z')"),
  ]);
});

function fake() {
  const complete = vi.fn(async () => ({ text: '{"a":1}' }));
  return { provider: { name: 'fake', model: 'm', complete } satisfies AiProvider, complete };
}
const run = (kind: string, provider: AiProvider) =>
  runAi({ env, userId: 'u1', kind, provider }, { system: 's', user: 'u' }, z.object({ a: z.number() }));
const runs = async () => (await env.DB.prepare('SELECT count(*) n FROM ai_runs').first<{ n: number }>())!.n;

it('sin permiso de salud no se llama a la IA ni se gasta cuota', async () => {
  const { provider, complete } = fake();
  expect(await run('parse_meal', provider)).toEqual({ ok: false, error: 'consentimiento_requerido' });
  expect(complete).not.toHaveBeenCalled();
  expect(await runs()).toBe(0);
});

it('un uso de IA desconocido también exige permiso', async () => {
  const { provider, complete } = fake();
  expect((await run('algo_nuevo', provider)).ok).toBe(false);
  expect(complete).not.toHaveBeenCalled();
});

it('con permiso se llama; al retirarlo se deja de llamar', async () => {
  await grantConsent('u1').run();
  const { provider, complete } = fake();
  expect((await run('parse_meal', provider)).ok).toBe(true);
  await SELF.fetch('https://x/api/account/consent/withdraw', { method: 'POST', headers: HEADERS, body: '{}' });
  expect((await run('parse_meal', provider)).ok).toBe(false);
  expect(complete).toHaveBeenCalledTimes(1);
});

it.each(['food_label', 'portion_estimate'])('%s lee un producto, no a la persona: no exige permiso', async (kind) => {
  expect((await run(kind, fake().provider)).ok).toBe(true);
});

it('sin permiso no se transcribe la voz', async () => {
  const transcriber = vi.fn(async () => 'dos huevos');
  const r = await transcribeMeal({ env, userId: 'u1', transcriber }, { audio: 'data:audio/webm;base64,AAAA' });
  expect(r).toEqual({ error: 'consentimiento_requerido' });
  expect(transcriber).not.toHaveBeenCalled();
  expect(await runs()).toBe(0);
});

it.each([
  ['meals/parse', { text: 'dos huevos', slot: 'desayuno' }],
  ['meals/transcribe', { audio: 'data:audio/webm;base64,AAAA' }],
  ['ai/quick-log', { text: 'nadé 1500 en 40 min' }],
  ['wellness/parse-sleep', { image: IMAGE }],
  ['workouts/parse-screenshot', { image: IMAGE }],
  ['workouts/parse-coach', { text: '4x100 libre' }],
])('POST /api/%s sin permiso → 403', async (path, body) => {
  const r = await SELF.fetch(`https://x/api/${path}`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(body),
  });
  expect(r.status).toBe(403);
  expect(await r.json()).toEqual({ error: 'consentimiento_requerido' });
});

it('sin permiso la sugerencia de entreno sale de las reglas de la app', async () => {
  const r = await SELF.fetch('https://x/api/suggestions/workout', { method: 'POST', headers: HEADERS, body: '{}' });
  expect(r.status).toBe(201);
  expect(await r.json()).toMatchObject({ source: 'deterministic' });
  expect(await runs()).toBe(0);
});
