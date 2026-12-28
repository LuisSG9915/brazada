import { env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { z } from 'zod';
import { grantConsent, resetDb } from './helpers';
import { AI_MAX_ERRORS_DAY, aiQuota, extractJson, runAi } from '../../src/worker/ai/run';
import { workersAi, WORKERS_AI_MAX_TOKENS } from '../../src/worker/ai/workers-ai';
import type { AiProvider, AiTier } from '../../src/worker/ai/provider';
import { newId } from '../../src/shared/ids';
import { localDate } from '../../src/shared/dates';

const schema = z.object({ a: z.number() });
const req = { system: 's', user: 'u' };
const today = () => localDate(new Date().toISOString(), 'America/Mexico_City');

beforeEach(async () => {
  await resetDb();
  await env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')").run();
  await grantConsent('u1').run();
});

it('escala a strong solo cuando status === invalid, nunca en status === error', async () => {
  const tiersInvalid: AiTier[] = [];
  const pInvalid: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(_r, tier) {
      tiersInvalid.push(tier);
      return { text: tier === 'standard' ? '{"a":"bad"}' : '{"a":42}' };
    },
  };
  const r1 = await runAi({ env, userId: 'u1', kind: 'test', provider: pInvalid }, req, schema);
  expect(r1.ok).toBe(true);
  expect(tiersInvalid).toEqual(['standard', 'strong']);

  const tiersErr: AiTier[] = [];
  const pErr: AiProvider = {
    name: 'fake',
    model: 'm',
    async complete(_r, tier) {
      tiersErr.push(tier);
      throw new Error('network_down');
    },
  };
  const r2 = await runAi({ env, userId: 'u1', kind: 'test', provider: pErr }, req, schema);
  expect(r2).toMatchObject({ ok: false, error: 'no_entendido' });
  expect(tiersErr).toEqual(['standard']);
});

it('aiQuota excluye filas con status = error del conteo diario', async () => {
  const d = today();
  await env.DB.batch([
    ...Array.from({ length: 60 }, () =>
      env.DB.prepare(
        "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','error',?,'2026-12-09T00:00:00Z')",
      ).bind(newId(), d),
    ),
    ...Array.from({ length: 59 }, () =>
      env.DB.prepare(
        "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','ok',?,'2026-12-09T00:00:00Z')",
      ).bind(newId(), d),
    ),
  ]);

  const q1 = await aiQuota(env, 'u1');
  expect(q1.exceeded).toBe(false);

  await env.DB.prepare(
    "INSERT INTO ai_runs (id,user_id,kind,provider,model,status,local_date,created_at) VALUES (?,'u1','k','p','m','invalid',?,'2026-12-09T00:00:00Z')",
  )
    .bind(newId(), d)
    .run();

  const q2 = await aiQuota(env, 'u1');
  expect(q2.exceeded).toBe(true);
});

it('workersAi usa max_completion_tokens 2048 en standard y 4096 en strong', async () => {
  const run = vi.fn(async () => ({ choices: [{ message: { content: '{"a":1}' } }] }));
  const p = workersAi({ ...env, AI: { run } } as any);

  await p.complete(req, 'standard');
  await p.complete(req, 'strong');

  expect((run.mock.calls[0] as any[])[1].max_completion_tokens).toBe(WORKERS_AI_MAX_TOKENS.standard);
  expect((run.mock.calls[0] as any[])[1].max_completion_tokens).toBe(2048);
  expect((run.mock.calls[1] as any[])[1].max_completion_tokens).toBe(WORKERS_AI_MAX_TOKENS.strong);
  expect((run.mock.calls[1] as any[])[1].max_completion_tokens).toBe(4096);
});

it('workersAi aplica timeout seguro y limpia el timer en finally', async () => {
  const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
  const hang = vi.fn(() => new Promise(() => {}));
  const pHang = workersAi({ ...env, AI: { run: hang } } as any, { standard: 20, strong: 20 });

  await expect(pHang.complete(req, 'standard')).rejects.toThrow('workers_ai_timeout_standard');
  expect(clearSpy).toHaveBeenCalled();

  clearSpy.mockClear();
  const fast = vi.fn(async () => ({ choices: [{ message: { content: '{"a":1}' } }] }));
  const pFast = workersAi({ ...env, AI: { run: fast } } as any, { standard: 5000 });
  const out = await pFast.complete(req, 'standard');
  expect(out.text).toBe('{"a":1}');
  expect(clearSpy).toHaveBeenCalled();
  clearSpy.mockRestore();
});

it('extractJson prioriza bloque ```json y extrae objetos/arreglos balanceados respetando strings y escapes', () => {
  expect(
    extractJson('Nota previa {no es json}\n```json\n{"a": 1, "msg": "hola } \\"mundo\\""}\n```\nTexto extra {otro}'),
  ).toBe('{"a": 1, "msg": "hola } \\"mundo\\""}');

  expect(extractJson('Respuesta: {"ok": true, "txt": "llave } y corchete ] y \\"} escape"} nota final {ignorar}')).toBe(
    '{"ok": true, "txt": "llave } y corchete ] y \\"} escape"}',
  );

  expect(extractJson('Lista: [1, {"x": "[2]"}] fin [3]')).toBe('[1, {"x": "[2]"}]');
  expect(JSON.parse(extractJson('Prefijo {"k": "a\\\\"} sufijo {"b":2}'))).toEqual({ k: 'a\\' });
});

it('la cuota se aparta antes de llamar: peticiones a la vez no la rebasan', async () => {
  await env.DB.prepare('UPDATE users SET ai_daily_quota = 3').run();
  let calls = 0;
  const provider = {
    name: 'fake',
    model: 'fake',
    async complete() {
      calls++;
      return { text: '{"ok":true}' };
    },
  };
  const res = await Promise.all(
    Array.from({ length: 8 }, () =>
      runAi(
        { env, userId: 'u1', kind: 'food_label', provider },
        { system: 's', user: 'u' } as any,
        z.object({ ok: z.boolean() }),
      ),
    ),
  );
  expect(calls).toBe(3);
  expect(res.filter((r) => r.ok)).toHaveLength(3);
});

it('los fallos del proveedor también tienen tope diario', async () => {
  let calls = 0;
  const provider = {
    name: 'fake',
    model: 'fake',
    async complete(): Promise<{ text: string }> {
      calls++;
      throw new Error('caído');
    },
  };
  for (let i = 0; i < AI_MAX_ERRORS_DAY + 3; i++)
    await runAi({ env, userId: 'u1', kind: 'food_label', provider }, { system: 's', user: 'u' } as any, z.object({}));
  expect(calls).toBe(AI_MAX_ERRORS_DAY);
});
