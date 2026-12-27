import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('offline');
  }),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));
import { addDays } from '../../src/shared/dates';
import { localDb } from '../../src/web/db/local';
import { addToRoutine, deleteRoutine, loadRoutines, restoreRoutine, saveRoutine } from '../../src/web/db/routines';
import { PARITY_PROFILE } from '../helpers/home-parity';
import {
  buildExercise,
  buildFromRoutine,
  missingToday,
  buildRepeat,
  deduceExercises,
  routineFromLogged,
  routineFromWorkout,
  unsafeToday,
  withoutExercises,
} from '../../src/web/own-routine';
import { parseRoutineExercises, type RoutineExercise } from '../../src/shared/routines';
import { todayLocal } from '../../src/web/today';

const today = todayLocal();
const ago = (n: number) => addDays(today, -n);
let n = 0;
const W = (id: string, days: number, over = {}) =>
  localDb
    .table('workout')
    .put({ id, local_date: ago(days), kind: 'gym', activity: 'fuerza', duration_min: 40, title: 'Mi pecho', ...over });
const S = (workout_id: string, exercise_id: string, reps: number, weight_kg: number | null, over = {}) =>
  localDb.table('gym_set').put({ id: `s${++n}`, workout_id, ord: n, exercise_id, reps, weight_kg, ...over });
const EX = [
  ['ex_press_banca', 'Press de banca', 'pecho', 'barra'],
  ['ex_remo_barra', 'Remo con barra', 'espalda', 'barra'],
  ['ex_plancha', 'Plancha', 'core', 'casa'],
  ['mio', 'Mi curl raro', 'bíceps', 'mancuernas'],
  ['fx_Box_Jump_Multiple_Response', 'Salto al cajón', 'cuádriceps', 'casa'],
];
const R = (exercise_id: string, over: Partial<RoutineExercise> = {}): RoutineExercise => ({
  exercise_id,
  name: exercise_id,
  sets: 3,
  reps: 8,
  rest_s: 120,
  ...over,
});

beforeEach(async () => {
  localStorage.clear();
  n = 0;
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.exercises.bulkPut(
    EX.map(([id, name, m, place]) => ({
      id,
      name,
      muscle_groups: [m],
      place,
      images: [`${id}.jpg`],
      ...(id === 'mio' ? { owner: 'mio', archived: true } : {}),
    })) as any,
  );
});

describe('deducir la rutina de un entreno', () => {
  const rows = (s: string, over: Record<string, object> = {}) =>
    [...s].map((c, i) => ({ ord: i + 1, exercise_id: c, reps: 10, weight_kg: 20, ...over[i] }));
  const seen = (s: string) =>
    deduceExercises(rows(s))
      .map((e) => `${e.exercise_id}${e.sets}${e.superset_next ? '+' : ''}`)
      .join(' ');
  it('cuenta series por ejercicio y reconoce superseries que se alternaron', () => {
    expect(seen('AAABB')).toBe('A3 B2');
    expect(seen('ABABAB')).toBe('A3+ B3');
    expect(seen('ABABB')).toBe('A2+ B3');
    expect(seen('AB')).toBe('A1 B1');
    expect(seen('ABA')).toBe('A2 B1');
    expect(seen('ABCABC')).toBe('A2 B2 C2');
    expect(seen('ABABCDCD')).toBe('A2+ B2 C2+ D2');
  });
  it('omite calentamiento, cardio y series vacías; toma las repeticiones del mayor peso', () => {
    expect(
      deduceExercises(
        rows('AAAAA', {
          0: { block: 'calentamiento' },
          1: { reps: null },
          2: { reps: 12, weight_kg: 10 },
          3: { reps: 6, weight_kg: 30 },
          4: { block: 'cardio' },
        }),
      ),
    ).toEqual([{ exercise_id: 'A', sets: 2, reps: 6 }]);
  });
});

describe('repetir un entreno', () => {
  it('mismos ejercicios y series; peso y repeticiones van juntos y salen de la última vez, aunque sea hoy', async () => {
    await W('viejo', 20);
    await S('viejo', 'ex_press_banca', 10, 50);
    await S('viejo', 'ex_press_banca', 10, 50);
    await S('viejo', 'ex_plancha', 40, null);
    await W('hoy', 0);
    await S('hoy', 'ex_press_banca', 5, 70);
    await W('borrado', 0, { deleted_at: 'x' });
    await S('borrado', 'ex_press_banca', 1, 200);
    const w = (await buildRepeat('viejo'))!;
    expect(w).toMatchObject({ kind: 'gym', title: 'Mi pecho', activity: 'gimnasio', template_id: 'repetir:viejo' });
    expect(w.gym_exercises!.map((e) => [e.name, e.sets, e.reps, e.weight_kg])).toEqual([
      ['Press de banca', 2, 5, 70],
      ['Plancha', 1, 40, null],
    ]);
    expect(w.gym_exercises![0]!.images).toEqual(['ex_press_banca.jpg']);
    expect(w.gym_exercises![0]!.rest_s).toBeGreaterThanOrEqual(15);
  });
  it('usa un ejercicio propio archivado, y con más de 56 días estima el peso en vez de darlo por bueno', async () => {
    await W('v', 90, { title: null, activity: 'casa' });
    await S('v', 'mio', 12, 8);
    await S('v', 'ex_press_banca', 8, 60);
    const w = (await buildRepeat('v'))!;
    expect(w.activity).toBe('casa');
    expect(w.gym_exercises!.map((e) => e.name)).toEqual(['Mi curl raro', 'Press de banca']);
    expect(w.gym_exercises![1]!.weight_kg).toBeNull();
  });
  it('un entreno sin pesas o quitado no se puede repetir', async () => {
    await W('c', 1);
    await S('c', 'x', 0, null, { reps: null, duration_s: 30, block: 'cardio' });
    expect(await buildRepeat('c')).toBeNull();
    await W('d', 1, { deleted_at: 'x' });
    await S('d', 'ex_press_banca', 8, 60);
    expect(await buildRepeat('d')).toBeNull();
  });
});

describe('rutina propia', () => {
  it('respeta series, repeticiones, descanso y superserie; el peso solo si alcanzó esas repeticiones', async () => {
    await W('a', 3);
    await S('a', 'ex_press_banca', 7, 60);
    await S('a', 'ex_remo_barra', 3, 80);
    const w = await buildFromRoutine(
      {
        id: 'r1',
        name: 'Fuerza A',
        exercises: JSON.stringify([R('ex_press_banca', { superset_next: true }), R('ex_remo_barra')]),
      },
      'gimnasio',
    );
    expect(w).toMatchObject({ title: 'Fuerza A', template_id: 'rutina:r1' });
    expect(w!.gym_exercises!.map((e) => [e.sets, e.reps, e.rest_s, e.weight_kg, Boolean(e.superset_next)])).toEqual([
      [3, 8, 120, 60, true],
      [3, 8, 120, null, false],
    ]);
  });
  it('si el ejercicio ya no está en el teléfono usa el nombre guardado; dañada da null', async () => {
    expect(
      (await buildFromRoutine(
        { id: 'r', name: 'X', exercises: JSON.stringify([R('nada', { name: 'Prensa' })]) },
        'gimnasio',
      ))!.gym_exercises![0]!.name,
    ).toBe('Prensa');
    expect(await buildFromRoutine({ id: 'r', name: 'X', exercises: '{' }, 'gimnasio')).toBeNull();
  });
  it('avisa de lo que hoy no conviene y lo puede quitar sin dejar media pareja', async () => {
    await localDb
      .table('wellness')
      .put({ local_date: today, id: today, pain_regions: JSON.stringify([{ region: 'rodilla_der', level: 3 }]) });
    const w = (await buildFromRoutine(
      {
        id: 'r',
        name: 'X',
        exercises: JSON.stringify([
          R('ex_press_banca', { superset_next: true }),
          R('fx_Box_Jump_Multiple_Response', { name: 'Salto al cajón' }),
        ]),
      },
      'gimnasio',
    ))!;
    const bad = await unsafeToday(w);
    expect(bad.map((b) => b.name)).toEqual(['Salto al cajón']);
    expect(
      withoutExercises(
        w,
        bad.map((b) => b.exercise_id),
      ).gym_exercises!.map((e) => [e.exercise_id, Boolean(e.superset_next)]),
    ).toEqual([['ex_press_banca', false]]);
  });
});

describe('guardar rutinas', () => {
  it('desde un entreno, con nombre sin repetir', async () => {
    await W('a', 3);
    await S('a', 'ex_press_banca', 7, 60);
    const one = (await routineFromWorkout('a'))!;
    expect(one).toMatchObject({
      name: 'Mi pecho',
      exercises: [{ exercise_id: 'ex_press_banca', name: 'Press de banca', sets: 1, reps: 7 }],
    });
    await saveRoutine(one);
    await saveRoutine({ name: 'Mi pecho', exercises: one.exercises }, { rename: true });
    expect((await loadRoutines()).map((r) => r.name).sort()).toEqual(['Mi pecho', 'Mi pecho 2']);
    await expect(saveRoutine({ name: 'mi pecho', exercises: one.exercises })).rejects.toThrow(
      'Ya tienes una rutina con ese nombre.',
    );
  });
  it('valida nombre, ejercicios y cifras; agrega, quita y deshace', async () => {
    await expect(saveRoutine({ name: ' ', exercises: [R('a')] })).rejects.toThrow('Ponle nombre a tu rutina.');
    await expect(saveRoutine({ name: 'A', exercises: [] })).rejects.toThrow('Agrega al menos un ejercicio.');
    await expect(saveRoutine({ name: 'A', exercises: [R('a', { sets: 0 })] })).rejects.toThrow(
      'Revisa series, repeticiones y descanso.',
    );
    const id = await saveRoutine({ name: 'A', exercises: [R('a')] });
    expect(await addToRoutine(id, R('b'))).toBe(true);
    expect(await addToRoutine(id, R('b'))).toBe(false);
    expect(parseRoutineExercises((await loadRoutines())[0]!.exercises)!.map((e) => e.exercise_id)).toEqual(['a', 'b']);
    await saveRoutine({ id, name: 'A', exercises: [R('b')] });
    expect(await loadRoutines()).toHaveLength(1);
    await deleteRoutine(id);
    expect(await loadRoutines()).toEqual([]);
    expect(await restoreRoutine(id)).toBe(true);
    expect((await loadRoutines()).map((r) => r.name)).toEqual(['A']);
  });
  it('dos teléfonos crearon el mismo nombre: ambas se pueden seguir editando', async () => {
    for (const id of ['r1', 'r2'])
      await localDb.table('routine').put({ id, name: 'Pecho', exercises: JSON.stringify([R('a')]) });
    expect(await addToRoutine('r1', R('b'))).toBe(true);
    await saveRoutine({ id: 'r2', name: 'Pecho', exercises: [R('c')] });
    await expect(saveRoutine({ name: 'Pecho', exercises: [R('c')] })).rejects.toThrow(
      'Ya tienes una rutina con ese nombre.',
    );
  });
  it('no guarda una rutina que después no se podría leer', async () => {
    await expect(saveRoutine({ name: 'A', exercises: [R('a'), R('a')] })).rejects.toThrow(
      'Un ejercicio está repetido.',
    );
  });
  it('de lo hecho en el reproductor: junta el repetido y no pierde el que se cambió', () => {
    const g = (exercise_id: string, sets: number, over = {}) => ({
      exercise_id,
      name: exercise_id,
      images: [],
      sets,
      reps: 8,
      rir: 2,
      rest_s: 90,
      ...over,
    });
    const l = (exercise_id: string, reps = '8') => ({ exercise_id, name: exercise_id, reps, weight_kg: '20', rir: '' });
    const seen = (list: ReturnType<typeof g>[], log: ReturnType<typeof l>[]) =>
      routineFromLogged({ gym_exercises: list } as never, log)
        .map((e) => `${e.exercise_id}${e.sets}${e.superset_next ? '+' : ''}`)
        .join(' ');
    expect(seen([g('a', 1), g('a', 2), g('b', 3)], [l('a'), l('a'), l('a')])).toBe('a3');
    expect(
      seen([g('c', 3, { superset_next: true }), g('b', 3)], [l('a'), l('b'), l('a'), l('b'), l('c'), l('b')]),
    ).toBe('c1+ b3 a2');
    expect(seen([g('a', 3, { superset_next: true }), g('b', 3), g('d', 1)], [l('a'), l('d')])).toBe('a1 d1');
  });
  it('tope de 30', async () => {
    for (let i = 0; i < 30; i++) await localDb.table('routine').put({ id: `r${i}`, name: `R${i}`, exercises: '[]' });
    await expect(saveRoutine({ name: 'A', exercises: [R('a')] })).rejects.toThrow(
      'Llegaste a 30 rutinas. Quita una para crear otra.',
    );
  });
});

describe('en casa', () => {
  const D = (id: string, name: string) => ({ id, name, muscle_groups: ['pecho'], place: 'mancuernas', images: [] });
  beforeEach(async () => {
    localStorage.setItem('brazada.training_profile', JSON.stringify(PARITY_PROFILE));
    await localDb.exercises.bulkPut([
      D('fx_Dumbbell_Bench_Press', 'Press con mancuernas'),
      D('fx_Dumbbell_Floor_Press', 'Press en el piso'),
    ] as never);
    await W('gym', 3);
    for (const id of ['fx_Dumbbell_Bench_Press', 'fx_Dumbbell_Floor_Press']) await S('gym', id, 8, 14);
  });
  const routine = (...ids: string[]) => ({
    id: 'r',
    name: 'X',
    exercises: JSON.stringify(ids.map((id) => R(id))),
  });

  it('el último peso baja al que hay, sin cambiar las repeticiones; en el gimnasio se respeta', async () => {
    const r = routine('fx_Dumbbell_Floor_Press');
    expect((await buildFromRoutine(r, 'casa'))!).toMatchObject({
      activity: 'casa',
      gym_exercises: [{ weight_kg: 8, reps: 8, exact_weight: true }],
    });
    expect((await buildFromRoutine(r, 'gimnasio'))!.gym_exercises![0]!.weight_kg).toBe(14);
  });
  it('conserva el ejercicio que no se puede hacer y dice qué le falta', async () => {
    const w = (await buildFromRoutine(routine('fx_Dumbbell_Bench_Press', 'fx_Dumbbell_Floor_Press'), 'casa'))!;
    expect(w.gym_exercises).toHaveLength(2);
    expect(await missingToday(w)).toEqual([{ index: 0, name: 'Press con mancuernas', missing: ['banco'] }]);
    expect(await missingToday({ ...w, activity: 'gimnasio' })).toEqual([]);
  });
  it('un ejercicio agregado a media rutina trae un peso que hay', async () => {
    await localDb.table('body_metric').put({ id: 'b', local_date: ago(5), weight_kg: 80 });
    await localDb.exercises.put(D('fx_Dumbbell_Shoulder_Press', 'Press de hombro') as never);
    expect([5, 8]).toContain((await buildExercise('fx_Dumbbell_Shoulder_Press', 'casa')).est_weight_kg);
  });
});

describe('en casa, con pesos lejanos al último', () => {
  const kg = (...list: number[]) =>
    localStorage.setItem(
      'brazada.training_profile',
      JSON.stringify({
        ...PARITY_PROFILE,
        equipment: {
          ...PARITY_PROFILE.equipment,
          casa_detalle: {
            ...PARITY_PROFILE.equipment.casa_detalle,
            dumbbells: { fixed: list.map((x) => ({ kg: x, count: 2 })), adjustable: null },
          },
        },
      }),
    );
  const E = (id: string, name: string) => ({ id, name, muscle_groups: ['hombro'], place: 'mancuernas', images: [] });
  beforeEach(async () => {
    await localDb.exercises.bulkPut([
      E('ex_elev_laterales', 'Elevaciones laterales'),
      E('fx_Dumbbell_Shoulder_Press', 'Press de hombro'),
    ] as never);
  });

  it('si todos pesan mucho más no hereda el peso, y avisa', async () => {
    kg(10);
    await W('a', 3, { activity: 'casa' });
    await S('a', 'ex_elev_laterales', 12, 4);
    const r = { id: 'r', name: 'X', exercises: JSON.stringify([R('ex_elev_laterales', { reps: 12 })]) };
    for (const w of [(await buildFromRoutine(r, 'casa'))!, (await buildRepeat('a'))!]) {
      expect(w.gym_exercises![0]!.weight_kg).toBeNull();
      expect(w.gym_exercises![0]!.est_weight_kg).toBeUndefined();
      expect(await missingToday(w)).toEqual([
        { index: 0, name: 'Elevaciones laterales', missing: ['un peso más ligero'] },
      ]);
    }
  });
  it('al repetir con menos peso suben las repeticiones; una rutina propia conserva las suyas', async () => {
    kg(5, 8);
    await W('a', 3, { activity: 'casa' });
    await S('a', 'fx_Dumbbell_Shoulder_Press', 8, 20);
    const again = (await buildRepeat('a'))!.gym_exercises![0]!;
    expect(again.weight_kg).toBe(8);
    expect(again.reps).toBeGreaterThan(8);
    const r = { id: 'r', name: 'X', exercises: JSON.stringify([R('fx_Dumbbell_Shoulder_Press')]) };
    expect((await buildFromRoutine(r, 'casa'))!.gym_exercises![0]).toMatchObject({ weight_kg: 8, reps: 8 });
  });
});
