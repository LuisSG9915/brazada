import { SELF, createExecutionContext, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { purgeExpiredAuth } from '../../src/worker/index';
import worker from '../../src/worker/index';

beforeEach(resetDb);
const json = { 'content-type': 'application/json' };
async function mk() {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id,email,created_at,tz) VALUES ('u1','u1@x.com','2026-12-09T12:00:00Z','America/Mexico_City')",
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_u1','u1','2999-01-01T00:00:00Z')"),
  ]);
  return { cookie: 'sid=s_u1', ...json };
}
const post = (h: Record<string, string>, b: unknown) =>
  SELF.fetch('https://x/api/ux', { method: 'POST', headers: h, body: JSON.stringify(b) });
const rows = async () => (await env.DB.prepare('SELECT * FROM ux_counters').all<Record<string, unknown>>()).results;

it('suma sin guardar quién ni cuándo exactamente, y exige sesión', async () => {
  const ok = { event: 'comida_foto', bucket: '16-30' };
  expect((await post(json, ok)).status).toBe(401);
  const h = await mk();
  expect((await post(h, ok)).status).toBe(204);
  expect((await post(h, { ...ok, user: 'u1' })).status).toBe(204);
  const r = await rows();
  expect(r).toHaveLength(1);
  expect(Object.keys(r[0]!).sort()).toEqual(['bucket', 'event', 'n', 'week']);
  expect(r[0]!.n).toBe(2);
  expect(new Date(`${r[0]!.week}T00:00:00Z`).getUTCDay()).toBe(1);
});

it('solo acepta la lista cerrada', async () => {
  const h = await mk();
  for (const b of [
    null,
    {},
    { event: 'peso', bucket: '80' },
    { event: 'comida_foto', bucket: 'pozole' },
    { event: 'toString', bucket: '1' },
  ]) {
    expect((await post(h, b)).status).toBe(400);
  }
  expect(await rows()).toHaveLength(0);
});

it('el reporte es solo para revisores y oculta los números chicos', async () => {
  const h = await mk();
  const get = (e: object) =>
    (worker as any).fetch(
      new Request('https://x/api/ux/report', { headers: h }),
      { ...env, ...e },
      createExecutionContext(),
    ) as Promise<Response>;
  expect((await get({ REVIEWER_EMAILS: '' })).status).toBe(403);
  for (let i = 0; i < 5; i++) await post(h, { event: 'bienvenida', bucket: '1' });
  await post(h, { event: 'bienvenida', bucket: 'fin' });
  const res = await get({ REVIEWER_EMAILS: 'u1@x.com' });
  expect(res.status).toBe(200);
  const report = await res.json<{ rows: { event: string; bucket: string; n: number | null }[] }>();
  const n = (b: string) => report.rows.find((r) => r.event === 'bienvenida' && r.bucket === b)!.n;
  expect([n('1'), n('fin'), n('2')]).toEqual([5, null, null]);
});

it('la purga borra conteos de más de 180 días', async () => {
  await env.DB.batch(
    ['2026-05-04', '2026-12-14'].map((w) =>
      env.DB.prepare("INSERT INTO ux_counters (week,event,bucket,n) VALUES (?,'regreso','7-13',1)").bind(w),
    ),
  );
  await purgeExpiredAuth(env.DB, '2026-12-18T00:00:00Z');
  expect((await rows()).map((r) => r.week)).toEqual(['2026-12-14']);
});
