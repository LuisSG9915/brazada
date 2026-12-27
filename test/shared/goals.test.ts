import { describe, expect, it } from 'vitest';
import { goalSchema } from '../../src/shared/entities';
import {
  earliestWeightDate,
  goalProgress,
  goalSafetyError,
  goalStart,
  goalVisible,
  type Goal,
  type GoalRecords,
} from '../../src/shared/goals';

const T = '2026-12-21'; // lunes
const rec = (r: Partial<GoalRecords> = {}): GoalRecords => ({
  body: [],
  workouts: [],
  gymSets: [],
  swimSets: [],
  ...r,
});
const goal = (g: Partial<Goal>): Goal => ({
  id: 'g',
  kind: 'weight',
  target_value: 75,
  start_value: 80,
  start_date: '2026-12-01',
  ...g,
});
const kg = (local_date: string, weight_kg: number) => ({ local_date, weight_kg });
const wk = (id: string, local_date: string, extra = {}) =>
  ({ id, local_date, kind: 'gym', ...extra }) as GoalRecords['workouts'][number];

describe('peso', () => {
  it('un solo pesaje bajo no la cumple; el promedio de la semana sí', () => {
    expect(goalProgress(goal({}), rec({ body: [kg('2026-12-20', 74)] }), T)).toMatchObject({
      current: 74,
      reached: false,
      pct: 0.99,
    });
    expect(goalProgress(goal({}), rec({ body: [kg('2026-12-18', 75.4), kg('2026-12-20', 74.4)] }), T)).toMatchObject({
      current: 74.9,
      reached: true,
      pct: 1,
    });
  });
  it('sin pesajes nuevos sigue en el inicio, y alejarse no da avance negativo', () => {
    expect(goalProgress(goal({}), rec({ body: [kg('2026-11-01', 70)] }), T)).toMatchObject({
      current: 80,
      pct: 0,
      reached: false,
      eta: null,
    });
    expect(goalProgress(goal({}), rec({ body: [kg('2026-12-10', 82)] }), T).pct).toBe(0);
  });
  it('ritmo estimado: necesita 3 días en 2 semanas y que vaya hacia la meta', () => {
    const body = [kg('2026-12-01', 80), kg('2026-12-11', 79), kg('2026-12-21', 78)];
    const p = goalProgress(goal({ target_date: '2027-01-05' }), rec({ body }), T);
    expect(p.eta).toBe('2027-01-20');
    expect(p.late).toBe(true);
    expect(goalProgress(goal({}), rec({ body: body.slice(0, 2) }), T).eta).toBeNull();
    expect(goalProgress(goal({ target_value: 85 }), rec({ body }), T).eta).toBeNull();
  });
});

it('medida: cuenta la última', () => {
  const g = goal({ kind: 'measure', metric: 'arm_cm', target_value: 36, start_value: 34 });
  expect(
    goalProgress(
      g,
      rec({
        body: [
          { local_date: '2026-12-05', arm_cm: 36.5 },
          { local_date: '2026-12-15', arm_cm: 35 },
        ],
      }),
      T,
    ),
  ).toMatchObject({ current: 35, pct: 0.5, reached: false });
});

describe('fuerza', () => {
  const g = goal({ kind: 'strength', exercise_id: 'sq', target_value: 80, target_reps: 5, start_value: 60 });
  const set = (workout_id: string, weight_kg: number, reps: number, extra = {}) => ({
    workout_id,
    exercise_id: 'sq',
    weight_kg,
    reps,
    ...extra,
  });
  it('se cumple solo con el peso y las repeticiones pedidas', () => {
    const w = [wk('a', '2026-12-10')];
    expect(goalProgress(g, rec({ workouts: w, gymSets: [set('a', 70, 5)] }), T)).toMatchObject({
      current: 70,
      pct: 0.5,
      reached: false,
    });
    expect(goalProgress(g, rec({ workouts: w, gymSets: [set('a', 100, 4)] }), T).reached).toBe(false);
    expect(goalProgress(g, rec({ workouts: w, gymSets: [set('a', 80, 6)] }), T).reached).toBe(true);
  });
  it('ignora entrenos borrados, calentamiento, otros ejercicios y lo anterior a la meta', () => {
    const r = rec({
      workouts: [wk('x', '2026-12-10', { deleted_at: 'x' }), wk('b', '2026-12-10'), wk('old', '2026-11-01')],
      gymSets: [
        set('x', 90, 5),
        set('b', 90, 5, { block: 'calentamiento' }),
        set('b', 90, 5, { exercise_id: 'otro' }),
        set('old', 90, 5),
      ],
    });
    expect(goalProgress(g, r, T)).toMatchObject({ current: 60, reached: false });
  });
  it('parte de la mejor marca de 90 días, o de cero', () => {
    const r = rec({
      workouts: [wk('a', '2026-11-01'), wk('b', '2026-12-10'), wk('c', '2026-01-01')],
      gymSets: [set('a', 65, 5), set('b', 50, 5), set('c', 99, 5)],
    });
    expect(goalStart(g, r, T)).toBe(65);
    expect(goalStart(g, rec(), T)).toBe(0);
  });
});

describe('natación', () => {
  const swim = (id: string, date: string, distance_m: number | null, duration_min: number) =>
    wk(id, date, { kind: 'swim', distance_m, duration_min });
  it('distancia: la mejor sesión, también desde sus series', () => {
    const g = goal({ kind: 'swim_distance', target_value: 2000, start_value: 1000 });
    const r = rec({
      workouts: [swim('a', '2026-12-05', 1500, 40), swim('b', '2026-12-06', null, 40)],
      swimSets: [{ workout_id: 'b', reps: 16, distance_m: 100 } as never],
    });
    expect(goalProgress(g, r, T)).toMatchObject({ current: 1600, pct: 0.6 });
  });
  it('ritmo: menos es mejor y los nados cortos no cuentan', () => {
    const g = goal({ kind: 'swim_pace', target_value: 110, start_value: 130 });
    const r = rec({ workouts: [swim('a', '2026-12-05', 100, 1), swim('b', '2026-12-06', 1000, 20)] });
    expect(goalProgress(g, r, T)).toMatchObject({ current: 120, pct: 0.5, reached: false });
    expect(goalStart(g, rec(), T)).toBeNull();
  });
});

it('semanas: cuenta las cumplidas, incluida la de inicio, y avisa si ya no caben', () => {
  const g = goal({ kind: 'weekly', target_value: 2, target_weeks: 4, start_value: 0, start_date: '2026-12-09' });
  const r = rec({
    workouts: ['2026-12-07', '2026-12-10', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-21'].map((d, i) =>
      wk(`w${i}`, d),
    ),
  });
  expect(goalProgress(g, r, T)).toMatchObject({ current: 2, pct: 0.5, reached: false, late: false });
  expect(goalProgress({ ...g, target_date: '2026-12-31' }, r, T).late).toBe(false); // caben 2 semanas
  expect(goalProgress({ ...g, target_date: '2026-12-26' }, r, T).late).toBe(true);
  expect(goalProgress({ ...g, target_weeks: 2 }, r, T).reached).toBe(true);
});

describe('seguridad', () => {
  const ok = { age: 30, edScreenPositive: false, bmi: 26 };
  const body = { weightKg: 80, heightCm: 175 };
  const err = (g: Partial<Goal>, ctx = ok, latest = 80) => goalSafetyError(goal(g), ctx, body, latest, T);
  it('ritmo máximo e IMC mínimo', () => {
    expect(err({})).toBeNull();
    expect(err({ target_value: 56 })).toMatch(/por debajo de lo saludable/);
    const first = earliestWeightDate(80, 75, T);
    expect(err({ target_date: first })).toBeNull();
    expect(err({ target_date: '2027-01-15' })).toMatch(/demasiado rápido/);
  });
  it('bloqueos de «perder» también en medidas; subir y entrenar siguen permitidos', () => {
    const ed = { ...ok, edScreenPositive: true };
    const waist = { kind: 'measure' as const, metric: 'waist_cm', target_value: 80, start_value: 90 };
    expect(err(waist, ed, 90)).toBeTruthy();
    expect(
      err({ kind: 'measure', metric: 'arm_cm', target_value: 36, start_value: 34 }, { ...ok, age: null as never }, 34),
    ).toBeNull();
    expect(err({ kind: 'weekly' }, ed)).toBeNull();
  });
  it('visibilidad: modo suave oculta todo lo corporal; un bloqueo, solo bajar', () => {
    const preg = { ...ok, pregnantOrLactating: true };
    expect(goalVisible(goal({}), ok, false)).toBe(true);
    expect(goalVisible(goal({ target_value: 85 }), ok, true)).toBe(false);
    expect(goalVisible(goal({}), preg, false)).toBe(false);
    expect(goalVisible(goal({ target_value: 85 }), preg, false)).toBe(true);
    expect(goalVisible(goal({ kind: 'swim_pace', target_value: 100, start_value: 120 }), preg, true)).toBe(true);
  });
});

it('el esquema conserva sus columnas y exige los campos de cada tipo', () => {
  expect(Object.keys(goalSchema.shape)).toContain('completed_at');
  const base = { ...goal({}), updated_at: '2026-12-21T00:00:00Z' };
  expect(goalSchema.safeParse(base).success).toBe(true);
  expect(goalSchema.safeParse({ ...base, kind: 'measure', metric: 'weight_kg' }).success).toBe(false);
  expect(goalSchema.safeParse({ ...base, kind: 'weekly', target_value: 3 }).success).toBe(false);
  expect(goalSchema.safeParse({ ...base, target_date: '2026-11-01' }).success).toBe(false);
});
