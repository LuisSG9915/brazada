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
    env.DB.prepare('INSERT INTO users (id,email,created_at,tz) VALUES (?,?,?,?)').bind(
      u,
      `${u}@x.com`,
      NOW,
      'America/Mexico_City',
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    grantConsent(u),
  ]);
}
const healthSync = (u: string, body: unknown) =>
  SELF.fetch('https://x/api/integrations/health-sync', {
    method: 'POST',
    headers: { cookie: `sid=s_${u}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
/** Sesión guiada de gym 07:30–08:30 CDMX (13:30Z). */
const guided = (id = 'g1', updated_at = T1, extra: Record<string, unknown> = {}): Mutation => ({
  id,
  entity: 'workout',
  op: 'upsert',
  updated_at,
  data: {
    id,
    local_date: '2026-12-09',
    started_at: '2026-12-09T13:30:00.000Z',
    kind: 'gym',
    activity: 'fuerza',
    duration_min: 60,
    rpe: 7,
    source: 'manual',
    avg_hr: null,
    kcal_device: null,
    updated_at,
    ...extra,
  } as any,
});
const watch = (over: Record<string, unknown> = {}) => ({
  date: '2026-12-09',
  source: 'health_connect',
  workouts: [
    {
      external_id: 'hc-1',
      type: 'strength',
      start: '2026-12-09T07:28:00-06:00',
      duration_s: 3720,
      avg_hr: 128,
      max_hr: 165,
      kcal: 410,
      ...over,
    },
  ],
});
const all = (u: string) =>
  env.DB.prepare('SELECT * FROM workouts WHERE user_id = ? ORDER BY source')
    .bind(u)
    .all<any>()
    .then((r) => r.results);

beforeEach(resetDb);

describe('pairWorkouts', () => {
  const r = (id: string, source: string, started_at: string, duration_min: number, kind = 'gym') => ({
    id,
    source,
    started_at,
    duration_min,
    kind,
  });
  it('solape como fracción del más corto', () => {
    expect(
      overlapRatio(r('a', 'manual', '2026-12-09T10:00:00Z', 60), r('b', 'hc', '2026-12-09T10:30:00Z', 60)),
    ).toBeCloseTo(0.5);
    expect(overlapRatio(r('a', 'manual', '2026-12-09T10:00:00Z', 60), r('b', 'hc', '2026-12-09T11:00:00Z', 60))).toBe(
      0,
    );
    // Formatos ISO distintos (Z vs offset) se comparan como instantes.
    expect(
      overlapRatio(r('a', 'manual', '2026-12-09T13:30:00.000Z', 60), r('b', 'hc', '2026-12-09T07:30:00-06:00', 60)),
    ).toBe(1);
  });
  it('no empareja con kind distinto ni con candidatos ambiguos', () => {
    expect(
      pairWorkouts([r('a', 'manual', '2026-12-09T10:00:00Z', 60), r('b', 'hc', '2026-12-09T10:00:00Z', 60, 'swim')]),
    ).toEqual([]);
    expect(
      pairWorkouts([
        r('a', 'manual', '2026-12-09T10:00:00Z', 60),
        r('b', 'hc', '2026-12-09T10:00:00Z', 60),
        r('c', 'hc', '2026-12-09T10:10:00Z', 50),
      ]),
    ).toEqual([]);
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
  await applyMutations(env.DB, 'u1', [
    guided('g1', T1, { started_at: null }),
    guided('g2', T2, { started_at: '2026-12-09T20:00:00.000Z' }),
  ]);
  await healthSync('u1', watch());
  expect((await all('u1')).filter((w) => w.deleted_at == null)).toHaveLength(3);
});

it('guiado y su corrección en el mismo envío, con el reloj ya recibido: gana la corrección y se conserva el pulso', async () => {
  await mkUser('u1');
  await healthSync('u1', watch());
  const r = await applyMutations(env.DB, 'u1', [guided(), guided('g1', T2, { duration_min: 50, notes: 'corregido' })]);
  expect(r.stale).toEqual([]);
  expect((await all('u1')).find((w) => w.id === 'g1')).toMatchObject({
    duration_min: 50,
    notes: 'corregido',
    avg_hr: 128,
    kcal_device: 410,
    updated_at: T2,
  });
});

describe('entreno unido a uno del reloj (watch_id)', () => {
  const later = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const get = async (id: string) =>
    (await env.DB.prepare('SELECT * FROM workouts WHERE id = ?').bind(id).first<any>())!;
  const deviceRow = async () =>
    (await env.DB.prepare("SELECT * FROM workouts WHERE external_id = 'hc-1'").first<any>())!;
  /** Caminata a mano, sin hora ni distancia. */
  const walk = (id: string, updated_at: string, extra: Record<string, unknown> = {}) =>
    guided(id, updated_at, {
      started_at: null,
      kind: 'other',
      activity: 'caminata',
      duration_min: 30,
      rpe: 4,
      ...extra,
    });
  const walkWatch = (over: Record<string, unknown> = {}) =>
    watch({ type: 'walk', duration_s: 1860, distance_m: 2600, moving_s: 1740, ...over });

  it('la persona dice que es el mismo: queda uno, con pulso, hora, distancia y tiempo en movimiento', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const d = await deviceRow();
    await applyMutations(env.DB, 'u1', [walk('m1', T1)]);
    expect((await all('u1')).filter((w) => !w.deleted_at)).toHaveLength(2);
    const r = await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: d.id })]);
    expect(r.applied).toEqual(['m1']);
    expect(await get('m1')).toMatchObject({
      watch_id: d.id,
      avg_hr: 128,
      max_hr: 165,
      kcal_device: 410,
      distance_m: 2600,
      moving_min: 29,
      duration_min: 30,
      rpe: 4,
      updated_at: T2,
    });
    expect(Date.parse((await get('m1')).started_at)).toBe(Date.parse('2026-12-09T13:28:00Z'));
    expect((await get(d.id)).deleted_at).not.toBeNull();
  });

  it('el pulso, las calorías y la distancia que llegan después de unir se copian y el del reloj no reaparece', async () => {
    await mkUser('u1');
    await healthSync(
      'u1',
      walkWatch({ avg_hr: undefined, max_hr: undefined, kcal: undefined, distance_m: undefined, moving_s: undefined }),
    );
    await applyMutations(env.DB, 'u1', [guided('g1', T1, { kind: 'other', activity: 'carrera' })]);
    expect(await get('g1')).toMatchObject({ avg_hr: null, distance_m: null, watch_id: (await deviceRow()).id });
    await healthSync('u1', walkWatch());
    expect(await get('g1')).toMatchObject({
      avg_hr: 128,
      max_hr: 165,
      kcal_device: 410,
      distance_m: 2600,
      moving_min: 29,
      duration_min: 60,
    });
    expect((await deviceRow()).deleted_at).not.toBeNull();
  });

  it('una distancia corregida por el reloj actualiza la copiada, no la escrita', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch({ distance_m: 1000 }));
    await applyMutations(env.DB, 'u1', [guided('g1', T1, { kind: 'other', activity: 'carrera' })]);
    expect((await get('g1')).distance_m).toBe(1000);
    await healthSync('u1', walkWatch());
    expect((await get('g1')).distance_m).toBe(2600);
    await applyMutations(env.DB, 'u1', [
      guided('g1', later(1), { kind: 'other', activity: 'carrera', distance_m: 3000 }),
    ]);
    await healthSync('u1', walkWatch({ distance_m: 2700 }));
    expect((await get('g1')).distance_m).toBe(3000);
  });

  it('las pesas no reciben la distancia del reloj', async () => {
    await mkUser('u1');
    await applyMutations(env.DB, 'u1', [guided()]);
    await healthSync('u1', watch({ distance_m: 700 }));
    expect(await get('g1')).toMatchObject({ avg_hr: 128, distance_m: null });
  });

  it('un teléfono atrasado que manda vacíos no borra lo unido', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: id })]);
    await applyMutations(env.DB, 'u1', [
      walk('m1', later(1), { notes: 'editado', distance_m: null, moving_min: null }),
    ]);
    expect(await get('m1')).toMatchObject({ notes: 'editado', watch_id: id, distance_m: 2600, moving_min: 29 });
  });

  it('un teléfono atrasado que edita la copia del reloj ya unida no la revive', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const d = await deviceRow();
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: d.id })]);
    const { user_id: _u, synced_at: _s, deleted_at: _d, ...data } = d;
    const at = later(2);
    await applyMutations(env.DB, 'u1', [
      { id: d.id, entity: 'workout', op: 'upsert', updated_at: at, data: { ...data, notes: 'vieja', updated_at: at } },
    ]);
    const again = await get(d.id);
    expect(again.deleted_at).not.toBeNull();
    // Nunca retrocede: el teléfono con el reloj adelantado también debe recibir el borrado.
    expect(again.updated_at >= at).toBe(true);
  });

  it('un enlace ajeno, inexistente o a sí mismo se ignora y el entreno se guarda', async () => {
    await mkUser('u1');
    await mkUser('u2');
    await healthSync('u2', walkWatch());
    const other = (await deviceRow()).id;
    const r = await applyMutations(env.DB, 'u1', [
      walk('m1', T1, { watch_id: other }),
      walk('m2', T1, { watch_id: 'nada' }),
      walk('m3', T1, { watch_id: 'm3' }),
    ]);
    expect(r.applied).toEqual(['m1', 'm2', 'm3']);
    for (const id of ['m1', 'm2', 'm3'])
      expect(await get(id)).toMatchObject({ watch_id: null, avg_hr: null, deleted_at: null });
    expect((await get(other)).deleted_at).toBeNull();
  });

  it('dos entrenos para el mismo reloj: vale el primero', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: id }), walk('m2', T1, { watch_id: id })]);
    expect((await get('m1')).watch_id).toBe(id);
    expect(await get('m2')).toMatchObject({ watch_id: null, avg_hr: null, deleted_at: null });
  });

  it('un enlace hecho sin señal que llega tarde se conserva sin pisar la edición más nueva', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { notes: 'nueva' })]);
    const r = await applyMutations(env.DB, 'u1', [walk('m1', T1, { notes: 'vieja', watch_id: id })]);
    expect(r.stale).toHaveLength(1);
    expect(await get('m1')).toMatchObject({ notes: 'nueva', watch_id: id, avg_hr: 128 });
    expect((await get(id)).deleted_at).not.toBeNull();
  });

  it('reenviar lo mismo no toca nada ni pisa lo que la persona corrigió', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: id })]);
    await applyMutations(env.DB, 'u1', [walk('m1', later(1), { watch_id: id, kcal_device: 300 })]);
    expect((await get('m1')).kcal_device).toBe(300);
    const before = await all('u1');
    await healthSync('u1', walkWatch());
    expect(await all('u1')).toEqual(before);
  });

  it('nado: al recibir el tiempo nadando se recalculan las calorías', async () => {
    await mkUser('u1');
    await env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,source,updated_at) VALUES ('b1','u1','2026-12-01',80,'manual',?)",
    )
      .bind(NOW)
      .run();
    await applyMutations(env.DB, 'u1', [
      guided('g1', T1, { kind: 'swim', activity: 'natacion', stroke: 'crol', rpe: 6 }),
    ]);
    expect((await get('g1')).kcal_net).toBeCloseTo(5.5 * 80 * 0.75);
    await healthSync('u1', watch({ type: 'swim_pool', moving_s: 1800 }));
    expect(await get('g1')).toMatchObject({ moving_min: 30 });
    expect((await get('g1')).kcal_net).toBeCloseTo(5.5 * 80 * 0.5);
  });

  it('unido y luego quitado: la reingesta no revive ninguno; al deshacer vuelve con sus datos', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: id })]);
    await applyMutations(env.DB, 'u1', [
      { id: 'm1', entity: 'workout', op: 'delete', updated_at: later(1) } as Mutation,
    ]);
    await healthSync('u1', walkWatch({ avg_hr: 131 }));
    expect((await all('u1')).filter((w) => !w.deleted_at)).toEqual([]);
    await applyMutations(env.DB, 'u1', [walk('m1', later(2), { watch_id: id })]);
    expect((await all('u1')).filter((w) => !w.deleted_at).map((w) => w.id)).toEqual(['m1']);
  });

  it('ya unido, no absorbe otro entreno distinto que caiga en su horario; el mismo desde otra app sí', async () => {
    await mkUser('u1');
    const swim = (external_id: string, start: string, min: number, distance_m: number) => ({
      external_id,
      type: 'swim_pool',
      start,
      duration_s: min * 60,
      distance_m,
    });
    const a = swim('a', '2026-12-09T07:00:00-06:00', 32, 1000),
      b = swim('b', '2026-12-09T07:35:00-06:00', 25, 900);
    const send = (source: string, ...workouts: object[]) => healthSync('u1', { date: '2026-12-09', source, workouts });
    await send('health_connect', a, b);
    const id = (await env.DB.prepare("SELECT id FROM workouts WHERE external_id = 'a'").first<any>()).id;
    await applyMutations(env.DB, 'u1', [
      guided('m1', T1, { started_at: null, kind: 'swim', activity: 'natacion', watch_id: id }),
    ]);
    await send('health_connect', a, b);
    const live = async () =>
      (await all('u1'))
        .filter((w) => !w.deleted_at)
        .map((w) => [w.external_id ?? w.id, w.distance_m])
        .sort();
    expect(await live()).toEqual([
      ['b', 900],
      ['m1', 1000],
    ]);
    await send('otra_app', swim('a2', '2026-12-09T07:01:00-06:00', 31, 1010));
    expect(await live()).toEqual([
      ['b', 900],
      ['m1', 1000],
    ]);
  });

  it('«Otro» unido a una carrera del reloj cuenta como carrera, con sus calorías', async () => {
    await mkUser('u1');
    await env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,source,updated_at) VALUES ('b1','u1','2026-12-01',80,'manual',?)",
    )
      .bind(NOW)
      .run();
    await healthSync('u1', walkWatch({ type: 'run' }));
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { activity: 'otro', watch_id: id })]);
    expect(await get('m1')).toMatchObject({ activity: 'carrera' });
    expect((await get('m1')).kcal_net).toBeCloseTo(6 * 80 * 0.5);
  });

  it('deshacer la unión devuelve los dos como estaban', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: id })]);
    await applyMutations(env.DB, 'u1', [walk('m1', later(1), { watch_id: '', unlink: id })]);
    expect(await get('m1')).toMatchObject({
      avg_hr: null,
      kcal_device: null,
      distance_m: null,
      started_at: null,
      watch_id: '',
    });
    expect((await get(id)).deleted_at).toBeNull();
    await healthSync('u1', walkWatch({ avg_hr: 130 }));
    expect(await get(id)).toMatchObject({ avg_hr: 130, deleted_at: null });
    expect((await get('m1')).avg_hr).toBeNull();
    // Y se pueden volver a unir.
    await applyMutations(env.DB, 'u1', [walk('m1', later(2), { watch_id: id })]);
    expect(await get('m1')).toMatchObject({ watch_id: id, avg_hr: 130 });
  });

  it('si el enlace guardado no es el pedido, el del reloj que se ocultó vuelve a mandarse', async () => {
    await mkUser('u1');
    const old = '2026-01-01T00:00:00.000Z';
    await healthSync('u1', {
      ...walkWatch(),
      workouts: [
        walkWatch().workouts[0],
        { ...walkWatch().workouts[0], external_id: 'hc-2', start: '2026-12-09T18:00:00-06:00' },
      ],
    });
    const id = async (e: string) =>
      (await env.DB.prepare('SELECT id FROM workouts WHERE external_id = ?').bind(e).first<any>()).id;
    const [a, b] = [await id('hc-1'), await id('hc-2')];
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: b })]);
    const age = () => env.DB.prepare('UPDATE workouts SET synced_at = ? WHERE id = ?').bind(old, a).run();
    await age();
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: a })]);
    expect(await get(a)).toMatchObject({ deleted_at: null });
    expect((await get(a)).synced_at).not.toBe(old);
    // Lo mismo si la edición llega tarde, o si el entreno ya se quitó en otro teléfono.
    await age();
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: a })]);
    expect((await get(a)).synced_at).not.toBe(old);
    await applyMutations(env.DB, 'u1', [
      { id: 'm1', entity: 'workout', op: 'delete', data: { watch_id: b }, updated_at: later(1) } as Mutation,
    ]);
    await age();
    await applyMutations(env.DB, 'u1', [walk('m1', T2, { watch_id: a })]);
    expect((await get(a)).synced_at).not.toBe(old);
  });

  it('quitar el propio desde un teléfono que no sabía de la unión conserva el del reloj', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    const del = (m: string, min: number, data: object) =>
      ({ id: m, entity: 'workout', op: 'delete', data, updated_at: later(min) }) as Mutation;
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: id }), del('m1', 1, { watch_id: null })]);
    expect((await get('m1')).deleted_at).not.toBeNull();
    expect((await get(id)).deleted_at).toBeNull();
    // Quien sí lo sabía, o una app anterior que no lo dice, quita la sesión completa.
    for (const [m, data] of [
      ['m2', { watch_id: id }],
      ['m3', {}],
    ] as const) {
      await applyMutations(env.DB, 'u1', [walk(m, later(2), { watch_id: id }), del(m, 3, data)]);
      expect((await get(id)).deleted_at).not.toBeNull();
      await env.DB.prepare('UPDATE workouts SET deleted_at = NULL WHERE id = ?').bind(id).run();
    }
  });

  it('un reintento termina la unión que se quedó a medias', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T1)]);
    await env.DB.prepare("UPDATE workouts SET watch_id = ? WHERE id = 'm1'").bind(id).run();
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: id })]);
    expect((await get(id)).deleted_at).not.toBeNull();
    expect((await get('m1')).avg_hr).toBe(128);
  });

  it('deshacer una unión con hora propia no se vuelve a unir solo', async () => {
    await mkUser('u1');
    await healthSync('u1', watch({ start: '2026-12-09T08:10:00-06:00' }));
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [guided()]);
    await applyMutations(env.DB, 'u1', [
      guided('g1', later(1), { watch_id: id }),
      guided('g1', later(2), { watch_id: '', unlink: id, started_at: '2026-12-09T14:05:00.000Z' }),
    ]);
    await healthSync('u1', watch({ start: '2026-12-09T08:10:00-06:00', avg_hr: 131 }));
    expect((await get(id)).deleted_at).toBeNull();
    expect(await get('g1')).toMatchObject({ watch_id: '', avg_hr: null });
  });

  it('un «deshacer» solo separa la unión que nombra', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: id })]);
    await applyMutations(env.DB, 'u1', [walk('m1', later(1), { watch_id: '', notes: 'nota' })]);
    expect(await get('m1')).toMatchObject({ watch_id: id, notes: 'nota', avg_hr: 128 });
    await applyMutations(env.DB, 'u1', [walk('m1', later(2), { watch_id: '', unlink: 'otro' })]);
    expect((await get('m1')).watch_id).toBe(id);
  });

  it('un «deshacer» que llega tarde también separa, sin pisar lo más nuevo', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch());
    const id = (await deviceRow()).id;
    await applyMutations(env.DB, 'u1', [walk('m1', later(3), { notes: 'nueva' })]);
    await applyMutations(env.DB, 'u1', [
      walk('m1', later(1), { watch_id: id }),
      walk('m1', later(2), { watch_id: '', unlink: id }),
    ]);
    expect(await get('m1')).toMatchObject({
      notes: 'nueva',
      watch_id: '',
      avg_hr: null,
      distance_m: null,
      started_at: null,
    });
    expect((await get(id)).deleted_at).toBeNull();
  });

  it('si la persona quitó los dos en el mismo envío, ninguno reaparece', async () => {
    await mkUser('u1');
    await healthSync('u1', watch());
    const id = (await deviceRow()).id;
    const del = (m: string, at: string, data: object = {}) =>
      ({ id: m, entity: 'workout', op: 'delete', data, updated_at: at }) as Mutation;
    await applyMutations(env.DB, 'u1', [guided(), del('g1', T2, { watch_id: null }), del(id, T2, { watch_id: null })]);
    expect((await all('u1')).filter((w) => !w.deleted_at)).toEqual([]);
  });

  it('después de unir, la persona puede cambiar la actividad y borrar la nota', async () => {
    await mkUser('u1');
    await healthSync('u1', walkWatch({ type: 'run' }));
    const id = (await deviceRow()).id;
    await env.DB.prepare("UPDATE workouts SET notes = 'del reloj' WHERE id = ?").bind(id).run();
    await applyMutations(env.DB, 'u1', [walk('m1', T1, { watch_id: id, activity: 'otro' })]);
    expect(await get('m1')).toMatchObject({ activity: 'carrera', notes: 'del reloj' });
    await applyMutations(env.DB, 'u1', [walk('m1', later(1), { watch_id: id, activity: 'otro', notes: null })]);
    expect(await get('m1')).toMatchObject({ activity: 'otro', notes: null });
  });
});
