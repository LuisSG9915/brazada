import { describe, expect, it } from 'vitest';
import {
  MAX_ROUTINE_EXERCISES,
  moveExercise,
  parseRoutineExercises,
  removeExercise,
  routineTotals,
  togglePair,
  type RoutineExercise,
} from '../../src/shared/routines';

const ex = (id: string, over: Partial<RoutineExercise> = {}): RoutineExercise => ({
  exercise_id: id,
  name: id.toUpperCase(),
  sets: 3,
  reps: 10,
  rest_s: 60,
  ...over,
});
const ids = (l: RoutineExercise[]) => l.map((e) => e.exercise_id + (e.superset_next ? '+' : '')).join(' ');

describe('ejercicios de una rutina propia', () => {
  it('lee lo que guardó y rechaza lo que no sirve', () => {
    const list = [ex('a', { superset_next: true }), ex('b')];
    expect(parseRoutineExercises(JSON.stringify(list))).toEqual(list);
    for (const bad of [
      '',
      'x',
      '{}',
      '[]',
      JSON.stringify([ex('a', { sets: 0 })]),
      JSON.stringify([ex('a', { reps: 1.5 })]),
      JSON.stringify([ex('a', { rest_s: 5 })]),
      JSON.stringify([{ ...ex('a'), name: '' }]),
      JSON.stringify([ex('a'), ex('a')]),
      JSON.stringify(Array.from({ length: MAX_ROUTINE_EXERCISES + 1 }, (_, i) => ex(`e${i}`))),
    ]) {
      expect(parseRoutineExercises(bad), bad.slice(0, 40)).toBeNull();
    }
  });
  it('ignora una superserie imposible y campos de más', () => {
    expect(parseRoutineExercises(JSON.stringify([{ ...ex('a'), extra: 1 }, ex('b', { superset_next: true })]))).toEqual(
      [ex('a'), ex('b')],
    );
    expect(
      ids(
        parseRoutineExercises(
          JSON.stringify([ex('a', { superset_next: true }), ex('b', { superset_next: true }), ex('c')]),
        )!,
      ),
    ).toBe('a+ b c');
  });
  it('mover o quitar uno de la pareja la separa', () => {
    const list = [ex('a', { superset_next: true }), ex('b'), ex('c')];
    expect(ids(moveExercise(list, 1, 1))).toBe('a c b');
    expect(ids(moveExercise(list, 2, -1))).toBe('a c b');
    expect(ids(removeExercise(list, 1))).toBe('a c');
    expect(ids(removeExercise(list, 2))).toBe('a+ b');
    expect(moveExercise(list, 0, -1)).toEqual(list);
  });
  it('unir y separar', () => {
    const list = [ex('a'), ex('b'), ex('c')];
    const on = togglePair(list, 0);
    expect(ids(on)).toBe('a+ b c');
    expect(ids(togglePair(on, 0))).toBe('a b c');
    expect(ids(togglePair(on, 1))).toBe('a+ b c');
  });
  it('totales', () => expect(routineTotals([ex('a'), ex('b', { sets: 4 })])).toEqual({ exercises: 2, sets: 7 }));
});
