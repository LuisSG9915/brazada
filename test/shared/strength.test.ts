import { describe, expect, it } from 'vitest';
import { strengthHistories, type StrengthSet, isUnusualWeight, usualWeight } from '../../src/shared/strength';

const W = [
  ['a', '2026-10-01'],
  ['b', '2026-11-01'],
  ['c', '2026-12-01'],
].map(([id, local_date]) => ({ id: id!, local_date: local_date! }));
const set = (
  workout_id: string,
  reps: number,
  weight_kg: number | null,
  extra: Partial<StrengthSet> = {},
): StrengthSet => ({ workout_id, exercise_id: 'x', reps, weight_kg, ...extra });
const one = (sets: StrengthSet[], name = 'Sentadilla', w: Parameters<typeof strengthHistories>[0] = W) =>
  strengthHistories(w, sets, () => name).get('x');

it('récord de peso y 1RM estimado pueden ser de días distintos', () => {
  const h = one([set('a', 10, 70), set('b', 1, 80), set('c', 5, 60)])!;
  expect(h.record).toEqual({ value: 80, reps: 1, date: '2026-11-01' });
  expect(h.e1rm).toEqual({ value: 93.3, date: '2026-10-01' });
  expect(h.isNew).toBe(false);
});
it('más de 12 repeticiones efectivas no estiman 1RM', () => {
  const h = one([set('a', 20, 40), set('b', 10, 50, { rir: 4 })])!;
  expect(h.e1rm).toBeNull();
  expect(h.record.value).toBe(50);
  expect(h.isNew).toBe(true);
});
it('mismo peso con más repeticiones es récord; igualar no', () => {
  expect(one([set('a', 5, 60), set('b', 6, 60)])!.isNew).toBe(true);
  expect(one([set('a', 5, 60), set('b', 5, 60)])!.isNew).toBe(false);
  expect(one([set('a', 5, 60)])!.isNew).toBe(false);
});
it('sin peso cuenta repeticiones, sin sumar RIR; las planchas, segundos', () => {
  expect(one([set('a', 8, null, { rir: 5 }), set('b', 10, 0)])).toMatchObject({
    mode: 'reps',
    record: { value: 10 },
    e1rm: null,
  });
  expect(one([set('a', 45, null)], 'Plancha lateral')).toMatchObject({ mode: 'time', record: { value: 45 } });
});
it('ignora calentamiento, cardio, series borradas y entrenos borrados', () => {
  const bad = [
    set('a', 5, 99, { block: 'calentamiento' }),
    set('a', 5, 99, { duration_s: 30 }),
    set('a', 5, 99, { deleted_at: 'x' }),
    set('z', 5, 99),
  ];
  expect(one(bad)).toBeUndefined();
  expect(one([set('a', 5, 99)], 'x', [{ ...W[0]!, deleted_at: 'x' }])).toBeUndefined();
});
it('estirar no tiene récords ni aparece en Tu fuerza', () => {
  const sets = [
    set('a', 10, null, { exercise_id: 'fx_Arm_Circles' }),
    set('b', 12, null, { exercise_id: 'fx_Arm_Circles' }),
  ];
  expect(strengthHistories(W, sets, () => 'Círculos de brazos').size).toBe(0);
});

describe('aviso de peso fuera de lo habitual', () => {
  const W = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, local_date: `2026-12-0${i + 1}` }));
  const S = (kgs: number[]) =>
    kgs.map((kg, i) => ({ workout_id: `w${i}`, exercise_id: 'ex_press_banca', reps: 8, weight_kg: kg }));
  it('compara con la mediana reciente: un error anterior no lo valida', () => {
    const usual = usualWeight(W(5), S([60, 60, 600, 62.5, 60]), 'ex_press_banca');
    expect(usual).toBe(60);
    expect(isUnusualWeight(600, usual)).toBe(true);
    expect(isUnusualWeight(70, usual)).toBe(false);
  });
  it('en pesos chicos exige una diferencia real, y sin historial solo avisa si es enorme', () => {
    expect(isUnusualWeight(8, 4)).toBe(false);
    expect(isUnusualWeight(100, null)).toBe(false);
    expect(isUnusualWeight(301, null)).toBe(true);
  });
  it('no se compara consigo mismo', () => expect(usualWeight(W(1), S([600]), 'ex_press_banca', 'w0')).toBeNull());
});
