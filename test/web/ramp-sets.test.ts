import { expect, it } from 'vitest';
import { rampSets } from '../../src/web/ramp-sets';

const step = (exercise_id: string, over = {}) => ({
  exercise_id,
  name: exercise_id,
  images: [],
  sets: 3,
  reps: 10,
  rir: 2,
  rest_s: 60,
  ...over,
});
const sets = (id: string, weight: string, done: string[] = [], units: 'metric' | 'imperial' = 'metric') =>
  rampSets(
    step(id),
    weight,
    done.map((exercise_id) => ({ exercise_id })),
    units,
  ).map((r) => [r.weight, r.reps]);

it('50 % × 8 y 75 % × 4, hacia abajo y al escalón del equipo', () => {
  expect(sets('ex_press_banca', '60')).toEqual([
    ['30', 8],
    ['45', 4],
  ]);
  expect(sets('ex_press_banca', '42.5')).toEqual([
    ['20', 8],
    ['30', 4],
  ]);
  expect(sets('ex_prensa', '90')).toEqual([
    ['45', 8],
    ['65', 4],
  ]);
  expect(sets('fx_Dumbbell_Bench_Press', '20')).toEqual([
    ['10', 8],
    ['14', 4],
  ]);
  expect(sets('ex_press_banca', '135', [], 'imperial')).toEqual([
    ['65', 8],
    ['100', 4],
  ]);
});

it('la barra nunca baja de vacía; con poca carga basta una y casi igual a la de trabajo no sirve', () => {
  expect(sets('ex_press_banca', '30')).toEqual([['20', 8]]);
  expect(sets('ex_press_banca', '22.5')).toEqual([]);
  expect(sets('ex_press_banca', '20')).toEqual([]);
  expect(sets('ex_press_banca', '65', [], 'imperial')).toEqual([['45', 8]]);
  expect(sets('fx_Dumbbell_Bench_Press', '12')).toEqual([['6', 8]]);
  expect(sets('fx_Dumbbell_Bench_Press', '8')).toEqual([]);
});

it('solo el primer compuesto de cada zona: press de banca ya prepara el press militar', () => {
  expect(sets('ex_press_militar', '40', ['ex_press_banca'])).toEqual([]);
  expect(sets('ex_press_militar', '40', ['ex_prensa'])).not.toEqual([]);
  // Un aislado o un paso del calentamiento no preparan con carga.
  expect(sets('ex_press_banca', '60', ['ex_aperturas'])).not.toEqual([]);
  expect(
    rampSets(step('ex_press_banca'), '60', [{ exercise_id: 'ex_press_banca', block: 'calentamiento' }], 'metric'),
  ).not.toEqual([]);
});

it('sin peso, aislados, sin tabla y bloques por tiempo no llevan', () => {
  for (const w of ['', '0', 'x', '-5']) expect(sets('ex_press_banca', w)).toEqual([]);
  expect(sets('ex_curl_biceps', '40')).toEqual([]);
  expect(sets('ex_lagartijas', '40')).toEqual([]);
  expect(rampSets(step('ex_kettlebell_swing', { block: 'cardio' }), '24', [], 'metric')).toEqual([]);
});

it('con los pesos de casa solo usa los que hay, sin repetir ni acercarse al de trabajo', () => {
  const ramp = (weight: string, avail: number[]) =>
    rampSets(step('fx_Dumbbell_Floor_Press', { place: 'mancuernas' }), weight, [], 'metric', avail).map(
      (r) => r.weight,
    );
  expect(ramp('20', [5, 8, 12, 20])).toEqual(['8', '12']);
  expect(ramp('20', [8, 20])).toEqual(['8']);
  expect(ramp('20', [18, 20])).toEqual([]);
});
