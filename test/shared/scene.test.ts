import { expect, it } from 'vitest';
import { kcalBand, sceneProps, sceneTime } from '../../src/shared/scene';
import { toRange } from '../../src/shared/kcal-range';

it('el cielo sigue la hora; un día pasado queda en la tarde', () => {
  expect([4, 5, 11, 12, 18, 19, 23, 0].map((h) => sceneTime(h, true))).toEqual([
    'night',
    'dawn',
    'dawn',
    'afternoon',
    'afternoon',
    'night',
    'night',
    'night',
  ]);
  expect(sceneTime(23, false)).toBe('afternoon');
});

it('los elementos salen de registros reales; el sueño del reloj no es un check-in', () => {
  expect(sceneProps({})).toEqual({ food: false, workout: false, recovery: false });
  expect(sceneProps({ meals: [{}], workouts: [{}], wellness: { hooper: null } })).toEqual({
    food: true,
    workout: true,
    recovery: false,
  });
  expect(sceneProps({ wellness: { hooper: null, mood: 3 } }).recovery).toBe(true);
  expect(sceneProps({ wellness: { hooper: 12 } }).recovery).toBe(true);
});

it('kcal de la banda: faltan, sobre la meta y sin meta', () => {
  expect(kcalBand(1500, 2406, null)).toEqual({ value: '906', label: 'kcal restantes' });
  expect(kcalBand(2520, 2400, null)).toEqual({ value: '+120', label: 'kcal sobre la meta' });
  expect(kcalBand(1500, null, null)).toEqual({ value: '1500', label: 'kcal consumidas' });
});

it('con rango usa ≈ y, si la meta cae dentro, no da una cifra falsa', () => {
  const r = toRange(1800, 250);
  expect(kcalBand(1800, 2200, r)).toEqual({ value: '≈400', label: 'kcal restantes' });
  expect(kcalBand(1800, 1900, r)).toEqual({ value: 'Cerca', label: 'de tu meta de kcal' });
  expect(kcalBand(1800, 1400, r)).toEqual({ value: '≈+400', label: 'kcal sobre la meta' });
  expect(kcalBand(1800, null, r)).toEqual({ value: '≈1800', label: 'kcal consumidas' });
});
