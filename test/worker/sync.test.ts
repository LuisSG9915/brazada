import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { resetDb, grantConsent } from './helpers';
import { applyMutations, changesSince } from '../../src/worker/sync/apply';
import type { Mutation } from '../../src/shared/entities';

const NOW = '2026-12-09T12:00:00Z';
const T1 = '2026-12-09T10:00:00.000Z';
const T2 = '2026-12-09T11:00:00.000Z';
const TORTILLA = 'usda_2707823';

async function mkUser(userId: string, tz = 'America/Mexico_City') {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,tz,created_at) VALUES (?,?,?,?)').bind(
      userId,
      `${userId}@x.com`,
      tz,
      NOW,
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
    grantConsent(userId),
  ]);
  return { cookie: `sid=s_${userId}`, 'content-type': 'application/json' };
}
const post = (h: Record<string, string>, body: unknown) =>
  SELF.fetch('https://x/api/sync', { method: 'POST', headers: h, body: JSON.stringify(body) });

const meal = (id: string, updated_at = T1, extra: Record<string, unknown> = {}): Mutation => ({
  id,
  entity: 'meal',
  op: 'upsert',
  updated_at,
  data: { id, eaten_at: '2026-12-09T18:00:00Z', slot: 'comida', input_mode: 'manual', updated_at, ...extra } as any,
});
const mealItem = (id: string, meal_id: string, extra: Record<string, unknown> = {}, updated_at = T1): Mutation => ({
  id,
  entity: 'meal_item',
  op: 'upsert',
  updated_at,
  data: {
    id,
    meal_id,
    food_id: TORTILLA,
    grams: 60,
    kcal: 0,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
    updated_at,
    ...extra,
  } as any,
});
const row = <T = any>(sql: string, ...p: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...p)
    .first<T>();

beforeEach(resetDb);

it('meal con eaten_at 2026-12-10T05:30Z queda en local_date 2026-12-09', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [meal('m1', T1, { eaten_at: '2026-12-10T05:30:00Z' })]);
  expect(r.applied).toEqual(['m1']);
  expect((await row('SELECT local_date FROM meals WHERE id=?', 'm1')).local_date).toBe('2026-12-09');
});

it('misma mutación dos veces → una sola fila, ambas en applied', async () => {
  await mkUser('u1');
  const m = meal('m1');
  const a = await applyMutations(env.DB, 'u1', [m]);
  const b = await applyMutations(env.DB, 'u1', [m]);
  expect(a.applied).toEqual(['m1']);
  expect(b.applied).toEqual(['m1']);
  expect((await row('SELECT count(*) n FROM meals')).n).toBe(1);
});

it('updated_at más viejo no pisa', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1', T2, { slot: 'cena' })]);
  const r = await applyMutations(env.DB, 'u1', [meal('m1', T1, { slot: 'desayuno' })]);
  expect(r.applied).toEqual(['m1']);
  const m = await row('SELECT slot, updated_at FROM meals WHERE id=?', 'm1');
  expect(m.slot).toBe('cena');
  expect(m.updated_at).toBe(T2);
});

it('id de otro usuario → rejected id_ajeno, fila intacta', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await applyMutations(env.DB, 'u1', [meal('m1', T1, { slot: 'cena' })]);
  const r = await applyMutations(env.DB, 'u2', [meal('m1', T2, { slot: 'desayuno' })]);
  expect(r.rejected).toEqual([{ id: 'm1', reason: 'id_ajeno' }]);
  const m = await row('SELECT user_id, slot FROM meals WHERE id=?', 'm1');
  expect(m).toMatchObject({ user_id: 'u1', slot: 'cena' });
});

it('meal_item con meal_id ajeno → rejected padre_ajeno', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await applyMutations(env.DB, 'u1', [meal('m1')]);
  const r = await applyMutations(env.DB, 'u2', [mealItem('i1', 'm1')]);
  expect(r.rejected).toEqual([{ id: 'i1', reason: 'padre_ajeno' }]);
  expect((await row('SELECT count(*) n FROM meal_items')).n).toBe(0);
});

it('meal_item con meal_id inexistente → rejected padre_inexistente', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [mealItem('i1', 'nope')]);
  expect(r.rejected).toEqual([{ id: 'i1', reason: 'padre_inexistente' }]);
});

it('meal_item: kcal enviado 9999 se ignora; se guarda 130.8 para 60 g de tortilla', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1', { kcal: 9999 })]);
  expect(r.rejected).toEqual([]);
  expect(r.applied).toEqual(['m1', 'i1']);
  expect((await row('SELECT kcal FROM meal_items WHERE id=?', 'i1')).kcal).toBe(130.8);
});

it('meal_item con alimento inexistente o ajeno → alimento_inexistente', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await env.DB.prepare(
    "INSERT INTO foods (id,owner_user_id,source,name_es,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES ('f_u2','u2','user','Privado',100,1,1,1,?)",
  )
    .bind(NOW)
    .run();
  const r = await applyMutations(env.DB, 'u1', [
    meal('m1'),
    mealItem('i1', 'm1', { food_id: 'nope' }),
    mealItem('i2', 'm1', { food_id: 'f_u2' }),
  ]);
  expect(r.rejected).toEqual([
    { id: 'i1', reason: 'alimento_inexistente' },
    { id: 'i2', reason: 'alimento_inexistente' },
  ]);
});

it('meal_item con recipe_id usa los nutrientes de la receta del usuario', async () => {
  await mkUser('u1');
  const recipe: Mutation = {
    id: 'r1',
    entity: 'recipe',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'r1', name: 'Tortillas', yield_g: 200, updated_at: T1 } as any,
  };
  const ri: Mutation = {
    id: 'ri1',
    entity: 'recipe_item',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'ri1', recipe_id: 'r1', food_id: TORTILLA, grams: 200, updated_at: T1 } as any,
  };
  const item = mealItem('i1', 'm1', { food_id: null, recipe_id: 'r1', grams: 100, kcal: 9999 });
  const r = await applyMutations(env.DB, 'u1', [recipe, ri, meal('m1'), item]);
  expect(r.rejected).toEqual([]);
  // 200 g de tortilla (218/100 g) en 200 g cocinados → 218 kcal/100 g
  expect((await row('SELECT kcal FROM meal_items WHERE id=?', 'i1')).kcal).toBe(218);
});

it('workout: load_srpe 312 y kcal_net calculado con último body_metric', async () => {
  await mkUser('u1');
  const bm = (id: string, local_date: string, w: number): Mutation => ({
    id,
    entity: 'body_metric',
    op: 'upsert',
    updated_at: T1,
    data: { id, local_date, weight_kg: w, updated_at: T1 } as any,
  });
  const wo: Mutation = {
    id: 'w1',
    entity: 'workout',
    op: 'upsert',
    updated_at: T1,
    data: {
      id: 'w1',
      local_date: '2026-12-09',
      kind: 'swim',
      duration_min: 52,
      rpe: 6,
      load_srpe: 1,
      kcal_net: 1,
      updated_at: T1,
    } as any,
  };
  const r = await applyMutations(env.DB, 'u1', [
    bm('b1', '2026-12-01', 80),
    bm('b2', '2026-12-08', 70),
    bm('b3', '2026-12-20', 60),
    wo,
  ]);
  expect(r.rejected).toEqual([]);
  const w = await row('SELECT load_srpe, kcal_net FROM workouts WHERE id=?', 'w1');
  expect(w.load_srpe).toBe(312);
  // (6.5-1) * 70 kg * (52*0.75/60 h)
  expect(w.kcal_net).toBeCloseTo(250.25, 2);
});

it('workout sin body_metric previo: kcal_net null', async () => {
  await mkUser('u1');
  const wo: Mutation = {
    id: 'w1',
    entity: 'workout',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'w1', local_date: '2026-12-09', kind: 'gym', duration_min: 40, rpe: 7, updated_at: T1 } as any,
  };
  await applyMutations(env.DB, 'u1', [wo]);
  expect(await row('SELECT kcal_net, load_srpe FROM workouts WHERE id=?', 'w1')).toEqual({
    kcal_net: null,
    load_srpe: 280,
  });
});

it('gym_set con ejercicio inexistente → ejercicio_inexistente', async () => {
  await mkUser('u1');
  const wo: Mutation = {
    id: 'w1',
    entity: 'workout',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'w1', local_date: '2026-12-09', kind: 'gym', duration_min: 40, updated_at: T1 } as any,
  };
  const gs: Mutation = {
    id: 'g1',
    entity: 'gym_set',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'g1', workout_id: 'w1', ord: 1, exercise_id: 'nope', reps: 8, updated_at: T1 } as any,
  };
  const r = await applyMutations(env.DB, 'u1', [wo, gs]);
  expect(r.rejected).toEqual([{ id: 'g1', reason: 'ejercicio_inexistente' }]);
});

it('gym_set guarda bloque y segundos, los devuelve y un cliente viejo no los borra', async () => {
  await mkUser('u1');
  const wo: Mutation = {
    id: 'w1',
    entity: 'workout',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'w1', local_date: '2026-12-09', kind: 'gym', duration_min: 40, updated_at: T1 } as any,
  };
  const gs = (updated_at: string, extra: Record<string, unknown>): Mutation => ({
    id: 'g1',
    entity: 'gym_set',
    op: 'upsert',
    updated_at,
    data: {
      id: 'g1',
      workout_id: 'w1',
      ord: 1,
      exercise_id: 'fx_Rope_Jumping',
      reps: null,
      weight_kg: null,
      rir: null,
      updated_at,
      ...extra,
    } as any,
  });
  const saved = () => row('SELECT block, duration_s, rounds, ord FROM gym_sets WHERE id=?', 'g1');
  expect(
    (await applyMutations(env.DB, 'u1', [wo, gs(T1, { block: 'cardio', duration_s: 30, rounds: 8 })])).rejected,
  ).toEqual([]);
  expect(await saved()).toEqual({ block: 'cardio', duration_s: 30, rounds: 8, ord: 1 });
  const { changes } = await changesSince(env.DB, 'u1', null);
  expect(JSON.stringify(changes)).toContain('"duration_s":30');
  await applyMutations(env.DB, 'u1', [gs(T2, { ord: 2 })]);
  expect(await saved()).toEqual({ block: 'cardio', duration_s: 30, rounds: 8, ord: 2 });
});

it('wellness: hooper calculado y clave por local_date', async () => {
  await mkUser('u1');
  const wl: Mutation = {
    id: '2026-12-09',
    entity: 'wellness',
    op: 'upsert',
    updated_at: T1,
    data: {
      local_date: '2026-12-09',
      sleep_quality: 5,
      fatigue: 4,
      stress: 3,
      soreness: 2,
      hooper: 99,
      updated_at: T1,
    } as any,
  };
  const r = await applyMutations(env.DB, 'u1', [wl]);
  expect(r.applied).toEqual(['2026-12-09']);
  expect((await row('SELECT hooper FROM wellness WHERE user_id=? AND local_date=?', 'u1', '2026-12-09')).hooper).toBe(
    14,
  );
  // segunda escritura más nueva actualiza la misma fila
  const r2 = await applyMutations(env.DB, 'u1', [
    { ...wl, updated_at: T2, data: { ...wl.data, fatigue: 7, updated_at: T2 } as any },
  ]);
  expect(r2.applied).toEqual(['2026-12-09']);
  expect(await row('SELECT count(*) n, max(hooper) h FROM wellness')).toEqual({ n: 1, h: 17 });
});

it('wellness con id distinto de data.local_date → datos_invalidos', async () => {
  await mkUser('u1');
  const wl: Mutation = {
    id: '2026-12-08',
    entity: 'wellness',
    op: 'upsert',
    updated_at: T1,
    data: { local_date: '2026-12-09', updated_at: T1 } as any,
  };
  const r = await applyMutations(env.DB, 'u1', [wl]);
  expect(r.rejected).toEqual([{ id: '2026-12-08', reason: 'datos_invalidos' }]);
});

it('profile: upsert de la fila única del usuario', async () => {
  await mkUser('u1');
  const pf = (updated_at: string, height_cm: number): Mutation => ({
    id: 'profile',
    entity: 'profile',
    op: 'upsert',
    updated_at,
    data: { sex: 'M', height_cm, goal: 'mantener', updated_at } as any,
  });
  expect((await applyMutations(env.DB, 'u1', [pf(T1, 180)])).applied).toEqual(['profile']);
  expect((await applyMutations(env.DB, 'u1', [pf(T2, 181)])).applied).toEqual(['profile']);
  const rows = await env.DB.prepare('SELECT height_cm, protein_g_per_kg, pool_length_m FROM profiles').all<any>();
  expect(rows.results).toEqual([{ height_cm: 181, protein_g_per_kg: 1.8, pool_length_m: 25 }]);
});

it('delete pone deleted_at y updated_at; delete de id inexistente cuenta como applied', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1')]);
  const r = await applyMutations(env.DB, 'u1', [
    { id: 'm1', entity: 'meal', op: 'delete', data: {} as any, updated_at: T2 },
    { id: 'nada', entity: 'meal', op: 'delete', data: {} as any, updated_at: T2 },
  ]);
  expect(r.applied).toEqual(['m1', 'nada']);
  expect(await row('SELECT deleted_at, updated_at FROM meals WHERE id=?', 'm1')).toMatchObject({ updated_at: T2 });
  expect((await row('SELECT deleted_at FROM meals WHERE id=?', 'm1')).deleted_at).not.toBeNull();
});

it('datos inválidos y entidad desconocida se rechazan', async () => {
  await mkUser('u1');
  const bad = meal('m1', T1, { slot: 'merienda' });
  const unk = { id: 'x', entity: 'cosa', op: 'upsert', data: {}, updated_at: T1 } as unknown as Mutation;
  const r = await applyMutations(env.DB, 'u1', [bad, unk]);
  expect(r.rejected).toEqual([
    { id: 'm1', reason: 'datos_invalidos' },
    { id: 'x', reason: 'entidad_desconocida' },
  ]);
});

it('changesSince devuelve solo lo del usuario y avanza el cursor', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1')]);
  await applyMutations(env.DB, 'u2', [meal('m2')]);
  const a = await changesSince(env.DB, 'u1', null);
  expect(a.changes.map((c) => c.entity)).toEqual(['meal', 'meal_item']);
  expect(a.changes[0].data).toMatchObject({ id: 'm1', local_date: '2026-12-09' });
  expect(a.changes[0].data).not.toHaveProperty('user_id');
  expect(a.changes[0].data).not.toHaveProperty('synced_at');
  expect(a.cursor > '2026-12-09T12:00:00Z').toBe(true);
  // el cursor es inclusivo: solo se reenvían las filas del límite, nada más nuevo
  const b = await changesSince(env.DB, 'u1', a.cursor);
  expect(b.cursor).toBe(a.cursor);
  expect(b.changes.length).toBeLessThanOrEqual(a.changes.length);
  const c = await changesSince(env.DB, 'u1', '9999-01-01T00:00:00.000Z');
  expect(c.changes).toEqual([]);
});

it('changesSince es inclusivo: una escritura en el mismo ms que el cursor no se pierde', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1')]);
  const a = await changesSince(env.DB, 'u1', null);
  await applyMutations(env.DB, 'u1', [meal('m2')]);
  await env.DB.prepare("UPDATE meals SET synced_at = ? WHERE id = 'm2'").bind(a.cursor).run();
  const b = await changesSince(env.DB, 'u1', a.cursor);
  expect(b.changes.map((x) => (x.data as any).id)).toContain('m2');
});

it('changesSince devuelve una edición offline con updated_at del cliente anterior al cursor', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1', T2)]);
  const a = await changesSince(env.DB, 'u1', null);
  await new Promise((r) => setTimeout(r, 5));
  await applyMutations(env.DB, 'u1', [meal('m2', '2020-01-01T00:00:00.000Z')]);
  const b = await changesSince(env.DB, 'u1', a.cursor);
  expect(b.changes.map((c) => (c.data as any).id)).toContain('m2');
  expect(b.cursor > a.cursor).toBe(true);
});

it('POST /api/sync aplica y devuelve cambios; 201 mutaciones → 413', async () => {
  const h = await mkUser('u1');
  const res = await post(h, { cursor: null, mutations: [meal('m1')] });
  expect(res.status).toBe(200);
  const body = await res.json<any>();
  expect(body.applied).toEqual(['m1']);
  expect(body.rejected).toEqual([]);
  expect(body.changes).toHaveLength(1);
  expect(typeof body.cursor).toBe('string');

  const many = Array.from({ length: 201 }, (_, i) => meal(`m${i}`));
  expect((await post(h, { cursor: null, mutations: many })).status).toBe(413);
  const badCursor = await post(h, { cursor: 'no-es-fecha', mutations: [] });
  expect(badCursor.status).toBe(400);
  expect(await badCursor.json()).toEqual({ error: 'peticion_invalida' });
  expect(
    (
      await SELF.fetch('https://x/api/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
  ).toBe(401);
});

// --- Fix round 1 ---
import { upsertRow } from '../../src/worker/sync/apply';

it('upsertRow no transfiere una fila de otro usuario aunque se salte la lectura previa', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await applyMutations(env.DB, 'u2', [meal('m1', T1, { slot: 'cena' })]);
  await expect(
    upsertRow(env.DB, 'u1', 'meal', { ...meal('m1', T2, { slot: 'desayuno' }).data, local_date: '2026-12-09' }),
  ).rejects.toThrow('id_ajeno');
  expect(await row('SELECT user_id, slot, updated_at FROM meals WHERE id=?', 'm1')).toEqual({
    user_id: 'u2',
    slot: 'cena',
    updated_at: T1,
  });
});

it('upsertRow no pisa una fila más nueva aunque se salte la lectura previa', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1', T2, { slot: 'cena' })]);
  await upsertRow(env.DB, 'u1', 'meal', { ...meal('m1', T1, { slot: 'desayuno' }).data, local_date: '2026-12-09' });
  expect(await row('SELECT slot, updated_at FROM meals WHERE id=?', 'm1')).toEqual({ slot: 'cena', updated_at: T2 });
});

it('delete no actúa sobre fila más nueva ni ajena (guarda en SQL)', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await applyMutations(env.DB, 'u1', [meal('m1', T2)]);
  await applyMutations(env.DB, 'u1', [{ id: 'm1', entity: 'meal', op: 'delete', data: {}, updated_at: T1 }]);
  await applyMutations(env.DB, 'u2', [
    { id: 'm1', entity: 'meal', op: 'delete', data: {}, updated_at: '2030-01-01T00:00:00.000Z' },
  ]);
  expect(await row('SELECT deleted_at, updated_at FROM meals WHERE id=?', 'm1')).toEqual({
    deleted_at: null,
    updated_at: T2,
  });
});

it('synced_at lo fija SQL por escritura: dentro de un lote no es una sola marca', async () => {
  await mkUser('u1');
  const muts = Array.from({ length: 80 }, (_, i) => meal(`m${String(i).padStart(2, '0')}`));
  await applyMutations(env.DB, 'u1', muts);
  const r = await row('SELECT count(DISTINCT synced_at) n, min(synced_at) lo, max(synced_at) hi FROM meals');
  expect(r.n).toBeGreaterThan(1);
  expect(r.lo).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  expect(r.hi >= r.lo).toBe(true);
});

it('grams fuera de 1–2000 se rechaza; 1 y 2000 se aceptan', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    meal('m1'),
    mealItem('i0', 'm1', { grams: 0 }),
    mealItem('i1', 'm1', { grams: 1 }),
    mealItem('i2', 'm1', { grams: 2000 }),
    mealItem('i3', 'm1', { grams: 2001 }),
  ]);
  expect(r.applied).toEqual(['m1', 'i1', 'i2']);
  expect(r.rejected).toEqual([
    { id: 'i0', reason: 'datos_invalidos' },
    { id: 'i3', reason: 'datos_invalidos' },
  ]);
});

it('wellness acepta hora de dormir y despertar HH:MM; rechaza horas imposibles', async () => {
  await mkUser('u1');
  const T = '2026-12-09T13:00:00.000Z';
  const ok = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T,
      data: { local_date: '2026-12-09', bed_time: '23:30', wake_time: '06:45', sleep_h: 7.25, updated_at: T },
    },
  ] as any);
  expect(ok.rejected).toEqual([]);
  const row = await env.DB.prepare("SELECT bed_time, wake_time, sleep_h FROM wellness WHERE user_id='u1'").first<any>();
  expect(row).toEqual({ bed_time: '23:30', wake_time: '06:45', sleep_h: 7.25 });
  const bad = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-08',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T,
      data: { local_date: '2026-12-08', bed_time: '25:00', updated_at: T },
    },
  ] as any);
  expect(bad.rejected).toEqual([{ id: '2026-12-08', reason: 'datos_invalidos' }]);
});

it('wellness sincroniza las 6 columnas de fases de sueño en D1 y las devuelve en changesSince', async () => {
  await mkUser('u1');
  const stages = JSON.stringify([
    ['light', '2026-12-09T06:00:00Z', '2026-12-09T07:10:00Z'],
    ['deep', '2026-12-09T07:10:00Z', '2026-12-09T08:00:00Z'],
    ['rem', '2026-12-09T08:00:00Z', '2026-12-09T09:15:00Z'],
    ['awake', '2026-12-09T09:15:00Z', '2026-12-09T09:25:00Z'],
  ]);
  const wl: Mutation = {
    id: '2026-12-09',
    entity: 'wellness',
    op: 'upsert',
    updated_at: T1,
    data: {
      local_date: '2026-12-09',
      sleep_h: 7.5,
      deep_min: 50,
      rem_min: 75,
      light_min: 70,
      awake_min: 10,
      awakenings: 2,
      sleep_stages: stages,
      updated_at: T1,
    },
  };
  const r = await applyMutations(env.DB, 'u1', [wl]);
  expect(r.rejected).toEqual([]);
  expect(r.applied).toEqual(['2026-12-09']);
  expect(
    await row(
      'SELECT deep_min, rem_min, light_min, awake_min, awakenings, sleep_stages FROM wellness WHERE user_id=? AND local_date=?',
      'u1',
      '2026-12-09',
    ),
  ).toEqual({ deep_min: 50, rem_min: 75, light_min: 70, awake_min: 10, awakenings: 2, sleep_stages: stages });

  const pull = await changesSince(env.DB, 'u1', null);
  expect(pull.changes).toHaveLength(1);
  expect(pull.changes[0].data).toMatchObject({
    local_date: '2026-12-09',
    deep_min: 50,
    rem_min: 75,
    light_min: 70,
    awake_min: 10,
    awakenings: 2,
    sleep_stages: stages,
  });

  // Valores fuera de rango o JSON inválido en fases de sueño → datos_invalidos
  const bad = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-08',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-08', deep_min: 1441, updated_at: T1 },
    },
    {
      id: '2026-12-07',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-07', awakenings: 201, updated_at: T1 },
    },
    {
      id: '2026-12-06',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-06', sleep_stages: '{invalido', updated_at: T1 },
    },
  ]);
  expect(bad.rejected).toEqual([
    { id: '2026-12-08', reason: 'datos_invalidos' },
    { id: '2026-12-07', reason: 'datos_invalidos' },
    { id: '2026-12-06', reason: 'datos_invalidos' },
  ]);
});

it('fechas imposibles e ISO inválidos se rechazan limpiamente sin HTTP 500', async () => {
  const h = await mkUser('u1');
  const res = await post(h, {
    cursor: null,
    mutations: [
      meal('m_bad_iso', T1, { eaten_at: '2026-99-99T99:99:99Z' }),
      meal('m_bad_cal', T1, { eaten_at: '2026-02-31T12:00:00Z' }),
      meal('m_bad_upd', '2026-12-09Tbasura'),
      {
        id: '2026-02-31',
        entity: 'wellness',
        op: 'upsert',
        updated_at: T1,
        data: { local_date: '2026-02-31', updated_at: T1 },
      },
      {
        id: 'w_bad_date',
        entity: 'water_log',
        op: 'upsert',
        updated_at: T1,
        data: { id: 'w_bad_date', local_date: '2026-02-31', ml: 250, logged_at: T1, updated_at: T1 },
      },
    ],
  });
  expect(res.status).toBe(200);
  const body = await res.json<any>();
  expect(body.applied).toEqual([]);
  expect(body.rejected).toEqual([
    { id: 'm_bad_iso', reason: 'datos_invalidos' },
    { id: 'm_bad_cal', reason: 'datos_invalidos' },
    { id: 'm_bad_upd', reason: 'datos_invalidos' },
    { id: '2026-02-31', reason: 'datos_invalidos' },
    { id: 'w_bad_date', reason: 'datos_invalidos' },
  ]);
});

it('meal_item impone XOR entre food_id y recipe_id', async () => {
  await mkUser('u1');
  const recipe: Mutation = {
    id: 'r1',
    entity: 'recipe',
    op: 'upsert',
    updated_at: T1,
    data: { id: 'r1', name: 'Sopa', yield_g: 300, updated_at: T1 },
  };
  const r = await applyMutations(env.DB, 'u1', [
    recipe,
    meal('m1'),
    mealItem('i_both', 'm1', { food_id: TORTILLA, recipe_id: 'r1' }),
    mealItem('i_none', 'm1', { food_id: null, recipe_id: null }),
  ]);
  expect(r.applied).toEqual(['r1', 'm1']);
  expect(r.rejected).toEqual([
    { id: 'i_both', reason: 'datos_invalidos' },
    { id: 'i_none', reason: 'datos_invalidos' },
  ]);
});

it('rechaza cotas numéricas imposibles en water_log, workout, body_metric y profile', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    {
      id: 'wl_neg',
      entity: 'water_log',
      op: 'upsert',
      updated_at: T1,
      data: { id: 'wl_neg', local_date: '2026-12-09', ml: 0, logged_at: T1, updated_at: T1 },
    },
    {
      id: 'wo_zero',
      entity: 'workout',
      op: 'upsert',
      updated_at: T1,
      data: { id: 'wo_zero', local_date: '2026-12-09', kind: 'swim', duration_min: 0, updated_at: T1 },
    },
    {
      id: 'bm_neg',
      entity: 'body_metric',
      op: 'upsert',
      updated_at: T1,
      data: { id: 'bm_neg', local_date: '2026-12-09', weight_kg: -5, updated_at: T1 },
    },
    { id: 'profile', entity: 'profile', op: 'upsert', updated_at: T1, data: { pool_length_m: 0, updated_at: T1 } },
  ]);
  expect(r.applied).toEqual([]);
  expect(r.rejected).toEqual([
    { id: 'wl_neg', reason: 'datos_invalidos' },
    { id: 'wo_zero', reason: 'datos_invalidos' },
    { id: 'bm_neg', reason: 'datos_invalidos' },
    { id: 'profile', reason: 'datos_invalidos' },
  ]);
});

it('wellness con campos null (p. ej. QuickLog offline) preserva sueño y vitales existentes en D1', async () => {
  await mkUser('u1');
  const stages = JSON.stringify([['deep', '2026-12-09T00:30:00Z', '2026-12-09T01:20:00Z']]);
  await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: {
        local_date: '2026-12-09',
        sleep_h: 7.5,
        bed_time: '23:00',
        wake_time: '06:30',
        resting_hr: 54,
        hrv_ms: 68,
        deep_min: 50,
        rem_min: 80,
        light_min: 300,
        awake_min: 20,
        awakenings: 2,
        sleep_stages: stages,
        source: 'health_connect',
        updated_at: T1,
      },
    },
  ]);
  // Llega un registro posterior sin datos de sueño (ej. QuickLog offline con dolor)
  const r = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T2,
      data: {
        local_date: '2026-12-09',
        soreness: 4,
        pain_regions: JSON.stringify([{ region: 'hombro_der', level: 4 }]),
        sleep_h: null,
        bed_time: null,
        wake_time: null,
        resting_hr: null,
        hrv_ms: null,
        deep_min: null,
        rem_min: null,
        light_min: null,
        awake_min: null,
        awakenings: null,
        sleep_stages: null,
        source: 'manual',
        updated_at: T2,
      },
    },
  ]);
  expect(r.applied).toEqual(['2026-12-09']);
  const row = await env.DB.prepare('SELECT * FROM wellness WHERE user_id = ? AND local_date = ?')
    .bind('u1', '2026-12-09')
    .first<any>();
  expect(row).toMatchObject({
    soreness: 4,
    sleep_h: 7.5,
    bed_time: '23:00',
    wake_time: '06:30',
    resting_hr: 54,
    hrv_ms: 68,
    deep_min: 50,
    rem_min: 80,
    light_min: 300,
    awake_min: 20,
    awakenings: 2,
    sleep_stages: stages,
  });
});

it('wellness con mood y mood_note: un null posterior no borra el ánimo ni la nota', async () => {
  await mkUser('u1');
  const r1 = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-09', mood: 4, mood_note: 'bien en general', updated_at: T1 },
    },
  ]);
  expect(r1.applied).toEqual(['2026-12-09']);
  // Pantalla que no conoce el ánimo (p. ej. check-in detallado) manda null: se conserva.
  const r2 = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T2,
      data: { local_date: '2026-12-09', mood: null, mood_note: null, soreness: 3, updated_at: T2 },
    },
  ]);
  expect(r2.applied).toEqual(['2026-12-09']);
  expect(
    await env.DB.prepare('SELECT mood, mood_note, soreness FROM wellness WHERE user_id=? AND local_date=?')
      .bind('u1', '2026-12-09')
      .first<any>(),
  ).toEqual({ mood: 4, mood_note: 'bien en general', soreness: 3 });
  // Cambiar el ánimo sí funciona con una escritura más nueva; un null en mood_note lo conserva,
  // así que limpiar la nota manda cadena vacía (igual que limpiar cualquier campo KEEP_IF_NULL).
  const r3 = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: '2026-12-09T12:00:00.000Z',
      data: { local_date: '2026-12-09', mood: 2, mood_note: '', updated_at: '2026-12-09T12:00:00.000Z' },
    },
  ]);
  expect(r3.applied).toEqual(['2026-12-09']);
  expect(
    await env.DB.prepare('SELECT mood, mood_note FROM wellness WHERE user_id=? AND local_date=?')
      .bind('u1', '2026-12-09')
      .first<any>(),
  ).toEqual({ mood: 2, mood_note: '' });
});

it('wellness rechaza mood fuera de 1–5', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-09', mood: 0, updated_at: T1 },
    },
    {
      id: '2026-12-08',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-08', mood: 6, updated_at: T1 },
    },
    {
      id: '2026-12-07',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-07', mood: 3, updated_at: T1 },
    },
  ]);
  expect(r.applied).toEqual(['2026-12-07']);
  expect(r.rejected).toEqual([
    { id: '2026-12-09', reason: 'datos_invalidos' },
    { id: '2026-12-08', reason: 'datos_invalidos' },
  ]);
});

const planMut = (id: string, updated_at = T1, extra: Record<string, unknown> = {}): Mutation => ({
  id,
  entity: 'plan',
  op: 'upsert',
  updated_at,
  data: { id, name: 'Primavera', start_date: '2026-12-07', weeks: 4, days_per_week: 3, updated_at, ...extra } as any,
});

it('plan: upsert válido y rechazo de semanas, días y nombre inválidos', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    planMut('p1'),
    planMut('p_semanas', T1, { weeks: 13 }),
    planMut('p_semanas0', T1, { weeks: 0 }),
    planMut('p_dias', T1, { days_per_week: 8 }),
    planMut('p_nombre', T1, { name: '   ' }),
    planMut('p_inicio', T1, { start_date: '2026-02-31' }),
  ]);
  expect(r.applied).toEqual(['p1']);
  expect(r.rejected.map((x) => x.id).sort()).toEqual(['p_dias', 'p_inicio', 'p_nombre', 'p_semanas', 'p_semanas0']);
  expect(
    await env.DB.prepare('SELECT name, weeks, days_per_week, status FROM plans WHERE id=?').bind('p1').first<any>(),
  ).toEqual({ name: 'Primavera', weeks: 4, days_per_week: 3, status: 'activo' });
});

it('plan: LWW por id, archivar con escritura más nueva y changesSince lo trae', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [planMut('p1', T2)]);
  const viejo = await applyMutations(env.DB, 'u1', [planMut('p1', T1, { status: 'archivado' })]);
  expect(viejo.applied).toEqual(['p1']); // aplicada pero sin efecto (LWW)
  expect((await env.DB.prepare('SELECT status FROM plans WHERE id=?').bind('p1').first<any>()).status).toBe('activo');
  const r = await applyMutations(env.DB, 'u1', [planMut('p1', '2026-12-09T12:00:00.000Z', { status: 'archivado' })]);
  expect(r.applied).toEqual(['p1']);
  expect((await env.DB.prepare('SELECT status FROM plans WHERE id=?').bind('p1').first<any>()).status).toBe(
    'archivado',
  );
  const pull = await changesSince(env.DB, 'u1', null);
  expect(pull.changes.find((c) => c.entity === 'plan')?.data).toMatchObject({ id: 'p1', status: 'archivado' });
});

it('plan: delete marca deleted_at y id de otro usuario se rechaza', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await applyMutations(env.DB, 'u1', [planMut('p1')]);
  const ajeno = await applyMutations(env.DB, 'u2', [planMut('p1', T2, { name: 'Invasión' })]);
  expect(ajeno.rejected).toEqual([{ id: 'p1', reason: 'id_ajeno' }]);
  const del = await applyMutations(env.DB, 'u1', [
    { id: 'p1', entity: 'plan', op: 'delete', data: {}, updated_at: T2 },
  ]);
  expect(del.applied).toEqual(['p1']);
  // deleted_at lo fija el servidor (SQL_NOW); updated_at respeta la mutación.
  expect(
    await env.DB.prepare('SELECT deleted_at, updated_at FROM plans WHERE id=?').bind('p1').first<any>(),
  ).toMatchObject({ deleted_at: expect.any(String), updated_at: T2 });
});

const cycleMut = (id: string, local_date: string, updated_at = T1, extra: Record<string, unknown> = {}): Mutation => ({
  id,
  entity: 'cycle_log',
  op: 'upsert',
  updated_at,
  data: { id, local_date, flow: 2, updated_at, ...extra } as any,
});

it('cycle_log: flujo válido (0–4), inválido rechazado, LWW, cambios y delete', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    cycleMut('c1', '2026-12-09', T1, { symptoms: '["colicos"]', notes: 'día difícil' }),
    cycleMut('c_fl5', '2026-12-10', T1, { flow: 5 }),
    cycleMut('c_fl0', '2026-12-11', T1, { flow: 0 }), // 0 = sin sangrado pero con síntomas: válido
  ]);
  expect(r.applied).toEqual(['c1', 'c_fl0']);
  expect(r.rejected).toEqual([{ id: 'c_fl5', reason: 'datos_invalidos' }]);

  // LWW: una escritura más vieja no pisa la fila.
  await applyMutations(env.DB, 'u1', [
    cycleMut('c1', '2026-12-09', '2026-12-09T12:00:00.000Z', {
      flow: 4,
      symptoms: '["colicos"]',
      notes: 'día difícil',
    }),
  ]);
  await applyMutations(env.DB, 'u1', [cycleMut('c1', '2026-12-09', T1, { flow: 1 })]);
  expect((await env.DB.prepare('SELECT flow FROM cycle_logs WHERE id=?').bind('c1').first<any>()).flow).toBe(4);

  const pull = await changesSince(env.DB, 'u1', null);
  expect(pull.changes.find((c) => c.entity === 'cycle_log' && (c.data as any).id === 'c1')?.data).toMatchObject({
    id: 'c1',
    local_date: '2026-12-09',
    flow: 4,
    symptoms: '["colicos"]',
    notes: 'día difícil',
  });

  const del = await applyMutations(env.DB, 'u1', [
    { id: 'c1', entity: 'cycle_log', op: 'delete', data: {}, updated_at: '2026-12-09T13:00:00.000Z' },
  ]);
  expect(del.applied).toEqual(['c1']);
  expect(await env.DB.prepare('SELECT deleted_at FROM cycle_logs WHERE id=?').bind('c1').first<any>()).toMatchObject({
    deleted_at: expect.any(String),
  });
});

const practiceMut = (id: string, updated_at = T1, extra: Record<string, unknown> = {}): Mutation => ({
  id,
  entity: 'practice_log',
  op: 'upsert',
  updated_at,
  data: {
    id,
    local_date: '2026-12-09',
    kind: 'respiracion',
    pattern: 'caja',
    minutes: 3,
    logged_at: T1,
    updated_at,
    ...extra,
  } as any,
});

it('practice_log: valida kind, pattern y minutos; conserva cambios y delete', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    practiceMut('s1'),
    practiceMut('s_kind', T1, { kind: 'meditacion' }),
    practiceMut('s_pattern', T1, { pattern: 'owl' }),
    practiceMut('s_min0', T1, { minutes: 0 }),
    practiceMut('s_min61', T1, { minutes: 61 }),
    practiceMut('s_descanso', T1, { kind: 'descanso', pattern: 'suave', minutes: 5 }),
  ]);
  expect(r.applied).toEqual(['s1', 's_descanso']);
  expect(r.rejected.map((x) => x.id).sort()).toEqual(['s_kind', 's_min0', 's_min61', 's_pattern']);
  expect(
    await env.DB.prepare('SELECT kind, pattern, minutes FROM practice_logs WHERE id=?').bind('s_descanso').first<any>(),
  ).toEqual({ kind: 'descanso', pattern: 'suave', minutes: 5 });

  const pull = await changesSince(env.DB, 'u1', null);
  expect(pull.changes.find((c) => c.entity === 'practice_log' && (c.data as any).id === 's1')?.data).toMatchObject({
    id: 's1',
    kind: 'respiracion',
    pattern: 'caja',
    minutes: 3,
  });

  const del = await applyMutations(env.DB, 'u1', [
    { id: 's1', entity: 'practice_log', op: 'delete', data: {}, updated_at: T2 },
  ]);
  expect(del.applied).toEqual(['s1']);
  expect(await env.DB.prepare('SELECT deleted_at FROM practice_logs WHERE id=?').bind('s1').first<any>()).toMatchObject(
    { deleted_at: expect.any(String) },
  );
});

it('practice_log: las prácticas intensas se guardan y vuelven', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [practiceMut('i1', T1, { pattern: 'apnea', minutes: 11, cycles: 6 })]);
  expect(r.applied).toEqual(['i1']);
  const pull = await changesSince(env.DB, 'u1', null);
  expect(pull.changes.find((c) => c.entity === 'practice_log')?.data).toMatchObject({ pattern: 'apnea', cycles: 6 });
});

it('practice_log v2: patrones y campos nuevos viajan y se acotan; un cliente viejo con null no rompe', async () => {
  await mkUser('u1');
  const phases = '[{"type":"inhale","ms":4000},{"type":"exhale","ms":6000}]';
  const full = {
    pattern: 'suspiro',
    duration_sec: 180,
    cycles: 20,
    rate_guided: 6.7,
    mood_before: 4,
    mood_after: 2,
    trigger_context: 'sos',
  };
  const r = await applyMutations(env.DB, 'u1', [
    practiceMut('v2_full', T1, full),
    practiceMut('v2_libre', T1, { pattern: 'libre', custom_phases: phases }),
    practiceMut('v2_old', T1, {
      duration_sec: null,
      cycles: null,
      mood_before: null,
      mood_after: null,
      trigger_context: null,
      custom_phases: null,
    }),
    practiceMut('v2_mood6', T1, { mood_after: 6 }),
    practiceMut('v2_trigger', T1, { trigger_context: 'otro' }),
    practiceMut('v2_dur', T1, { duration_sec: 7200 }),
    practiceMut('v2_phases_bad', T1, {
      pattern: 'libre',
      custom_phases: '[{"type":"inhale","ms":2000},{"type":"exhale","ms":1000}]',
    }),
    practiceMut('v2_phases_long', T1, { pattern: 'libre', custom_phases: 'x'.repeat(501) }),
  ]);
  expect(r.applied.sort()).toEqual(['v2_full', 'v2_libre', 'v2_old']);
  expect(r.rejected.map((x) => x.id).sort()).toEqual([
    'v2_dur',
    'v2_mood6',
    'v2_phases_bad',
    'v2_phases_long',
    'v2_trigger',
  ]);

  const pull = await changesSince(env.DB, 'u1', null);
  const row = (id: string) => pull.changes.find((c) => c.entity === 'practice_log' && (c.data as any).id === id)?.data;
  expect(row('v2_full')).toMatchObject({
    pattern: 'suspiro',
    duration_sec: 180,
    cycles: 20,
    rate_guided: 6.7,
    mood_before: 4,
    mood_after: 2,
    trigger_context: 'sos',
  });
  expect(row('v2_libre')).toMatchObject({ pattern: 'libre', custom_phases: phases });
  expect(row('v2_old')).toMatchObject({ pattern: 'caja', duration_sec: null, mood_after: null });
});

it('grams_source viaja entre teléfonos con ai_grams, ai_confidence y cal_factor; un null posterior no lo borra', async () => {
  await mkUser('u1');
  const full = { grams_source: 'cuenta', ai_grams: 300, ai_confidence: 0.9, cal_factor: 1.2 };
  await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1', full)]);
  const pulled = (await changesSince(env.DB, 'u1', null)).changes.find((c) => c.entity === 'meal_item')!;
  expect(pulled.data).toMatchObject(full);
  const r = await applyMutations(env.DB, 'u1', [mealItem('i1', 'm1', { grams_source: null }, T2)]);
  expect(r.applied).toEqual(['i1']);
  expect((await row('SELECT grams_source FROM meal_items WHERE id=?', 'i1')).grams_source).toBe('cuenta');
});

it('grams_source desconocido se rechaza como datos_invalidos', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1', { grams_source: 'magia' })]);
  expect(r.rejected).toEqual([{ id: 'i1', reason: 'datos_invalidos' }]);
});

it('lo que propuso la IA viaja entre teléfonos y un null posterior no lo borra', async () => {
  await mkUser('u1');
  const ai = { ai_name: 'Pollo guisado', ai_food_id: 'usda_172389' };
  await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1', ai)]);
  const pulled = (await changesSince(env.DB, 'u1', null)).changes.find((c) => c.entity === 'meal_item')!;
  expect(pulled.data).toMatchObject(ai);
  await applyMutations(env.DB, 'u1', [mealItem('i1', 'm1', { ai_name: null, ai_food_id: null }, T2)]);
  expect(await row('SELECT ai_name, ai_food_id FROM meal_items WHERE id=?', 'i1')).toEqual(ai);
});

it('ai_name admite 200 caracteres y rechaza más', async () => {
  await mkUser('u1');
  const r = await applyMutations(env.DB, 'u1', [
    meal('m1'),
    mealItem('i1', 'm1', { ai_name: 'a'.repeat(200) }),
    mealItem('i2', 'm1', { ai_name: 'a'.repeat(201) }),
  ]);
  expect(r.applied).toContain('i1');
  expect(r.rejected).toEqual([{ id: 'i2', reason: 'datos_invalidos' }]);
});

it('reloj adelantado: updated_at en el futuro se recorta al presente y no gana para siempre', async () => {
  await mkUser('u1');
  const FUTURE = '2099-01-01T00:00:00.000Z';
  await applyMutations(env.DB, 'u1', [meal('m1', FUTURE, { slot: 'cena' })]);
  const r = await row('SELECT updated_at, slot FROM meals WHERE id=?', 'm1');
  expect(r.updated_at < '2030-01-01').toBe(true);
  // El recorte vence a los 5 min: pasado ese margen, otro dispositivo con hora correcta sí puede editar.
  const later = new Date(Date.now() + 10 * 60_000).toISOString();
  await applyMutations(env.DB, 'u1', [meal('m1', later, { slot: 'desayuno' })]);
  expect((await row('SELECT slot FROM meals WHERE id=?', 'm1')).slot).toBe('desayuno');
});

it('perder el last-write-wins devuelve la fila ganadora al cliente (no queda desalineado)', async () => {
  const h = await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1', T2, { slot: 'cena' })]);
  const res = await post(h, { cursor: '9999-01-01T00:00:00.000Z', mutations: [meal('m1', T1, { slot: 'desayuno' })] });
  const body = (await res.json()) as { changes: { entity: string; data: Record<string, unknown> }[] };
  const winner = body.changes.find((c) => c.entity === 'meal' && c.data.id === 'm1');
  expect(winner?.data.slot).toBe('cena');
});

it('check-in manual hecho sin conexión rellena huecos aunque la ingesta del reloj adelantó la fila', async () => {
  await mkUser('u1');
  // El reloj escribió el día con un updated_at posterior (servidor) al del check-in manual.
  await env.DB.prepare(
    "INSERT INTO wellness (user_id,local_date,sleep_h,resting_hr,source,updated_at) VALUES ('u1','2026-12-09',7,52,'huawei',?)",
  )
    .bind(T2)
    .run();
  const r = await applyMutations(env.DB, 'u1', [
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-09', sleep_quality: 4, fatigue: 3, stress: 2, soreness: 2, mood: 4, updated_at: T1 },
    },
  ] as any);
  expect(r.rejected).toEqual([]);
  expect(r.stale).toEqual([{ entity: 'wellness', id: '2026-12-09' }]);
  const w = await row(
    "SELECT sleep_h, resting_hr, sleep_quality, fatigue, mood, hooper FROM wellness WHERE user_id='u1'",
  );
  expect(w).toMatchObject({ sleep_h: 7, resting_hr: 52, sleep_quality: 4, fatigue: 3, mood: 4 });
  expect(w.hooper).toBe(11);
});

async function seedMeals(n: number, syncedAt: (i: number) => string) {
  await mkUser('u1');
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(`pg${i}`);
    await applyMutations(env.DB, 'u1', [meal(`pg${i}`)]);
    await env.DB.prepare('UPDATE meals SET synced_at = ? WHERE id = ?').bind(syncedAt(i), `pg${i}`).run();
  }
  return ids;
}

async function pullAll(pageSize: number) {
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let pages = 0; pages < 50; pages++) {
    const r: Awaited<ReturnType<typeof changesSince>> = await changesSince(env.DB, 'u1', cursor, undefined, pageSize);
    for (const c of r.changes) seen.add(String(c.data.id));
    cursor = r.cursor || cursor;
    if (!r.more) return { seen, pages: pages + 1 };
  }
  throw new Error('no termina');
}

it('changesSince en páginas trae todo sin repetir de menos y termina', async () => {
  const ids = await seedMeals(7, (i) => `2026-12-09T10:00:0${i}.000Z`);
  const { seen, pages } = await pullAll(2);
  expect([...seen].sort()).toEqual(ids.sort());
  expect(pages).toBeGreaterThan(1);
});

it('muchas filas con el mismo synced_at no atascan la paginación', async () => {
  const ids = await seedMeals(6, () => '2026-12-09T10:00:00.000Z');
  const { seen } = await pullAll(2);
  expect([...seen].sort()).toEqual(ids.sort());
});

it('sin cambios nuevos: more=false y el cursor no retrocede', async () => {
  await seedMeals(2, (i) => `2026-12-09T10:00:0${i}.000Z`);
  const first = await changesSince(env.DB, 'u1', null);
  expect(first.more).toBe(false);
  const again = await changesSince(env.DB, 'u1', first.cursor);
  expect(again.more).toBe(false);
  expect(again.cursor).toBe(first.cursor);
});

it('una fila escrita justo antes del cursor (otra petición en curso) aún se trae por el solape', async () => {
  await seedMeals(1, () => '2026-12-09T10:00:05.000Z');
  const late = await changesSince(env.DB, 'u1', '2026-12-09T10:00:08.000Z');
  expect(late.changes.map((c) => c.data.id)).toEqual(['pg0']);
  const far = await changesSince(env.DB, 'u1', '2026-12-09T10:05:00.000Z');
  expect(far.changes).toHaveLength(0);
});

it('profile: un positivo de TCA reciente no se borra al repetir el cuestionario con resultado negativo', async () => {
  await mkUser('u1');
  const recent = new Date(Date.now() - 5 * 86_400_000).toISOString();
  const pf = (updated_at: string, positive: number, at: string): Mutation => ({
    id: 'profile',
    entity: 'profile',
    op: 'upsert',
    updated_at,
    data: { sex: 'F', goal: 'mantener', ed_screen_positive: positive, ed_screen_at: at, updated_at } as any,
  });
  await applyMutations(env.DB, 'u1', [pf(T1, 1, recent)]);
  const now = new Date().toISOString();
  await applyMutations(env.DB, 'u1', [pf(now, 0, now)]);
  const r = await env.DB.prepare('SELECT ed_screen_positive, ed_screen_at FROM profiles').first<any>();
  expect(r.ed_screen_positive).toBe(1);
  expect(r.ed_screen_at).toBe(recent);
});

it('profile: un positivo viejo (más de 30 días) sí puede pasar a negativo', async () => {
  await mkUser('u1');
  const old = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const pf = (updated_at: string, positive: number, at: string): Mutation => ({
    id: 'profile',
    entity: 'profile',
    op: 'upsert',
    updated_at,
    data: { sex: 'F', goal: 'mantener', ed_screen_positive: positive, ed_screen_at: at, updated_at } as any,
  });
  await applyMutations(env.DB, 'u1', [pf(T1, 1, old)]);
  const now = new Date().toISOString();
  await applyMutations(env.DB, 'u1', [pf(now, 0, now)]);
  expect((await env.DB.prepare('SELECT ed_screen_positive FROM profiles').first<any>()).ed_screen_positive).toBe(0);
});

it('body_metric: acepta cadera, pecho, brazo y muslo y rechaza valores fuera de rango', async () => {
  await mkUser('u1');
  const bm = (id: string, extra: Record<string, unknown>): Mutation => ({
    id,
    entity: 'body_metric',
    op: 'upsert',
    updated_at: T1,
    data: { id, local_date: '2026-12-09', waist_cm: 80, source: 'manual', updated_at: T1, ...extra } as any,
  });
  const r = await applyMutations(env.DB, 'u1', [
    bm('bm1', { hip_cm: 95, chest_cm: 100, arm_cm: 31, thigh_cm: 55 }),
    bm('bm2', { arm_cm: 500 }),
  ]);
  expect(r.applied).toEqual(['bm1']);
  expect(r.rejected.map((x) => x.id)).toEqual(['bm2']);
  expect(await row('SELECT hip_cm, chest_cm, arm_cm, thigh_cm FROM body_metrics WHERE id=?', 'bm1')).toEqual({
    hip_cm: 95,
    chest_cm: 100,
    arm_cm: 31,
    thigh_cm: 55,
  });
});

it('body_metric: una medida mandada en null se borra y el peso se queda', async () => {
  await mkUser('u1');
  const bm = (updated_at: string, extra: Record<string, unknown>): Mutation => ({
    id: 'bm1',
    entity: 'body_metric',
    op: 'upsert',
    updated_at,
    data: { id: 'bm1', local_date: '2026-12-09', weight_kg: 70, source: 'manual', updated_at, ...extra } as any,
  });
  await applyMutations(env.DB, 'u1', [bm(T1, { waist_cm: 80, hip_cm: 95 })]);
  await applyMutations(env.DB, 'u1', [bm(T2, { waist_cm: 79, hip_cm: null })]);
  expect(await row('SELECT waist_cm, hip_cm, weight_kg FROM body_metrics WHERE id=?', 'bm1')).toEqual({
    waist_cm: 79,
    hip_cm: null,
    weight_kg: 70,
  });
});

it('día completo: cada persona marca la misma fecha, se puede deshacer y volver a marcar', async () => {
  await mkUser('u1');
  await mkUser('u2');
  const id = 'dia_2026-12-09';
  const mark = (
    updated_at: string,
    op: 'upsert' | 'delete' = 'upsert',
    data: any = { id, local_date: '2026-12-09' },
  ): Mutation => ({ id, entity: 'day_status', op, updated_at, data: op === 'delete' ? {} : data });
  const live = async (u: string) =>
    (await row('SELECT count(*) n FROM day_status WHERE user_id = ? AND deleted_at IS NULL', u)).n;

  expect((await applyMutations(env.DB, 'u1', [mark(T1)])).applied).toEqual([id]);
  expect((await applyMutations(env.DB, 'u2', [mark(T1)])).applied).toEqual([id]);
  await applyMutations(env.DB, 'u1', [mark(T2, 'delete')]);
  expect([await live('u1'), await live('u2')]).toEqual([0, 1]);
  expect((await applyMutations(env.DB, 'u1', [mark(T1)])).stale).toEqual([{ entity: 'day_status', id }]);
  expect(await live('u1')).toBe(0);
  await applyMutations(env.DB, 'u1', [mark('2026-12-09T11:30:00.000Z')]);
  expect(await live('u1')).toBe(1);

  const bad = await applyMutations(env.DB, 'u1', [
    mark('2026-12-09T11:40:00.000Z', 'upsert', { id, local_date: '2026-12-08' }),
  ]);
  expect(bad.rejected[0]).toMatchObject({ reason: 'datos_invalidos' });
  expect(JSON.stringify(await changesSince(env.DB, 'u2', null as any))).toContain(id);
});

it('cambiar la zona de la cuenta no mueve de día una comida al editarla', async () => {
  await mkUser('u1');
  const eaten_at = '2026-12-10T05:30:00Z'; // 9 dic en CDMX, 10 dic en Madrid
  const day = async () => (await row('SELECT local_date FROM meals WHERE id=?', 'm1')).local_date;
  await applyMutations(env.DB, 'u1', [meal('m1', T1, { eaten_at })]);
  await env.DB.prepare("UPDATE users SET tz = 'Europe/Madrid' WHERE id = 'u1'").run();
  await applyMutations(env.DB, 'u1', [meal('m1', T2, { eaten_at })]);
  expect(await day()).toBe('2026-12-09');
  await applyMutations(env.DB, 'u1', [meal('m1', '2026-12-09T11:10:00.000Z', { eaten_at, local_date: '2026-12-09' })]);
  expect(await day()).toBe('2026-12-09');
  // Una fecha que no corresponde a la hora se ignora.
  await applyMutations(env.DB, 'u1', [meal('m1', '2026-12-09T11:20:00.000Z', { eaten_at, local_date: '2026-11-01' })]);
  expect(await day()).toBe('2026-12-10');
});

const goal = (id: string, extra: Record<string, unknown> = {}, updated_at = T1): Mutation => ({
  id,
  entity: 'goal',
  op: 'upsert',
  updated_at,
  data: {
    id,
    kind: 'weight',
    target_value: 75,
    start_value: 80,
    start_date: '2026-12-09',
    updated_at,
    ...extra,
  } as any,
});
async function goalUser(profile = "birth_date='1990-01-01', height_cm=175, ed_screen_positive=0", kg = 80) {
  await mkUser('u1');
  await env.DB.prepare(`UPDATE profiles SET ${profile} WHERE user_id='u1'`).run();
  await env.DB.prepare(
    "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','u1','2026-12-08',?,?)",
  )
    .bind(kg, T1)
    .run();
}
const reason = async (m: Mutation) => (await applyMutations(env.DB, 'u1', [m])).rejected[0]?.reason;

it('meta de peso: se guarda si es segura y se rechaza si no', async () => {
  await goalUser();
  expect(await reason(goal('g1'))).toBeUndefined();
  expect(await reason(goal('g2', { target_value: 55 }))).toBe('meta_no_segura'); // IMC < 18.5
  expect(await reason(goal('g3', { target_date: '2026-12-20' }))).toBe('meta_no_segura'); // > 1 % por semana
  expect(await reason(goal('g4', { target_date: '2027-02-10' }))).toBeUndefined();
  // Un punto de partida falso no esconde que la meta es bajar.
  await env.DB.prepare("UPDATE profiles SET ed_screen_positive=1 WHERE user_id='u1'").run();
  expect(await reason(goal('g5', { start_value: 70 }))).toBe('meta_no_segura');
});

it.each([
  ['menor', "birth_date='2012-01-01', height_cm=175"],
  ['sin edad', 'birth_date=NULL, height_cm=175'],
  ['embarazo', `birth_date='1990-01-01', height_cm=175, conditions='["embarazo"]'`],
  ['sin estatura', "birth_date='1990-01-01', height_cm=NULL"],
])('meta de bajar bloqueada: %s', async (_n, profile) => {
  await goalUser(profile);
  expect(['meta_no_segura', 'consentimiento_requerido']).toContain(await reason(goal('g1')));
});

it('una meta creada antes del bloqueo se puede cumplir, y mover la fecha sin conexión no la reabre', async () => {
  await goalUser();
  await applyMutations(env.DB, 'u1', [goal('g1')]);
  await env.DB.prepare("UPDATE profiles SET ed_screen_positive=1 WHERE user_id='u1'").run();
  expect(await reason(goal('g1', { completed_at: T2 }, T2))).toBeUndefined();
  await env.DB.prepare("UPDATE profiles SET ed_screen_positive=0 WHERE user_id='u1'").run();
  expect(await reason(goal('g1', { target_date: '2027-06-01' }, '2026-12-09T11:30:00.000Z'))).toBeUndefined();
  expect(await row('SELECT completed_at, target_date FROM goals WHERE id=?', 'g1')).toEqual({
    completed_at: T2,
    target_date: '2027-06-01',
  });
});

it('meta rechazada: devuelve la versión anterior para que el teléfono la recupere', async () => {
  await goalUser();
  await applyMutations(env.DB, 'u1', [goal('g1')]);
  const r = await applyMutations(env.DB, 'u1', [goal('g1', { target_value: 50 }, T2)]);
  expect(r.rejected).toEqual([{ id: 'g1', reason: 'meta_no_segura' }]);
  expect(r.stale).toEqual([{ entity: 'goal', id: 'g1' }]);
});

it('metas: forma, ejercicio existente, dueño y consentimiento solo para las corporales', async () => {
  await goalUser();
  await mkUser('u2');
  const ex = (await row<{ id: string }>('SELECT id FROM exercises WHERE owner_user_id IS NULL LIMIT 1'))!.id;
  const s = { kind: 'strength', target_value: 80, start_value: 60, target_reps: 5 };
  expect(await reason(goal('s1', { ...s, exercise_id: ex }))).toBeUndefined();
  expect(await reason(goal('s2', { ...s, exercise_id: 'nada' }))).toBe('ejercicio_inexistente');
  expect(await reason(goal('s3', s))).toBe('datos_invalidos');
  expect((await applyMutations(env.DB, 'u2', [goal('s1', { ...s, exercise_id: ex }, T2)])).rejected[0]?.reason).toBe(
    'id_ajeno',
  );
  await env.DB.prepare("UPDATE profiles SET health_consent_at=NULL WHERE user_id='u1'").run();
  expect(
    await reason(goal('w1', { kind: 'weekly', target_value: 3, target_weeks: 4, start_value: 0 })),
  ).toBeUndefined();
  expect(await reason(goal('w2'))).toBe('consentimiento_requerido');
});

it('metas de la semana: se guardan, exigen lunes y campos según el tipo, y no son de otro', async () => {
  await mkUser('u1');
  await mkUser('u2');
  const wg = (id: string, extra: Record<string, unknown>, updated_at = T1): Mutation => ({
    id,
    entity: 'week_goal',
    op: 'upsert',
    updated_at,
    data: { id, week_start: '2026-12-07', kind: 'text', done: 0, updated_at, ...extra } as any,
  });
  const why = async (m: Mutation, u = 'u1') => (await applyMutations(env.DB, u, [m])).rejected[0]?.reason;
  expect(await why(wg('a', { text: 'Caminar' }))).toBeUndefined();
  expect(await why(wg('b', { kind: 'sleep_nights', target: 5, threshold: 7.5 }))).toBeUndefined();
  expect((await row('SELECT threshold FROM week_goals WHERE id=?', 'b')).threshold).toBe(7.5);
  expect(await why(wg('c', { text: 'x', week_start: '2026-12-08' }))).toBe('datos_invalidos');
  expect(await why(wg('d', { kind: 'water_days', target: 5 }))).toBe('datos_invalidos');
  expect(await why(wg('e', { kind: 'sleep_nights', target: 8, threshold: 7 }))).toBe('datos_invalidos');
  expect(await why(wg('a', { text: 'Robar' }, T2), 'u2')).toBe('id_ajeno');
});

it('plan: un cliente viejo que lo archiva no borra el programa', async () => {
  await mkUser('u1');
  const plan = (updated_at: string, extra: Record<string, unknown>): Mutation => ({
    id: 'p1',
    entity: 'plan',
    op: 'upsert',
    updated_at,
    data: {
      id: 'p1',
      name: 'x',
      start_date: '2026-12-07',
      weeks: 9,
      days_per_week: 3,
      status: 'activo',
      updated_at,
      ...extra,
    } as any,
  });
  expect(
    (await applyMutations(env.DB, 'u1', [plan(T1, { program: 'cero_a_5k', program_days: '135' })])).rejected,
  ).toEqual([]);
  await applyMutations(env.DB, 'u1', [plan(T2, { status: 'archivado' })]);
  expect(await row('SELECT status, program, program_days FROM plans WHERE id=?', 'p1')).toEqual({
    status: 'archivado',
    program: 'cero_a_5k',
    program_days: '135',
  });
  expect(
    (await applyMutations(env.DB, 'u1', [plan('2026-12-31T00:00:00.000Z', { program_days: '531' })])).rejected[0]
      ?.reason,
  ).toBe('datos_invalidos');
});

it('hábitos: exigen consentimiento, id por día y dueño; un cliente viejo no los recibe', async () => {
  await mkUser('u1');
  await mkUser('u2');
  const m = (entity: 'habit' | 'habit_log', id: string, data: Record<string, unknown>, updated_at = T1): Mutation => ({
    id,
    entity,
    op: 'upsert',
    updated_at,
    data: { id, updated_at, ...data } as any,
  });
  const why = async (x: Mutation, u = 'u1') => (await applyMutations(env.DB, u, [x])).rejected[0]?.reason;
  const habit = m('habit', 'h1', { name: 'Alcohol', kind: 'max', target: 0, unit: 'copas' });
  await env.DB.prepare("UPDATE profiles SET health_consent_at = NULL WHERE user_id = 'u1'").run();
  expect(await why(habit)).toBe('consentimiento_requerido');
  await env.DB.batch([grantConsent('u1'), grantConsent('u2')]);
  expect(await why(habit)).toBeUndefined();
  expect(await why(m('habit', 'h2', { name: 'x', kind: 'min', target: 0 }))).toBe('datos_invalidos');
  const log = (date: string, id = `h1_${date}`) => m('habit_log', id, { habit_id: 'h1', local_date: date, value: 1 });
  expect(await why(log('2026-12-10'))).toBeUndefined();
  expect(await why(log('2026-12-11', 'otro'))).toBe('datos_invalidos');
  expect(await why(log('2026-12-12'), 'u2')).toBe('padre_ajeno');
  const seen = async (known?: string[]) =>
    (await changesSince(env.DB, 'u1', null, known)).changes.map((c) => c.entity).filter((e) => e.startsWith('habit'));
  expect(await seen()).toEqual([]);
  expect(await seen(['meal'])).toEqual([]);
  expect(await seen(['habit', 'habit_log'])).toEqual(['habit', 'habit_log']);
});

it('restaurar una comida borrada la revive con sus alimentos', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1'), mealItem('i1', 'm1')]);
  await applyMutations(env.DB, 'u1', [
    { id: 'm1', entity: 'meal', op: 'delete', updated_at: T2, data: {} } as Mutation,
  ]);
  expect((await row('SELECT deleted_at FROM meals WHERE id=?', 'm1')).deleted_at).not.toBeNull();
  await applyMutations(env.DB, 'u1', [meal('m1', '2026-12-09T11:00:01.000Z', { deleted_at: null })]);
  expect((await row('SELECT deleted_at FROM meals WHERE id=?', 'm1')).deleted_at).toBeNull();
  expect((await row('SELECT deleted_at FROM meal_items WHERE id=?', 'i1')).deleted_at).toBeNull();
});

it('changesSince consulta todas las tablas en un solo db.batch()', async () => {
  await mkUser('u1');
  await applyMutations(env.DB, 'u1', [meal('m1')]);
  const batchSpy = vi.spyOn(env.DB, 'batch');
  const r = await changesSince(env.DB, 'u1', null);
  expect(batchSpy).toHaveBeenCalledTimes(1);
  expect(r.changes.some((c) => c.entity === 'meal' && (c.data as any).id === 'm1')).toBe(true);
  batchSpy.mockRestore();
});

it('un lote con profile otorgando consentimiento y wellness aplica ambas mutaciones', async () => {
  await mkUser('u1');
  await env.DB.prepare("UPDATE profiles SET health_consent_at = NULL WHERE user_id = 'u1'").run();
  const r = await applyMutations(env.DB, 'u1', [
    {
      id: 'profile',
      entity: 'profile',
      op: 'upsert',
      updated_at: T1,
      data: { health_consent_at: T1, health_consent_version: 'v1' },
    },
    {
      id: '2026-12-09',
      entity: 'wellness',
      op: 'upsert',
      updated_at: T1,
      data: { local_date: '2026-12-09', sleep_quality: 4 },
    },
  ]);
  expect(r.rejected).toEqual([]);
  expect(r.applied).toEqual(['profile', '2026-12-09']);
});

it('rutinas propias: se guardan sin consentimiento de salud, no son de otro y un cliente viejo no las recibe', async () => {
  await mkUser('u1');
  await mkUser('u2');
  await env.DB.prepare("UPDATE profiles SET health_consent_at=NULL WHERE user_id='u1'").run();
  const list = JSON.stringify([
    { exercise_id: 'ex_press_banca', name: 'Press de banca', sets: 4, reps: 8, rest_s: 90 },
  ]);
  const m = (data: Record<string, unknown>, updated_at = T1): Mutation => ({
    id: 'r1',
    entity: 'routine',
    op: 'upsert',
    updated_at,
    data: { id: 'r1', updated_at, name: 'Mi pecho', exercises: list, ...data } as any,
  });
  expect((await applyMutations(env.DB, 'u1', [m({})])).rejected).toEqual([]);
  expect(await row('SELECT name, exercises FROM routines WHERE id=?', 'r1')).toEqual({
    name: 'Mi pecho',
    exercises: list,
  });
  expect((await applyMutations(env.DB, 'u1', [m({ exercises: '[]' }, T2)])).rejected[0]?.reason).toBe(
    'datos_invalidos',
  );
  expect((await applyMutations(env.DB, 'u2', [m({}, T2)])).rejected[0]?.reason).toBe('id_ajeno');
  expect((await changesSince(env.DB, 'u1', null)).changes.some((c) => c.entity === 'routine')).toBe(false);
  expect((await changesSince(env.DB, 'u1', null, ['routine'])).changes.some((c) => c.entity === 'routine')).toBe(true);
});

it('entreno: un teléfono que no conoce el nombre no lo borra', async () => {
  await mkUser('u1');
  const m = (updated_at: string, extra: object): Mutation => ({
    id: 'wt',
    entity: 'workout',
    op: 'upsert',
    updated_at,
    data: {
      id: 'wt',
      local_date: '2026-12-09',
      kind: 'gym',
      duration_min: 40,
      source: 'manual',
      updated_at,
      ...extra,
    } as any,
  });
  await applyMutations(env.DB, 'u1', [m(T1, { title: 'Mi pecho' })]);
  await applyMutations(env.DB, 'u1', [m(T2, { duration_min: 45 })]);
  expect(await row('SELECT title, duration_min FROM workouts WHERE id=?', 'wt')).toEqual({
    title: 'Mi pecho',
    duration_min: 45,
  });
});

it('corregir un registro reabre la meta solo si se pide de forma explícita', async () => {
  await goalUser();
  await applyMutations(env.DB, 'u1', [goal('g1', { completed_at: T1 })]);
  const done = async () =>
    (await row<{ completed_at: string | null }>('SELECT completed_at FROM goals WHERE id=?', 'g1'))!.completed_at;
  await applyMutations(env.DB, 'u1', [goal('g1', { completed_at: null }, T2)]);
  expect(await done()).toBe(T1);
  await applyMutations(env.DB, 'u1', [goal('g1', { completed_at: null, reopen: true }, '2026-12-09T11:30:00.000Z')]);
  expect(await done()).toBeNull();
});

it('POST /api/sync: la petición de reabrir una meta llega completa', async () => {
  await goalUser();
  await env.DB.prepare(
    "INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_reabrir','u1','2999-01-01T00:00:00Z')",
  ).run();
  const send = (m: Mutation) =>
    SELF.fetch('https://x/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'sid=s_reabrir' },
      body: JSON.stringify({ cursor: null, mutations: [m] }),
    });
  expect((await send(goal('g1', { completed_at: T1 }))).status).toBe(200);
  const r = (await (await send(goal('g1', { completed_at: null, reopen: true }, T2))).json()) as any;
  expect(r.rejected).toEqual([]);
  expect(await row('SELECT completed_at FROM goals WHERE id=?', 'g1')).toEqual({ completed_at: null });
});
