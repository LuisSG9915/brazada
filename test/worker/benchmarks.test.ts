import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { loadCssHistory } from '../../src/worker/benchmarks/css';

const NOW = '2026-12-09T12:00:00Z';
async function user(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(u, `${u}@x.com`, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
  ]);
}
const call = (u: string | null, method: string, body?: unknown) =>
  SELF.fetch('https://x/api/benchmarks/css', {
    method,
    headers: { 'content-type': 'application/json', ...(u ? { cookie: `sid=s_${u}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeEach(resetDb);

it('guarda la prueba, calcula la CSS y la devuelve como la más reciente', async () => {
  await user('u1');
  expect(await (await call('u1', 'GET')).json()).toEqual({ latest: null, history: [] });
  const r = await call('u1', 'POST', { t400_s: 400, t200_s: 190, date: '2026-11-01' });
  expect(r.status).toBe(201);
  expect(await r.json()).toMatchObject({ t400_s: 400, t200_s: 190, css_pace_100_s: 105, local_date: '2026-11-01' });
  await call('u1', 'POST', { t400_s: 390, t200_s: 186, date: '2026-12-01' });
  const g: any = await (await call('u1', 'GET')).json();
  expect(g.latest).toMatchObject({ css_pace_100_s: 102, local_date: '2026-12-01' });
  expect(g.history.map((h: any) => h.css_pace_100_s)).toEqual([102, 105]);
  const row = await env.DB.prepare('SELECT protocol, result FROM benchmarks WHERE user_id = ? ORDER BY local_date')
    .bind('u1')
    .first<any>();
  expect(row.protocol).toBe('css_400_200');
  expect(JSON.parse(row.result)).toEqual({ t400_s: 400, t200_s: 190, css_pace_100_s: 105 });
});

it('rechaza tiempos imposibles y datos mal formados', async () => {
  await user('u1');
  const bad = await call('u1', 'POST', { t400_s: 370, t200_s: 190 });
  expect(bad.status).toBe(400);
  expect(await bad.json()).toMatchObject({ error: 'tiempos_invalidos' });
  expect((await call('u1', 'POST', { t400_s: '6:40', t200_s: 190 })).status).toBe(400);
  expect((await call('u1', 'POST', { t400_s: 400, t200_s: 190, date: 'hoy' })).status).toBe(400);
  expect((await call('u1', 'GET')).status).toBe(200);
  expect(await loadCssHistory(env.DB, 'u1')).toEqual([]);
});

it('requiere sesión y no mezcla usuarios', async () => {
  await user('u1');
  await user('u2');
  expect((await call(null, 'GET')).status).toBe(401);
  await call('u1', 'POST', { t400_s: 400, t200_s: 190 });
  expect(await (await call('u2', 'GET')).json()).toEqual({ latest: null, history: [] });
});
