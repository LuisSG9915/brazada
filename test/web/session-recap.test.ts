import { expect, it } from 'vitest';
import { LOAD, ONE_AT_A_TIME, piecesPerRep } from '../../src/shared/starting-weight';
import { movedKg, usesPairs } from '../../src/web/session-recap';

const l = (exercise_id: string, reps = '10', weight_kg = '20', over = {}) => ({
  exercise_id,
  name: exercise_id,
  reps,
  weight_kg,
  rir: '',
  ...over,
});

it('«cada una» suma las dos mancuernas; lo demás cuenta lo anotado', () => {
  expect(movedKg([l('fx_Dumbbell_Bench_Press')])).toBe(400);
  expect(movedKg([l('fx_Dumbbell_Alternate_Bicep_Curl')])).toBe(200);
  expect(movedKg([l('ex_remo_mancuerna')])).toBe(200);
  expect(movedKg([l('ex_press_banca')])).toBe(200);
  expect(movedKg([l('mi_ejercicio')])).toBe(200);
  expect(movedKg([l('ex_plancha', '40', '10', { name: 'Plancha' }), l('fx_Dumbbell_Bench_Press', '10', '')])).toBe(0);
});

it('los alternos existen y se anotan por mancuerna', () => {
  for (const id of ONE_AT_A_TIME) {
    expect(LOAD[id]?.load, id).toBe('cada_una');
    expect(piecesPerRep(id)).toBe(1);
  }
});

it('solo dice que sumó las dos manos cuando pasó', () => {
  expect(usesPairs([l('fx_Dumbbell_Bench_Press')])).toBe(true);
  expect(usesPairs([l('fx_Dumbbell_Bench_Press', '10', ''), l('ex_press_banca')])).toBe(false);
});
