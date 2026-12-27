import { describe, expect, it } from 'vitest';
import { deriveReadinessAndConstraints } from '../../src/shared/readiness';
import {
  checkinWorsened,
  isSuggestionDone,
  stateChanged,
  stateWorsened,
  unsafeItems,
} from '../../src/shared/suggestion-state';
import type { SuggestedWorkout } from '../../src/shared/workout-templates';

const of = (w: { sleep_h?: number; hooper?: number; pain?: [string, number][] } | null) =>
  deriveReadinessAndConstraints({
    date: '2026-12-10',
    workouts28d: [],
    yesterdayGymMuscles: [],
    wellness:
      w &&
      ({
        sleep_h: w.sleep_h ?? 7.5,
        hooper: w.hooper ?? 10,
        pain_regions: JSON.stringify((w.pain ?? []).map(([region, level]) => ({ region, level }))),
      } as any),
  });
const calm = of(null);

describe('cuándo cambió el estado', () => {
  it('un check-in normal no cambia nada: no debe rehacer la rutina ni gastar IA', () => {
    expect(stateChanged(calm, of({}))).toBe(false);
    expect(checkinWorsened(calm, of({}))).toBe(false);
  });
  it.each([
    ['dolor de hombro', { pain: [['hombro_der', 5]] }],
    ['dolor leve de tobillo', { pain: [['tobillo_izq', 2]] }],
    ['cuello sensible', { pain: [['cuello', 3]] }],
    ['otro dolor', { pain: [['otro', 5]] }],
    ['poco sueño', { sleep_h: 4.5 }],
    ['mucho cansancio', { hooper: 23 }],
  ] as [string, any][])('%s sí, y empeora', (_n, w) => {
    expect(stateChanged(calm, of(w))).toBe(true);
    expect(checkinWorsened(calm, of(w))).toBe(true);
    expect(checkinWorsened(of(w), calm)).toBe(false);
  });
  it.each([
    ['hombro 1', 'hombro_der', 1],
    ['cuello 1', 'cuello', 1],
    ['otro 3', 'otro', 3],
    ['espalda 2', 'espalda_baja', 2],
  ] as const)('%s no cambia ningún límite: ni rehace ni avisa', (_n, region, level) => {
    expect(stateChanged(calm, of({ pain: [[region, level]] }))).toBe(false);
    expect(stateWorsened(calm, of({ pain: [[region, level]] }))).toBe(false);
  });
  it('los límites del reloj solo cuentan si se ponen más estrictos', () => {
    const tight = { ...calm, constraints: { ...calm.constraints, rpe_max: 7, volume_factor: 0.85 } };
    expect(stateChanged(calm, tight)).toBe(true);
    expect(stateWorsened(calm, tight)).toBe(true);
    expect(stateChanged(tight, calm)).toBe(false);
  });
  it('un punto más dentro de la misma banda no cuenta', () => {
    expect(stateChanged(of({ pain: [['hombro_der', 5]] }), of({ pain: [['hombro_der', 6]] }))).toBe(false);
  });
  it('sin estado guardado no se supone un cambio', () => {
    for (const old of [undefined, {}, { readiness: calm.readiness }] as any[]) {
      expect(stateChanged(old, of({ sleep_h: 4 }))).toBe(false);
      expect(checkinWorsened(old, of({ sleep_h: 4 }))).toBe(false);
    }
  });
});

it('qué registro da por hecha cada sugerencia', () => {
  const done = (w: object, row: { kind: string; activity?: string | null }) =>
    isSuggestionDone(w as SuggestedWorkout, [row]);
  const futbol = { kind: 'sport', sport: { activity: 'futbol' } };
  expect(done(futbol, { kind: 'other', activity: 'caminata' })).toBe(false);
  expect(done(futbol, { kind: 'other', activity: 'futbol' })).toBe(true);
  expect(done({ kind: 'walk' }, { kind: 'other', activity: 'caminata' })).toBe(true);
  expect(done({ kind: 'coach', coach: { activity: 'gimnasio' } }, { kind: 'gym' })).toBe(true);
  expect(done({ kind: 'coach', coach: { activity: 'natacion' } }, { kind: 'gym' })).toBe(false);
  expect(done({ kind: 'rest' }, { kind: 'gym' })).toBe(false);
});

describe('qué no conviene hoy', () => {
  const E = (id: string, muscle: string) => ({ id, name: id, muscle_groups: [muscle], place: 'casa', images: [] });
  const catalog = [E('ex_lagartijas', 'pecho'), E('ex_sentadilla', 'cuádriceps'), E('ex_plancha', 'core')];
  const item = (exercise_id: string) => ({
    exercise_id,
    name: exercise_id,
    images: [],
    sets: 3,
    reps: 10,
    rir: 2,
    rest_s: 60,
  });
  const gym = {
    kind: 'gym',
    gym_exercises: [
      item('ex_lagartijas'),
      item('ex_sentadilla'),
      item('ex_plancha'),
      { ...item('fx_Star_Jump'), name: 'Salto de estrella' },
    ],
  } as unknown as SuggestedWorkout;
  const ids = (w: any) => {
    const s = of(w);
    return unsafeItems(gym, s.readiness, s.constraints, catalog).exercise_ids;
  };
  it('marca según la zona que duele', () => {
    expect(ids({})).toEqual([]);
    expect(ids({ pain: [['hombro_izq', 6]] })).toEqual(['ex_lagartijas']);
    expect(ids({ pain: [['rodilla_der', 6]] })).toEqual(['ex_sentadilla', 'fx_Star_Jump']);
  });
  it('en alberca marca los bloques', () => {
    const swim = {
      kind: 'swim',
      swim_blocks: [
        { block: 'tecnica', reps: 4, distance_m: 50, stroke: 'crol', equipment: [] },
        { block: 'principal', reps: 4, distance_m: 50, stroke: 'crol', equipment: ['paletas'] },
        { block: 'principal', reps: 4, distance_m: 50, stroke: 'mariposa', equipment: [] },
      ],
    } as unknown as SuggestedWorkout;
    const s = of({ pain: [['hombro_izq', 6]] });
    expect(unsafeItems(swim, s.readiness, s.constraints, catalog).swim_blocks).toEqual([1, 2]);
  });
});
