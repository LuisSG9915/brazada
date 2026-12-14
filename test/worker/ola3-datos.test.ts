import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import app from '../../src/worker';
import { upsertRow } from '../../src/worker/sync/apply';
import { healthSyncRoutes } from '../../src/worker/ingest/routes';
import { exportRoutes, toCsv } from '../../src/worker/export/routes';
import { Hono } from 'hono';
import { resetDb } from './helpers';

beforeEach(resetDb);

const user = async (id: string) => {
  await env.DB.prepare(`INSERT INTO users (id, email, tz, created_at) VALUES (?, ?, 'America/Mexico_City', '2026-01-01T00:00:00Z')`)
    .bind(id, `${id}@x.com`).run();
};
const as = (userId: string, routes: Hono<any>) => {
  const h = new Hono<any>();
  h.use('*', async (c, next) => { c.set('userId', userId); await next(); });
  h.route('/', routes);
  return h;
};
const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

describe('Ola 3: datos', () => {
  it('un cliente antiguo no borra mascot_name ni detail_mode', async () => {
    await user('p1');
    const base = { protein_g_per_kg: 1.8, pool_length_m: 25 };
    await upsertRow(env.DB, 'p1', 'profile', { ...base, mascot_name: 'Nila', detail_mode: 1, updated_at: '2026-12-01T00:00:00Z' } as any);
    await upsertRow(env.DB, 'p1', 'profile', { ...base, goal: 'ganar', updated_at: '2026-12-02T00:00:00Z' } as any);
    const row = await env.DB.prepare('SELECT mascot_name, detail_mode, goal FROM profiles WHERE user_id = ?').bind('p1').first();
    expect(row).toEqual({ mascot_name: 'Nila', detail_mode: 1, goal: 'ganar' });
  });

  it('ingesta peso y pasos sin duplicar ni pisar el pesaje a mano', async () => {
    await user('h1');
    const h = as('h1', healthSyncRoutes);
    const body = { date: '2026-12-12', source: 'health_connect', weight_kg: 70.2, steps: 8000 };
    for (const b of [body, { ...body, steps: 9000 }]) expect((await h.request('/', json(b), env)).status).toBe(200);
    const w = await env.DB.prepare('SELECT COUNT(*) n FROM body_metrics WHERE user_id = ?').bind('h1').first<{ n: number }>();
    const s = await env.DB.prepare('SELECT steps FROM daily_steps WHERE user_id = ?').bind('h1').first<{ steps: number }>();
    expect([w!.n, s!.steps]).toEqual([1, 9000]);

    await env.DB.prepare(`INSERT INTO body_metrics (id,user_id,local_date,weight_kg,source,updated_at) VALUES ('man','h1','2026-12-11',71,'manual','2026-12-11T00:00:00Z')`).run();
    await h.request('/', json({ ...body, date: '2026-12-11' }), env);
    const d11 = await env.DB.prepare("SELECT COUNT(*) n FROM body_metrics WHERE user_id = 'h1' AND local_date = '2026-12-11'").first<{ n: number }>();
    expect(d11!.n).toBe(1);
  });

  it('exporta solo lo propio y sin columnas internas', async () => {
    await user('e1'); await user('e2');
    for (const [id, u] of [['a', 'e1'], ['b', 'e2']]) {
      await env.DB.prepare(`INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES (?, ?, '2026-12-12', 250, 'x', 'x')`).bind(id, u).run();
    }
    const h = as('e1', exportRoutes);
    const data = await (await h.request('/data.json', {}, env)).json<any>();
    expect(data.water_logs.map((r: any) => r.id)).toEqual(['a']);
    expect(data.water_logs[0].user_id).toBeUndefined();
    expect((await h.request('/csv/sessions', {}, env)).status).toBe(404);
    expect((await h.request('/report/2026-12-13', {}, env)).status).toBe(200);
    expect(toCsv([{ a: '=1+1', b: 'x,y', c: -2 }])).toBe('a,b,c\r\n\'=1+1,"x,y",-2');
  });

  it('la exportación exige sesión', async () => {
    expect((await app.fetch(new Request('http://x/api/export/data.json'), env, {} as any)).status).toBe(401);
  });
});
