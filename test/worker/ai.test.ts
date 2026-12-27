import { env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { z } from 'zod';
import { grantConsent, resetDb } from './helpers';
import { runAi } from '../../src/worker/ai/run';
import { workersAi } from '../../src/worker/ai/workers-ai';
import type { AiProvider, AiTier } from '../../src/worker/ai/provider';
import { newId } from '../../src/shared/ids';
import { localDate } from '../../src/shared/dates';

const schema = z.object({ a: z.number() });
const req = { system: 's', user: 'u' };

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')").run();
  await grantConsent('u1').run();
});

function fake(steps: Array<string | Error>) {
  const tiers: AiTier[] = [];
  const provider: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(_r, tier) {
      tiers.push(tier);
      const s = steps[tiers.length - 1];
      if (s instanceof Error) throw s;
      return { text: s, inputTokens: 1000, outputTokens: 500 };
    },
  };
  return { provider, tiers };
}
const rows = async () =>
  (await env.DB.prepare("SELECT * FROM ai_runs WHERE user_id='u1' ORDER BY created_at, rowid").all<any>()).results;
const ctx = (provider: AiProvider) => ({ env, userId: 'u1', kind: 'test', provider });

async function seedRuns(n: number, date: string) {
  await env.DB.batch(
    Array.from({ length: n }, () =>
      env.DB.prepare(
        "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','ok',?,'2026-12-09T00:00:00Z')",
      ).bind(newId(), date),
    ),
  );
}
const today = () => localDate(new Date().toISOString(), 'America/Mexico_City');

it('standard válido → ok, 1 fila ai_runs status ok con tokens y cost_usd', async () => {
  const { provider } = fake(['{"a":1}']);
  const r = await runAi(ctx(provider), req, schema);
  expect(r.ok).toBe(true);
  const rs = await rows();
  expect(rs).toHaveLength(1);
  expect(rs[0]).toMatchObject({
    status: 'ok',
    input_tokens: 1000,
    output_tokens: 500,
    kind: 'test',
    provider: 'fake',
    model: 'm',
    local_date: today(),
  });
  expect(rs[0].cost_usd).toBeCloseTo((1000 * 0.3 + 500 * 1.2) / 1e6, 10);
  if (r.ok) {
    expect(r.data).toEqual({ a: 1 });
    expect(r.runId).toBe(rs[0].id);
  }
});

it('standard inválido → strong válido → ok, 2 filas (invalid, ok); el 2º intento usa tier strong', async () => {
  const { provider, tiers } = fake(['{"a":"x"}', '{"a":2}']);
  const r = await runAi(ctx(provider), req, schema);
  expect(r.ok).toBe(true);
  expect(tiers).toEqual(['standard', 'strong']);
  const rs = await rows();
  expect(rs.map((x) => x.status).sort()).toEqual(['invalid', 'ok']);
  if (r.ok) expect(rs.find((x) => x.status === 'ok').id).toBe(r.runId);
});

it('proveedor lanza en standard → no escala a strong, fila status error', async () => {
  const { provider, tiers } = fake([new Error('boom'), '{"a":2}']);
  const r = await runAi(ctx(provider), req, schema);
  expect(r.ok).toBe(false);
  expect(tiers).toEqual(['standard']);
  const rs = await rows();
  expect(rs.map((x) => x.status)).toEqual(['error']);
  expect(rs[0].error).toContain('boom');
});

it('ambos inválidos → no_entendido, 2 filas', async () => {
  const { provider } = fake(['no json', '{"a":"x"}']);
  const r = await runAi(ctx(provider), req, schema);
  expect(r).toMatchObject({ ok: false, error: 'no_entendido' });
  expect(await rows()).toHaveLength(2);
});

it('cuota alcanzada (60 filas hoy) → cuota_ia sin llamar al proveedor', async () => {
  await seedRuns(60, today());
  const { provider, tiers } = fake(['{"a":1}']);
  const r = await runAi(ctx(provider), req, schema);
  expect(r).toEqual({ ok: false, error: 'cuota_ia' });
  expect(tiers).toHaveLength(0);
  expect(await rows()).toHaveLength(60);
});

it('filas de ayer no cuentan para la cuota', async () => {
  await seedRuns(60, '2000-01-01');
  const { provider } = fake(['{"a":1}']);
  expect((await runAi(ctx(provider), req, schema)).ok).toBe(true);
});

function fakeEnv(over: Record<string, unknown> = {}) {
  const run = vi.fn(async (..._a: unknown[]) => ({
    choices: [{ message: { content: '{"a":1}' } }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  }));
  return { run, e: { ...env, AI: { run }, ...over } as any };
}

it('workersAi: modelo AI_MODEL, reasoning none/high, json_schema strict, gateway solo si AI_GATEWAY_ID', async () => {
  const { run, e } = fakeEnv({ AI_GATEWAY_ID: 'brazada' });
  const p = workersAi(e);
  expect(p.name).toBe('workers-ai');
  expect(p.model).toBe(env.AI_MODEL);
  const out = await p.complete(
    { system: 'S', user: 'U', jsonSchema: { name: 'n', schema: { type: 'object' } } },
    'standard',
  );
  expect(out).toEqual({ text: '{"a":1}', inputTokens: 10, outputTokens: 5 });
  const [model, body, opts] = run.mock.calls[0] as any[];
  expect(model).toBe(env.AI_MODEL);
  expect(body).toMatchObject({
    messages: [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'U' },
    ],
    max_completion_tokens: 2048,
    reasoning_effort: 'none',
    response_format: { type: 'json_schema', json_schema: { name: 'n', schema: { type: 'object' }, strict: true } },
  });
  expect(opts).toEqual({ gateway: { id: 'brazada' }, extraHeaders: { 'cf-aig-collect-log-payload': 'false' } });

  const b = fakeEnv({ AI_GATEWAY_ID: '' });
  await workersAi(b.e).complete({ system: 'S', user: 'U' }, 'strong');
  const [, body2, opts2] = b.run.mock.calls[0] as any[];
  expect(body2.reasoning_effort).toBe('high');
  expect(body2.response_format).toEqual({ type: 'json_object' });
  expect(opts2).toBeUndefined();
});

it('workersAi: un pedido con cacheTtl activa el caché del AI Gateway', async () => {
  const { run, e } = fakeEnv({ AI_GATEWAY_ID: 'default' });
  const p = workersAi(e);
  await p.complete({ system: 'S', user: 'U', cacheTtl: 86_400 }, 'standard');
  const [, , opts] = run.mock.calls[0] as any[];
  expect(opts).toEqual({
    gateway: { id: 'default', cacheTtl: 86_400 },
    extraHeaders: { 'cf-aig-collect-log-payload': 'false', 'cf-aig-cache-ttl': '86400' },
  });
});

it('workersAi: con imágenes manda content como partes text + image_url', async () => {
  const { run, e } = fakeEnv();
  await workersAi(e).complete({ system: 'S', user: 'U', images: ['data:image/webp;base64,AAA'] }, 'standard');
  const body = (run.mock.calls[0] as any[])[1];
  expect(body.messages[1].content).toEqual([
    { type: 'text', text: 'U' },
    { type: 'image_url', image_url: { url: 'data:image/webp;base64,AAA', detail: 'auto' } },
  ]);
});

it('JSON envuelto en ```json o con texto antes se acepta sin gastar el reintento', async () => {
  for (const text of ['```json\n{"a":1}\n```', 'Aquí está:\n{"a":1}', '```\n{"a":1}\n```']) {
    await resetDb();
    await env.DB.prepare(
      "INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')",
    ).run();
    await grantConsent('u1').run();
    const { provider, tiers } = fake([text]);
    const r = await runAi(ctx(provider), req, schema);
    expect(r.ok).toBe(true);
    expect(tiers).toEqual(['standard']);
  }
});
