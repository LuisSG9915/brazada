import { createExecutionContext, env } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { grantConsent, resetDb } from './helpers';
import { runAi } from '../../src/worker/ai/run';
import worker from '../../src/worker/index';
import { recordServerError } from '../../src/worker/client-errors';
import type { StatusReport } from '../../src/shared/status';

const REV = { REVIEWER_EMAILS: 'u1@x.com', AI_DAILY_BUDGET_USD: '2' };
const day = (back = 0) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);

beforeEach(async () => {
  await resetDb();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id,email,created_at) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z')"),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s1','u1','2999-01-01T00:00:00Z')"),
  ]);
});

const call = (path: string, e: object = REV, cookie = 'sid=s1') =>
  (worker as any).fetch(
    new Request(`https://x${path}`, { headers: { cookie } }),
    { ...env, ...e },
    createExecutionContext(),
  ) as Promise<Response>;
const report = async (e?: object) => (await (await call('/api/status', e)).json()) as StatusReport;
const err = (id: string, message: string, at: string, route = '/progreso') =>
  env.DB.prepare('INSERT INTO client_errors (id, at, route, message, stack) VALUES (?,?,?,?,?)').bind(
    id,
    at,
    route,
    message,
    `pila ${id}`,
  );

it('es solo para revisores', async () => {
  expect((await call('/api/status', REV, '')).status).toBe(401);
  expect((await call('/api/status', { REVIEWER_EMAILS: '' })).status).toBe(403);
  expect((await call('/api/status')).status).toBe(200);
});

it('da el gasto de los últimos 14 días, el de hoy y el tope', async () => {
  const add = (d: string, usd: number, runs: number) =>
    env.DB.prepare('INSERT INTO ai_spend_daily (day, cost_usd, runs) VALUES (?,?,?)').bind(d, usd, runs);
  await env.DB.batch([add(day(), 0.5, 10), add(day(3), 0.2, 4), add(day(14), 9, 99)]);
  const { ai } = await report();
  expect(ai).toMatchObject({ budget_usd: 2, today: { day: day(), cost_usd: 0.5, runs: 10 }, paused: false });
  expect(ai.days.map((d) => d.day)).toEqual([day(), day(3)]);
  await env.DB.prepare('UPDATE ai_spend_daily SET cost_usd = 2 WHERE day = ?').bind(day()).run();
  expect((await report()).ai.paused).toBe(true);
});

it('sin gasto hoy da cero, no un hueco', async () => {
  expect((await report()).ai).toMatchObject({ today: { cost_usd: 0, runs: 0 }, days: [], paused: false });
});

it('junta los errores repetidos y pone primero el más reciente', async () => {
  const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  await env.DB.batch([
    err('a', 'x is undefined', at(30)),
    err('b', 'x is undefined', at(2)),
    err('c', 'otro', at(1)),
    err('d', 'x is undefined', at(3), '/hoy'),
  ]);
  const { errors } = await report();
  expect(errors.last_24h).toBe(3);
  expect(errors.groups.map((g) => [g.message, g.route, g.n])).toEqual([
    ['otro', '/progreso', 1],
    ['x is undefined', '/progreso', 2],
    ['x is undefined', '/hoy', 1],
  ]);
  expect(errors.groups[1]).toMatchObject({ stack: 'pila b', source: 'app' });
});

it('una falla del servidor queda registrada, sin datos de la persona', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await env.DB.prepare("INSERT INTO client_errors (id,at,route,message) VALUES ('z','2000-01-01','/','viejo')").run();
  const broken = new Proxy(env.DB, {
    get(t, k) {
      if (k === 'prepare')
        return (sql: string) => {
          if (sql.includes('tz_updated_at FROM users')) throw new Error('no such table para ana@mail.com');
          return t.prepare(sql);
        };
      const v = Reflect.get(t, k);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  const res = await call('/api/me', { ...REV, DB: broken });
  expect(res.status).toBe(500);
  const g = (await report()).errors.groups.find((x) => x.source === 'servidor')!;
  expect(g).toMatchObject({ route: 'GET /api/me', n: 1 });
  expect(g.message).toContain('no such table');
  expect(JSON.stringify(g)).not.toContain('ana@mail.com');
  log.mockRestore();
});

it('si no se puede registrar la falla, no provoca otra', async () => {
  const DB = {
    prepare() {
      throw new Error('base caída');
    },
  } as unknown as D1Database;
  await expect(recordServerError(DB, 'cron x', new Error('y'))).resolves.toBeUndefined();
});

it('si el correo con el código no sale, queda registrado sin la dirección', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const net = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 500 }));
  const res = (await (worker as any).fetch(
    new Request('https://x/api/auth/request', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'ana@mail.com' }),
    }),
    { ...env, DEV_LOG_OTP: '', SIGNUP_ALLOWLIST: '', MAX_USERS: '' },
    createExecutionContext(),
  )) as Response;
  net.mockRestore();
  log.mockRestore();
  expect(res.status).toBe(503);
  const { groups } = (await report()).errors;
  expect(groups).toMatchObject([{ route: 'correo de acceso', message: 'resend 500', source: 'servidor' }]);
  expect(JSON.stringify(groups)).not.toContain('ana@mail.com');
});

it('una caída de la IA queda registrada; una respuesta mal formada no, porque puede traer texto de la persona', async () => {
  await grantConsent('u1').run();
  const ask = (complete: () => Promise<{ text: string }>) =>
    runAi(
      { env, userId: 'u1', kind: 'parse_meal', provider: { name: 'f', model: 'm', complete } },
      { system: 's', user: 'u' },
      z.object({ a: z.number() }),
    );
  await ask(async () => ({ text: 'comí pozole' }));
  expect((await report()).errors.groups).toEqual([]);
  await ask(async () => {
    throw new Error('workers_ai_timeout_standard');
  });
  expect((await report()).errors.groups).toMatchObject([
    { route: 'ia parse_meal', message: 'workers_ai_timeout_standard', n: 1 },
  ]);
});

it('un error de formato no guarda el texto que cita, que puede ser de la persona', async () => {
  const cited = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return e;
    }
  };
  await recordServerError(
    env.DB,
    'POST /api/x',
    cited(() => JSON.parse('comí pozole')),
  );
  await recordServerError(
    env.DB,
    'POST /api/y',
    cited(() => z.object({ a: z.literal('pozole') }).parse({ a: 1 })),
  );
  const { groups } = (await report()).errors;
  expect(groups.map((g) => g.message).sort()).toEqual(['SyntaxError', 'ZodError']);
  expect(JSON.stringify(groups)).not.toContain('pozole');
});
