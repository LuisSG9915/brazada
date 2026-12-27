import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import type { AppEnv } from '../../src/worker/env';
import { withIdempotency, purgeIdempotencyKeys } from '../../src/worker/idempotency';
import { resetDb } from './helpers';

beforeEach(resetDb);

async function mkUser(u: string) {
  await env.DB.prepare(
    `INSERT INTO users (id, email, tz, created_at) VALUES (?, ?, 'America/Mexico_City', '2026-01-01T00:00:00Z')`,
  )
    .bind(u, `${u}@x.com`)
    .run();
}

/** App mínima: cuenta cuántas veces corre el trabajo "caro" (equivale a una llamada de IA). */
function app(status = 200, fail = false) {
  let runs = 0;
  const a = new Hono<AppEnv>();
  a.use('*', async (c, next) => {
    c.set('userId', c.req.header('x-user') ?? 'u1');
    await next();
  });
  a.post('/x', (c) =>
    withIdempotency(c, 'x', async () => {
      runs++;
      if (fail) throw new Error('boom');
      return { status, body: { n: runs } };
    }),
  );
  const call = (key?: string, user = 'u1') =>
    a.request(
      '/x',
      {
        method: 'POST',
        headers: { 'x-user': user, ...(key ? { 'idempotency-key': key } : {}) },
      },
      env,
    );
  return { call, runs: () => runs };
}

it('misma clave: la segunda respuesta sale de caché sin volver a ejecutar', async () => {
  await mkUser('u1');
  const a = app();
  const r1 = await a.call('pend_abc12345');
  const r2 = await a.call('pend_abc12345');
  expect(await r1.json()).toEqual({ n: 1 });
  expect(await r2.json()).toEqual({ n: 1 });
  expect(r2.headers.get('idempotent-replay')).toBe('true');
  expect(a.runs()).toBe(1);
});

it('sin clave o con clave inválida corre siempre; claves por usuario', async () => {
  await mkUser('u1');
  await mkUser('u2');
  const a = app();
  await a.call();
  await a.call('x');
  await a.call('pend_abc12345', 'u1');
  await a.call('pend_abc12345', 'u2');
  expect(a.runs()).toBe(4);
});

it('una petición en curso con la misma clave responde 409', async () => {
  await mkUser('u1');
  await env.DB.prepare(
    `INSERT INTO idempotency_keys (user_id, key, route, status, created_at) VALUES ('u1', 'pend_abc12345', 'x', 0, ?)`,
  )
    .bind(new Date().toISOString())
    .run();
  const a = app();
  const r = await a.call('pend_abc12345');
  expect(r.status).toBe(409);
  expect(a.runs()).toBe(0);
});

it('una reserva abandonada (>2 min) se retoma', async () => {
  await mkUser('u1');
  await env.DB.prepare(
    `INSERT INTO idempotency_keys (user_id, key, route, status, created_at) VALUES ('u1', 'pend_abc12345', 'x', 0, ?)`,
  )
    .bind(new Date(Date.now() - 5 * 60_000).toISOString())
    .run();
  const a = app();
  expect((await a.call('pend_abc12345')).status).toBe(200);
  expect(a.runs()).toBe(1);
});

it('429 o error no se guardan: el reintento vuelve a ejecutar', async () => {
  await mkUser('u1');
  const q = app(429);
  expect((await q.call('pend_abc12345')).status).toBe(429);
  expect((await q.call('pend_abc12345')).status).toBe(429);
  expect(q.runs()).toBe(2);
  const f = app(200, true);
  expect((await f.call('pend_zzz12345')).status).toBe(500);
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM idempotency_keys WHERE key = 'pend_zzz12345'`).first<{
    n: number;
  }>();
  expect(row?.n).toBe(0);
});

it('200 con error no_entendido no se guarda: "Reintentar" vuelve a ejecutar', async () => {
  await mkUser('u1');
  let runs = 0;
  const a = new Hono<AppEnv>();
  a.use('*', async (c, next) => {
    c.set('userId', 'u1');
    await next();
  });
  a.post('/x', (c) =>
    withIdempotency(c, 'x', async () => {
      runs++;
      return { status: 200, body: runs === 1 ? { items: [], error: 'no_entendido' } : { items: [1] } };
    }),
  );
  const call = () => a.request('/x', { method: 'POST', headers: { 'idempotency-key': 'pend_retry123' } }, env);
  expect(await (await call()).json()).toEqual({ items: [], error: 'no_entendido' });
  expect(await (await call()).json()).toEqual({ items: [1] });
  expect(runs).toBe(2);
});

it('la purga borra claves de más de 24 h', async () => {
  await mkUser('u1');
  await env.DB.prepare(
    `INSERT INTO idempotency_keys (user_id, key, route, status, body, created_at) VALUES ('u1', 'old_key_123', 'x', 200, '{}', ?)`,
  )
    .bind(new Date(Date.now() - 25 * 3_600_000).toISOString())
    .run();
  await env.DB.prepare(
    `INSERT INTO idempotency_keys (user_id, key, route, status, body, created_at) VALUES ('u1', 'new_key_123', 'x', 200, '{}', ?)`,
  )
    .bind(new Date().toISOString())
    .run();
  await purgeIdempotencyKeys(env.DB);
  const rows = await env.DB.prepare('SELECT key FROM idempotency_keys').all<{ key: string }>();
  expect(rows.results.map((r) => r.key)).toEqual(['new_key_123']);
});
