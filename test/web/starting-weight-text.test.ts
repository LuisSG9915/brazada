import { expect, it } from 'vitest';
import { eachHint, plannedWeight, progressionText, startingWeight } from '../../src/web/starting-weight-text';

it('desde un registro propio no afirma «cada una» ni «total con barra»: no se sabe cómo lo anotó', () => {
  expect(
    startingWeight({ exercise_id: 'ex_curl_martillo', est_weight_kg: 30, est_from_log: true }, 'metric')!.text,
  ).toBe('Empieza con ~30 kg · estimado. Si te sobran más de 4 repeticiones, sube.');
  expect(startingWeight({ exercise_id: 'ex_curl_martillo', est_weight_kg: 12 }, 'metric')!.text).toContain(
    '~12 kg cada una',
  );
});
it('libras: un registro de 10 lb sigue siendo 10 y una barra ligera no salta a 45', () => {
  expect(
    startingWeight({ exercise_id: 'ex_curl_martillo', est_weight_kg: 4.54, est_from_log: true }, 'imperial')!.input,
  ).toBe('10');
  expect(
    startingWeight({ exercise_id: 'ex_curl_biceps', est_weight_kg: 13.61, est_from_log: true }, 'imperial')!.input,
  ).toBe('30');
});

it('libras: el peso propuesto cae en discos reales y lo anotado en libras no cambia', () => {
  const lb = (weight_kg: number, exercise_id = 'x', place = 'mancuernas') =>
    plannedWeight({ exercise_id, weight_kg, place }, 'imperial');
  expect([62.5, 63.73, 13.34, 62.37, 5.44].map((kg) => lb(kg))).toEqual(['140', '140', '30', '137.5', '12']);
  expect(lb(20, 'x', 'barra')).toBe('45');
  expect(lb(1)).toBe('5');
  expect(plannedWeight({ exercise_id: 'x', weight_kg: 62.5 }, 'metric')).toBe('62.5');
});
it('libras: la nota dice el mismo peso que el campo', () => {
  const ex = { exercise_id: 'x', weight_kg: 63.73, progression_note: 'La vez pasada 3×12 con 61.23 kg → 63.73 kg' };
  expect(progressionText(ex, 'imperial')).toBe('La vez pasada 3×12 con 135 lb → 140 lb');
  expect(
    progressionText(
      { ...ex, weight_kg: 61.234, progression_note: 'La vez pasada 3×9 con 61.23 kg → 10 reps' },
      'imperial',
    ),
  ).toBe('La vez pasada 3×9 con 135 lb → 10 reps');
  expect(progressionText(ex, 'metric')).toBe(ex.progression_note);
});

it('kilos comunes que rozan una libra entera no se toman por anotados en libras', () => {
  const lb = (weight_kg: number) => plannedWeight({ exercise_id: 'x', weight_kg, place: 'mancuernas' }, 'imperial');
  expect([107.5, 44, 110].map(lb)).toEqual(['235', '95', '245']);
});
it('la nota nunca dice que se sube de un peso al mismo peso', () => {
  expect(
    progressionText(
      { exercise_id: 'x', weight_kg: 10, progression_note: 'La vez pasada 3×21 con 8 kg y te sobraron 3 → 10 kg' },
      'imperial',
    ),
  ).toBe('La vez pasada 3×21 con 17.6 lb y te sobraron 3 → 20 lb');
});

it('libras: un peso del inventario se lee tal cual, sin llevarlo a otro escalón', () => {
  const ex = { exercise_id: 'fx_Dumbbell_Floor_Press', place: 'mancuernas', exact_weight: true as const };
  expect(plannedWeight({ ...ex, weight_kg: 9.07 }, 'imperial')).toBe('20');
  expect(plannedWeight({ ...ex, weight_kg: 8 }, 'imperial')).toBe('17.6');
  expect(startingWeight({ ...ex, est_weight_kg: 8 }, 'imperial')!.input).toBe('17.6');
  expect(startingWeight({ ...ex, est_weight_kg: 5.44 }, 'imperial')!.input).toBe('12');
});

it('la ayuda nombra la pesa correcta', () => {
  expect(eachHint('fx_Dumbbell_Squat')).toBe('Es el peso de cada mancuerna. Si son distintas, anota la más ligera.');
  for (const id of ['fx_Two-Arm_Kettlebell_Row', 'fx_Alternating_Renegade_Row', 'fx_Kettlebell_Thruster'])
    expect(eachHint(id), id).toBe('Es el peso de cada kettlebell. Si son distintas, anota la más ligera.');
});
