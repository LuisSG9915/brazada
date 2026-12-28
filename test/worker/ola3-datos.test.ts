import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import app from '../../src/worker';
import { upsertRow } from '../../src/worker/sync/apply';
import { healthSyncRoutes } from '../../src/worker/ingest/routes';
import { exportRoutes, toCsv } from '../../src/worker/export/routes';
import { Hono } from 'hono';
import { resetDb, grantConsent } from './helpers';

beforeEach(resetDb);

const user = async (id: string) => {
  await env.DB.prepare(
    `INSERT INTO users (id, email, tz, created_at) VALUES (?, ?, 'America/Mexico_City', '2026-01-01T00:00:00Z')`,
  )
    .bind(id, `${id}@x.com`)
    .run();
  await grantConsent(id).run();
};
const as = (userId: string, routes: Hono<any>) => {
  const h = new Hono<any>();
  h.use('*', async (c, next) => {
    c.set('userId', userId);
    await next();
  });
  h.route('/', routes);
  return h;
};
const json = (body: unknown) => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
});

describe('Ola 3: datos', () => {
  it('un cliente antiguo no borra mascot_name ni detail_mode', async () => {
    await user('p1');
    const base = { protein_g_per_kg: 1.8, pool_length_m: 25 };
    await upsertRow(env.DB, 'p1', 'profile', {
      ...base,
      mascot_name: 'Nila',
      detail_mode: 1,
      updated_at: '2026-12-01T00:00:00Z',
    } as any);
    await upsertRow(env.DB, 'p1', 'profile', { ...base, goal: 'ganar', updated_at: '2026-12-02T00:00:00Z' } as any);
    const row = await env.DB.prepare('SELECT mascot_name, detail_mode, goal FROM profiles WHERE user_id = ?')
      .bind('p1')
      .first();
    expect(row).toEqual({ mascot_name: 'Nila', detail_mode: 1, goal: 'ganar' });
  });

  it('ingesta peso y pasos sin duplicar ni pisar el pesaje a mano', async () => {
    await user('h1');
    const h = as('h1', healthSyncRoutes);
    const body = { date: '2026-12-12', source: 'health_connect', weight_kg: 70.2, steps: 8000 };
    for (const b of [body, { ...body, steps: 9000 }]) expect((await h.request('/', json(b), env)).status).toBe(200);
    const w = await env.DB.prepare('SELECT COUNT(*) n FROM body_metrics WHERE user_id = ?')
      .bind('h1')
      .first<{ n: number }>();
    const s = await env.DB.prepare('SELECT steps FROM daily_steps WHERE user_id = ?')
      .bind('h1')
      .first<{ steps: number }>();
    expect([w!.n, s!.steps]).toEqual([1, 9000]);

    await env.DB.prepare(
      `INSERT INTO body_metrics (id,user_id,local_date,weight_kg,source,updated_at) VALUES ('man','h1','2026-12-11',71,'manual','2026-12-11T00:00:00Z')`,
    ).run();
    await h.request('/', json({ ...body, date: '2026-12-11' }), env);
    const d11 = await env.DB.prepare(
      "SELECT COUNT(*) n FROM body_metrics WHERE user_id = 'h1' AND local_date = '2026-12-11'",
    ).first<{ n: number }>();
    expect(d11!.n).toBe(1);
  });

  it('exporta solo lo propio y sin columnas internas', async () => {
    await user('e1');
    await user('e2');
    await env.DB.prepare(
      "INSERT INTO sessions (id,user_id,expires_at,created_at) VALUES ('s_e1','e1','2999-01-01T00:00:00Z',?)",
    )
      .bind(new Date().toISOString())
      .run();
    for (const [id, u] of [
      ['a', 'e1'],
      ['b', 'e2'],
    ]) {
      await env.DB.prepare(
        `INSERT INTO water_logs (id,user_id,local_date,ml,logged_at,updated_at) VALUES (?, ?, '2026-12-12', 250, 'x', 'x')`,
      )
        .bind(id, u)
        .run();
    }
    const h = as('e1', exportRoutes);
    const data = await (await h.request('/data.json', { headers: { cookie: 'sid=s_e1' } }, env)).json<any>();
    expect(data.water_logs.map((r: any) => r.id)).toEqual(['a']);
    expect(data.water_logs[0].user_id).toBeUndefined();
    expect((await h.request('/csv/sessions', {}, env)).status).toBe(404);
    expect((await h.request('/report/2026-12-13', {}, env)).status).toBe(200);
    expect(toCsv([{ a: '=1+1', b: 'x,y', c: -2 }])).toBe('a,b,c\r\n\'=1+1,"x,y",-2');
  });

  it('exportar data.json exige sesión reciente (reautenticación)', async () => {
    await user('r1');
    const old = new Date(Date.now() - 20 * 60_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO sessions (id,user_id,expires_at,created_at) VALUES ('s_old','r1','2999-01-01T00:00:00Z',?)",
    )
      .bind(old)
      .run();
    const h = as('r1', exportRoutes);
    const res = await h.request('/data.json', { headers: { cookie: 'sid=s_old' } }, env);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'reautenticacion_requerida' });
    expect((await h.request('/csv/wellness', { headers: { cookie: 'sid=s_old' } }, env)).status).toBe(403);
  });

  it('la exportación incluye planes, ciclo, respiración y ánimo sin columnas internas', async () => {
    await user('x1');
    await user('x2');
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO sessions (id,user_id,expires_at,created_at) VALUES ('s_x1','x1','2999-01-01T00:00:00Z',?)",
      ).bind(new Date().toISOString()),
      env.DB.prepare(
        "INSERT INTO plans (id,user_id,name,goal,start_date,weeks,days_per_week,status,updated_at) VALUES ('pl1','x1','Primavera','rendimiento','2026-12-07',4,3,'activo','x')",
      ),
      env.DB.prepare(
        "INSERT INTO plans (id,user_id,name,start_date,weeks,days_per_week,status,updated_at) VALUES ('pl2','x2','Otro','2026-12-07',4,3,'activo','x')",
      ),
      env.DB.prepare(
        "INSERT INTO cycle_logs (id,user_id,local_date,flow,symptoms,notes,updated_at) VALUES ('cy1','x1','2026-12-10',2,'[\"colicos\"]','nota','x')",
      ),
      env.DB.prepare(
        "INSERT INTO practice_logs (id,user_id,local_date,kind,pattern,minutes,logged_at,updated_at) VALUES ('pr1','x1','2026-12-10','respiracion','caja',3,'x','x')",
      ),
      env.DB.prepare(
        "INSERT INTO goals (id, user_id, kind, target_value, target_weeks, start_value, start_date, updated_at) VALUES ('go1', 'x1', 'weekly', 3, 4, 0, '2026-12-10', '2026-12-10T00:00:00Z')",
      ),
      env.DB.prepare(
        "INSERT INTO week_goals (id, user_id, week_start, kind, target, updated_at) VALUES ('wg1', 'x1', '2026-12-07', 'workouts', 3, '2026-12-10T00:00:00Z')",
      ),
      env.DB.prepare(
        "INSERT INTO medications (id,user_id,name,kind,updated_at) VALUES ('md1','x1','Vitamina D','suplemento','x')",
      ),
      env.DB.prepare(
        "INSERT INTO medication_logs (id,user_id,medication_id,local_date,taken_at,updated_at) VALUES ('md1_2026-12-10','x1','md1','2026-12-10','x','x')",
      ),
      env.DB.prepare(
        "INSERT INTO wellness (user_id,local_date,mood,mood_note,updated_at) VALUES ('x1','2026-12-10',4,'bien','x')",
      ),
    ]);
    const h = as('x1', exportRoutes);
    const data = await (await h.request('/data.json', { headers: { cookie: 'sid=s_x1' } }, env)).json<any>();
    expect(data.plans.map((r: any) => r.id)).toEqual(['pl1']);
    expect(data.cycle_logs[0]).toMatchObject({ id: 'cy1', flow: 2, symptoms: '["colicos"]', notes: 'nota' });
    expect(data.cycle_logs[0].user_id).toBeUndefined();
    expect(data.practice_logs.map((r: any) => r.id)).toEqual(['pr1']);
    expect(data.medications[0]).toMatchObject({ name: 'Vitamina D', kind: 'suplemento' });
    expect(data.medications[0].user_id).toBeUndefined();
    expect(data.medication_logs[0]).toMatchObject({ medication_id: 'md1', medication_name: 'Vitamina D' });
    expect(data.wellness[0]).toMatchObject({ mood: 4, mood_note: 'bien' });
    expect(data.wellness[0].user_id).toBeUndefined();
    expect(data.goals).toEqual([expect.objectContaining({ id: 'go1', kind: 'weekly', target_value: 3 })]);
    expect(data.goals[0].user_id).toBeUndefined();
    expect(data.week_goals).toEqual([expect.objectContaining({ id: 'wg1', kind: 'workouts', target: 3 })]);
    for (const t of ['plans', 'cycle_logs', 'practice_logs', 'goals', 'week_goals']) {
      expect((await h.request(`/csv/${t}`, { headers: { cookie: 'sid=s_x1' } }, env)).status, t).toBe(200);
    }
  });

  it('la exportación exige sesión', async () => {
    expect((await app.fetch(new Request('http://x/api/export/data.json'), env, {} as any)).status).toBe(401);
  });
});
