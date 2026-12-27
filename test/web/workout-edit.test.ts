import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
import { localDb } from '../../src/web/db/local';
import { loadGoals } from '../../src/web/db/goals';
import {
  linkWatch,
  loadWorkoutEdit,
  refuseWatch,
  removeWorkout,
  saveWorkoutEdit,
  watchQuestions,
} from '../../src/web/db/workout-edit';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';

const D = addDays(todayLocal(), -1);
const T = '2026-12-01T00:00:00.000Z';
const W = {
  id: 'w1',
  local_date: D,
  started_at: `${D}T13:30:00.000Z`,
  kind: 'gym',
  activity: 'fuerza',
  duration_min: 43.2,
  rpe: 6,
  notes: null,
  source: 'manual',
  external_id: null,
  avg_hr: 128,
  max_hr: 160,
  kcal_device: 400,
  hr_zones: '[1,2,3,4,5]',
  moving_min: 40,
  updated_at: T,
};
const S = (n: number, kg: number, over = {}) => ({
  id: `s${n}`,
  workout_id: 'w1',
  ord: n,
  exercise_id: 'ex_press_banca',
  reps: 5,
  weight_kg: kg,
  rir: 2,
  updated_at: T,
  ...over,
});
const goal = (over = {}) => ({
  id: 'g1',
  kind: 'strength',
  exercise_id: 'ex_press_banca',
  target_value: 100,
  target_reps: 5,
  start_value: 60,
  start_date: addDays(D, -5),
  completed_at: null,
  updated_at: T,
  ...over,
});
const live = async (t: string) => (await localDb.table(t).toArray()).filter((r) => !r.deleted_at);
const queue = async () => (await localDb.outbox.orderBy('seq').toArray()).map((m) => `${m.op}:${m.entity}:${m.id}`);

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([...localDb.tables.map((t) => t.clear())]);
  await localDb.table('workout').put(W);
  await localDb.table('gym_set').bulkPut([S(1, 60), S(2, 60), S(3, 600)]);
  await localDb.exercises.put({
    id: 'ex_press_banca',
    name: 'Press de banca',
    muscle_groups: ['pecho'],
    place: 'barra',
    images: [],
  } as any);
});
const keep = (id: string, changes = {}) => ({ id, changes });

it('cambia solo lo tocado y conserva los datos del reloj y los ids', async () => {
  const e = (await loadWorkoutEdit('w1'))!;
  expect(e.gym.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  await saveWorkoutEdit(
    'w1',
    { notes: 'bien' },
    { gym: { loaded: ['s1', 's2', 's3'], rows: [keep('s1'), keep('s2'), keep('s3', { weight_kg: 60 })] } },
  );
  expect(await localDb.table('workout').get('w1')).toMatchObject({
    ...W,
    notes: 'bien',
    updated_at: expect.any(String),
  });
  expect((await localDb.table('gym_set').get('s3')).weight_kg).toBe(60);
  expect(await queue()).toEqual(['upsert:workout:w1', 'upsert:gym_set:s3']);
});

it('guardar sin cambios no escribe nada', async () => {
  await saveWorkoutEdit(
    'w1',
    {},
    { gym: { loaded: ['s1', 's2', 's3'], rows: ['s1', 's2', 's3'].map((id) => keep(id)) } },
  );
  expect(await queue()).toEqual([]);
});

it('agrega y quita series; una borrada en otro teléfono no revive', async () => {
  await localDb.table('gym_set').update('s2', { deleted_at: T });
  await saveWorkoutEdit(
    'w1',
    {},
    {
      gym: {
        loaded: ['s1', 's2', 's3'],
        rows: [
          keep('s1'),
          keep('s2', { reps: 9 }),
          { id: null, changes: { exercise_id: 'ex_press_banca', reps: 4, weight_kg: 62.5, rir: null } },
        ],
      },
    },
  );
  const rows = (await live('gym_set')).sort((a, b) => a.ord - b.ord);
  expect(rows.map((r) => [r.reps, r.weight_kg, r.workout_id])).toEqual([
    [5, 60, 'w1'],
    [4, 62.5, 'w1'],
  ]);
  expect((await localDb.table('gym_set').get('s3')).deleted_at).toBeTruthy();
});

it('corregir un peso falso reabre la meta que se cumplió con él; las demás no', async () => {
  await localDb
    .table('goal')
    .bulkPut([
      goal(),
      goal({ id: 'g2', target_value: 55 }),
      goal({ id: 'g3', kind: 'weight', exercise_id: null, target_value: 70, completed_at: T }),
    ]);
  await loadGoals(todayLocal());
  expect((await localDb.table('goal').get('g1')).completed_at).toBeTruthy();
  await saveWorkoutEdit(
    'w1',
    {},
    { gym: { loaded: ['s1', 's2', 's3'], rows: [keep('s1'), keep('s2'), keep('s3', { weight_kg: 60 })] } },
  );
  expect(await localDb.table('goal').get('g1')).toMatchObject({ completed_at: null, reopen: true });
  expect((await localDb.table('goal').get('g2')).completed_at).toBeTruthy();
  expect((await localDb.table('goal').get('g3')).completed_at).toBe(T);
  expect((await loadGoals(todayLocal())).active.map((v) => v.goal.id)).toContain('g1');
});

it('quitar reabre la meta y deshacer la deja como estaba, sin celebrarla otra vez', async () => {
  await localDb.table('goal').put(goal());
  await loadGoals(todayLocal());
  const before = (await localDb.table('goal').get('g1')).completed_at;
  const undo = await removeWorkout('w1');
  expect((await localDb.table('goal').get('g1')).completed_at).toBeNull();
  expect(await live('workout')).toEqual([]);
  expect(await undo()).toBe(true);
  expect((await localDb.table('goal').get('g1')).completed_at).toBe(before);
  expect((await loadGoals(todayLocal())).justReached).toEqual([]);
});

it('mover la fecha mueve la hora de inicio, y cambiar duración o esfuerzo recalcula la carga', async () => {
  const to = addDays(D, -2);
  await saveWorkoutEdit('w1', { local_date: to, duration_min: 50, rpe: 8 }, {});
  expect(await localDb.table('workout').get('w1')).toMatchObject({
    local_date: to,
    started_at: `${to}T13:30:00.000Z`,
    load_srpe: 400,
    kcal_net: null,
  });
});

it('en natación, cambiar las series recalcula la distancia', async () => {
  await localDb.table('workout').put({ ...W, id: 'w2', kind: 'swim', activity: 'natacion', distance_m: 600 });
  await localDb.table('swim_set').bulkPut([
    { id: 'n1', workout_id: 'w2', ord: 1, reps: 4, distance_m: 100, updated_at: T },
    { id: 'n2', workout_id: 'w2', ord: 2, reps: 2, distance_m: 100, updated_at: T },
  ]);
  await saveWorkoutEdit('w2', {}, { swim: { loaded: ['n1', 'n2'], rows: [keep('n1', { reps: 8 }), keep('n2')] } });
  expect((await localDb.table('workout').get('w2')).distance_m).toBe(1000);
});

it('un entreno quitado o que no está no se edita, y lo que el servidor rechazó se reenvía', async () => {
  await localDb.meta.put({
    key: 'rejected',
    value: [{ id: 's1', entity: 'gym_set', reason: 'padre_inexistente', at: T }],
  });
  await saveWorkoutEdit(
    'w1',
    { rpe: 5 },
    { gym: { loaded: ['s1', 's2', 's3'], rows: ['s1', 's2', 's3'].map((id) => keep(id)) } },
  );
  expect(await queue()).toEqual(['upsert:workout:w1', 'upsert:gym_set:s1']);
  await localDb.table('workout').update('w1', { deleted_at: T });
  await expect(saveWorkoutEdit('w1', { rpe: 5 }, {})).rejects.toThrow('entreno_quitado');
  expect(await loadWorkoutEdit('w1')).toBeNull();
});

it('la rutina de hoy guardada y sin aceptar se olvida; la aceptada queda', async () => {
  const key = `suggestion:workout:${todayLocal()}`;
  await localDb.meta.put({ key, value: { accepted: null } });
  await saveWorkoutEdit('w1', { rpe: 5 }, {});
  expect(await localDb.meta.get(key)).toBeUndefined();
  await localDb.meta.put({ key, value: { accepted: 1 } });
  await saveWorkoutEdit('w1', { rpe: 7 }, {});
  expect(await localDb.meta.get(key)).toBeTruthy();
});

it('si otro teléfono marcó la meta con el peso falso, se reabre al llegar esa marca', async () => {
  await localDb.table('goal').put(goal());
  await saveWorkoutEdit(
    'w1',
    {},
    { gym: { loaded: ['s1', 's2', 's3'], rows: [keep('s1'), keep('s2'), keep('s3', { weight_kg: 60 })] } },
  );
  expect((await localDb.table('goal').get('g1')).completed_at).toBeNull();
  await localDb.table('goal').put(goal({ completed_at: T })); // llega por sincronización
  expect((await loadGoals(todayLocal())).active.map((v) => v.goal.id)).toEqual(['g1']);
  expect(await localDb.table('goal').get('g1')).toMatchObject({ completed_at: null, reopen: true });
  // Si después sí la cumple, se queda cumplida.
  await localDb.table('gym_set').put(S(4, 100));
  expect((await loadGoals(todayLocal())).justReached).toHaveLength(1);
  await localDb.table('gym_set').delete('s4');
  expect((await loadGoals(todayLocal())).done.map((v) => v.goal.id)).toEqual(['g1']);
});

describe('unir con el del reloj', () => {
  const own = {
    id: 'm1',
    local_date: D,
    started_at: null,
    kind: 'swim',
    activity: 'natacion',
    duration_min: 40,
    moving_min: null,
    distance_m: null,
    rpe: 6,
    load_srpe: 240,
    kcal_net: 300,
    source: 'manual',
    external_id: null,
    updated_at: T,
  };
  const watch = {
    id: 'd1',
    local_date: D,
    started_at: `${D}T13:30:00.000Z`,
    kind: 'swim',
    activity: 'natacion',
    duration_min: 42,
    moving_min: 31,
    distance_m: 1500,
    avg_hr: 132,
    source: 'health_connect',
    external_id: 'hc',
    updated_at: T,
  };
  beforeEach(async () => {
    await localDb.table('workout').bulkPut([own, watch]);
  });

  it('queda uno con los datos del reloj; solo viaja el de la persona', async () => {
    expect((await watchQuestions(D)).get('m1')?.map((w) => w.id)).toEqual(['d1']);
    await linkWatch('m1', 'd1');
    expect(await localDb.table('workout').get('m1')).toMatchObject({
      watch_id: 'd1',
      avg_hr: 132,
      distance_m: 1500,
      moving_min: 31,
      duration_min: 40,
      started_at: watch.started_at,
      kcal_net: null,
    });
    // Sin cambiar `updated_at`: si el servidor no acepta el enlace, su copia vuelve a aparecer.
    expect(await localDb.table('workout').get('d1')).toMatchObject({ deleted_at: expect.any(String), updated_at: T });
    expect(await queue()).toEqual(['upsert:workout:m1']);
    // Lo copiado se ve aquí, pero no viaja como si lo hubiera escrito la persona.
    expect((await localDb.outbox.toArray())[0]!.data).toMatchObject({
      watch_id: 'd1',
      distance_m: null,
      moving_min: null,
      started_at: null,
    });
    expect((await watchQuestions(D)).size).toBe(0);
  });

  it('se puede deshacer: vuelven los dos como estaban y se vuelve a preguntar', async () => {
    const undo = await linkWatch('m1', 'd1');
    expect(await undo()).toBe(true);
    expect(await localDb.table('workout').get('m1')).toMatchObject({
      ...own,
      watch_id: '',
      updated_at: expect.any(String),
    });
    expect((await localDb.outbox.toArray()).at(-1)!.data).toMatchObject({ watch_id: '', unlink: 'd1' });
    // Al volver a unir no debe viajar la orden de separar.
    await linkWatch('m1', 'd1');
    expect((await localDb.outbox.toArray()).at(-1)!.data).not.toHaveProperty('unlink');
    await localDb.table('workout').update('m1', { watch_id: '' });
    await localDb.table('workout').update('d1', { deleted_at: null });
    expect((await localDb.table('workout').get('d1')).deleted_at).toBeNull();
    expect((await watchQuestions(D)).size).toBe(1);
    expect(await undo()).toBe(false);
  });

  it('al quitar un entreno dice qué unión conocía', async () => {
    await removeWorkout('m1');
    expect((await localDb.outbox.toArray())[0]).toMatchObject({ op: 'delete', data: { watch_id: null } });
  });

  it('dos toques, o uno ya quitado, no hacen nada más', async () => {
    await Promise.all([linkWatch('m1', 'd1'), linkWatch('m1', 'd1')]);
    expect(await queue()).toEqual(['upsert:workout:m1']);
    await localDb.table('workout').bulkPut([own, { ...watch, deleted_at: T }]);
    await expect(linkWatch('m1', 'd1')).rejects.toThrow('entreno_quitado');
  });

  it('«no» se recuerda para esa pareja y otra sí se pregunta', async () => {
    await refuseWatch('m1', ['d1']);
    expect((await watchQuestions(D)).size).toBe(0);
    await localDb.table('workout').put({ ...watch, id: 'd2', external_id: 'hc2' });
    expect((await watchQuestions(D)).get('m1')?.map((w) => w.id)).toEqual(['d2']);
  });

  it('una meta reabierta al unir se completa otra vez al deshacer, con su fecha', async () => {
    await localDb.table('workout').delete('w1');
    await localDb.table('goal').put(
      goal({
        id: 'gs',
        kind: 'weekly',
        exercise_id: null,
        target_value: 2,
        target_reps: null,
        target_weeks: 1,
        completed_at: T,
      }),
    );
    const undo = await linkWatch('m1', 'd1');
    const during = (await localDb.table('goal').get('gs')).completed_at;
    await undo();
    expect([during, (await localDb.table('goal').get('gs')).completed_at]).toEqual([null, T]);
  });
});
