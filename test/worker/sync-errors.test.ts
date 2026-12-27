import { env, SELF } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { applyMutations } from '../../src/worker/sync/apply';

const T = '2026-12-09T12:00:00.000Z';
const workout = (id: string) => ({
  id,
  entity: 'workout',
  op: 'upsert',
  updated_at: T,
  data: {
    id,
    local_date: '2026-12-09',
    kind: 'swim',
    duration_min: 30,
    rpe: 5,
    source: 'huawei',
    external_id: 'hw-1',
    updated_at: T,
  },
});

beforeEach(async () => {
  await resetDb();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com',?)").bind(T),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_u1','u1','2999-01-01T00:00:00Z')"),
  ]);
});

it('violación de restricción (determinista) → rechazo terminal "conflicto"', async () => {
  const r = await applyMutations(env.DB, 'u1', [workout('w1'), workout('w2')] as any);
  expect(r.applied).toEqual(['w1']);
  expect(r.rejected).toEqual([{ id: 'w2', reason: 'conflicto' }]);
});

it('error transitorio de D1 → applyMutations lanza (no se descarta la mutación)', async () => {
  const flaky = new Proxy(env.DB, {
    get(target, prop) {
      if (prop === 'prepare')
        return () => {
          throw new Error('D1_ERROR: Network connection lost.');
        };
      const v = (target as any)[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  await expect(applyMutations(flaky as any, 'u1', [workout('w1')] as any)).rejects.toThrow(/Network connection lost/);
});

it('la ruta responde 5xx ante error transitorio (el cliente conserva la cola)', async () => {
  // Fuerza un error no clasificado: tabla de workouts renombrada durante la petición.
  await env.DB.prepare('ALTER TABLE workouts RENAME TO workouts_tmp').run();
  try {
    const res = await SELF.fetch('https://x/api/sync', {
      method: 'POST',
      headers: { cookie: 'sid=s_u1', 'content-type': 'application/json' },
      body: JSON.stringify({ cursor: null, mutations: [workout('w1')] }),
    });
    expect(res.status).toBeGreaterThanOrEqual(500);
  } finally {
    await env.DB.prepare('ALTER TABLE workouts_tmp RENAME TO workouts').run();
  }
});
