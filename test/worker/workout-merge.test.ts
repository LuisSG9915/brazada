import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, describe } from 'vitest';
import { resetDb, grantConsent } from './helpers';
import { applyMutations } from '../../src/worker/sync/apply';
import { overlapRatio, pairWorkouts } from '../../src/worker/workouts/merge';
import type { Mutation } from '../../src/shared/entities';

const NOW = '2026-12-09T12:00:00Z';
const T1 = '2026-12-09T15:00:00.000Z';
const T2 = '2026-12-09T16:00:00.000Z';

async function mkUser(u: string) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,tz) VALUES (?,?,?,?)').bind(u, `${u}@x.com`, NOW, 'America/Mexico_City'),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${u}`, u),
    grantConsent(u),
  ]);
}
const healthSync = (u: string, body: unknown) => SELF.fetch('https://x/api/integrations/health-sync', {
  method: 'POST', headers: { cookie: `sid=s_${u}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
});
/** Sesión guiada de gym 07:30–08:30 CDMX (13:30Z). */
const guided = (id = 'g1', updated_at = T1, extra: Record<string, unknown> = {}): Mutation => ({
  id, entity: 'workout', op: 'upsert', updated_at,
  data: {
    id, local_date: '2026-12-09', started_at: '2026-12-09T13:30:00.000Z', kind: 'gym', activity: 'fuerza',
    duration_min: 60, rpe: 7, source: 'manual', avg_hr: null, kcal_device: null, updated_at, ...extra,
  } as any,
});
const watch = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-09', source: 'health_connect',
  workouts: [{ external_id: 'hc-1', type: 'strength', start: '2026-12-09T07:28:00-06:00', duration_s: 3720, avg_hr: 128, max_hr: 165, kcal: 410, ...over }],
});
const all = (u: string) => env.DB.prepare('SELECT * FROM workouts WHERE user_id = ? ORDER BY source').bind(u).all<any>().then((r) => r.results);

beforeEach(resetDb);

describe('pairWorkouts', () => {
  const r = (id: string, source: string, started_at: string, duration_min: number, kind = 'gym') => ({ id, source, started_at, duration_min, kind });
  it('solape como fracción del más corto', () => {
    expect(overlapRatio(r('a', 'manual', '2026-12-09T10:00:00Z', 60), r('b', 'hc', '2026-12-09T10:30:00Z', 60))).toBeCloseTo(0.5);
    expect(overlapRatio(r('a', 'manual', '2026-12-09T10:00:00Z', 60), r('b', 'hc', '2026-12-09T11:00:00Z', 60))).toBe(0);
    // Formatos ISO distintos (Z vs offset) se comparan como instantes.
    expect(overlapRatio(r('a', 'manual', '2026-12-09T13:30:00.000Z', 60), r('b', 'hc', '2026-12-09T07:30:00-06:00', 60))).toBe(1);
  });
  it('no empareja con kind distinto ni con candidatos ambiguos', () => {
    expect(pairWorkouts([r('a', 'manual', '2026-12-09T10:00:00Z', 60), r('b', 'hc', '2026-12-09T10:00:00Z', 60, 'swim')])).toEqual([]);
    expect(pairWorkouts([
      r('a', 'manual', '2026-12-09T10:00:00Z', 60),
      r('b', 'hc', '2026-12-09T10:00:00Z', 60),
      r('c', 'hc', '2026-12-09T10:10:00Z', 50),
    ])).toEqual([]);
  });
});

it('reloj llega después del guiado: se fusiona en el guiado y el del reloj queda borrado; reingesta es no-op', async () => {
  await mkUser('u1');
  expect((await applyMutations(env.DB, 'u1', [guided()])).applied).toEqual(['g1']);
  expect((await healthSync('u1', watch())).status).toBe(200);
  let rows = await all('u1');
  const g = rows.find((w) => w.id === 'g1');
  const d = rows.find((w) => w.source === 'health_connect');
  expect(g).toMatchObject({ avg_hr: 128, max_hr: 165, kcal_device: 410, duration_min: 60, rpe: 7, deleted_at: null });
  expect(g.load_srpe).toBe(420);
  expect(d.deleted_at).not.toBeNull();

  expect((await healthSync('u1', watch())).status).toBe(200);
  rows = await all('u1');
  expect(rows.filter((w) => w.deleted_at == null).map((w) => w.id)).toEqual(['g1']);
});

it('guiado llega después del reloj: el sync lo fusiona igual', async () => {
  await mkUser('u1');
  await healthSync('u1', watch());
  await applyMutations(env.DB, 'u1', [guided()]);
  const rows = await all('u1');
  expect(rows.filter((w) => w.deleted_at == null).map((w) => w.id)).toEqual(['g1']);
  expect(rows.find((w) => w.id === 'g1')).toMatchObject({ avg_hr: 128, kcal_device: 410 });
});

it('una edición posterior del cliente con métricas en null no borra lo fusionado', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [guided()]);
  await healthSync('u1', watch());
  const later = new Date(Date.now() + 60_000).toISOString();
  await applyMutations(env.DB, 'u1', [guided('g1', later, { rpe: 8, notes: 'pesado' })]);
  const g = (await all('u1')).find((w) => w.id === 'g1');
  expect(g).toMatchObject({ rpe: 8, notes: 'pesado', avg_hr: 128, kcal_device: 410 });
});

it('sin started_at o sin solape no se fusiona', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [guided('g1', T1, { started_at: null }), guided('g2', T2, { started_at: '2026-12-09T20:00:00.000Z' })]);
  await healthSync('u1', watch());
  expect((await all('u1')).filter((w) => w.deleted_at == null)).toHaveLength(3);
});

it('guiado y su corrección en el mismo envío, con el reloj ya recibido: gana la corrección y se conserva el pulso', async () => {
  await mkUser('u1');
  await healthSync('u1', watch());
  const r = await applyMutations(env.DB, 'u1', [guided(), guided('g1', T2, { duration_min: 50, notes: 'corregido' })]);
  expect(r.stale).toEqual([]);
  expect((await all('u1')).find((w) => w.id === 'g1')).toMatchObject({ duration_min: 50, notes: 'corregido', avg_hr: 128, kcal_device: 410, updated_at: T2 });
});

