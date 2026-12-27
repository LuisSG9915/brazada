import { expect, it } from 'vitest';
import { MOVES, totalSeconds } from '../../src/web/exercise-anim';
import { MULTI_REP_IDS, repAt, rhythmOf, secondsPerRep } from '../../src/web/exercise-anim/reps';

it('un ciclo es una repetición salvo en los alternos', () => {
  const squat = rhythmOf('ex_sentadilla');
  expect(repAt(squat, 0)).toEqual({ done: 0, part: 0 });
  expect(repAt(squat, squat.cycle / 2).done).toBe(0);
  expect(repAt(squat, squat.cycle * 3).done).toBe(3);
  const curl = rhythmOf('fx_Alternate_Hammer_Curl');
  expect(repAt(curl, curl.cycle * 0.6).done).toBe(1);
  expect(repAt(curl, curl.cycle).done).toBe(2);
  expect(rhythmOf('fx_Kettlebell_Thruster').ends).toHaveLength(1);
  expect(rhythmOf('ex_kettlebell_swing').ends).toHaveLength(2);
});
it('cada excepción existe, sus marcas crecen y la última cierra el ciclo', () => {
  for (const id of MULTI_REP_IDS) {
    expect(MOVES[id], id).toBeTruthy();
    const { ends } = rhythmOf(id);
    expect(
      ends.every((e) => Number.isFinite(e)),
      id,
    ).toBe(true);
    expect(
      [...ends].sort((a, b) => a - b),
      id,
    ).toEqual(ends);
    expect(ends.at(-1), id).toBeCloseTo(totalSeconds(MOVES[id]!), 5);
  }
});
it('la cuenta nunca retrocede y avanza de una en una', () => {
  for (const id of Object.keys(MOVES)) {
    const r = rhythmOf(id);
    let last = 0;
    for (let t = 0; t <= r.cycle * 2; t += 0.05) {
      const { done, part } = repAt(r, t);
      expect(done - last, id).toBeGreaterThanOrEqual(0);
      expect(done - last, id).toBeLessThanOrEqual(1);
      expect(part).toBeGreaterThanOrEqual(0);
      last = done;
    }
  }
});
it('distingue cambio de lado al terminar, a la mitad o ninguno', () => {
  expect(rhythmOf('fx_Concentration_Curls').sides).toBe('after');
  expect(rhythmOf('ex_sentadilla_bulgara').sides).toBe('after');
  expect(rhythmOf('fx_Glute_Kickback').sides).toBe('half');
  expect(rhythmOf('ex_plancha_lateral').sides).toBe('after');
  expect(rhythmOf('fx_Ankle_Circles').sides).toBe('half');
  expect(rhythmOf('fx_Arm_Circles').sides).toBeNull();
  for (const id of ['ex_press_banca', 'ex_zancadas', 'ex_kettlebell_swing']) expect(rhythmOf(id).sides).toBeNull();
});
it('sin animación hay un ritmo general', () => {
  expect(rhythmOf('mio_1')).toMatchObject({ move: null, ends: [4] });
  expect(secondsPerRep(rhythmOf('mio_1'))).toBe(4);
});
