import { it, expect } from 'vitest';
import { matchStatedWeights, statedWeights } from '../../src/shared/stated-weights';

it.each<[string, number[]]>([
  ['200 g de pollo', [200]],
  ['200g de pollo y 150 gr de arroz', [200, 150]],
  ['80 grs, 1 gramo y 90 GRAMOS', [80, 1, 90]],
  ['62.5 g y 62,5 g', [62.5, 62.5]],
  ['1 kg, 1.5 kilos y 0,3 Kilo', [1000, 1500, 300]],
  ['medio kilo de carne', [500]],
  ['1/4 kilo de queso', [250]],
  ['1/4 de kilo y 1/2 kg', [250, 500]],
  ['un cuarto de kilo de tortillas', [250]],
  ['pollo (200 g).', [200]],
])('%s → %j', (text, grams) => {
  expect(statedWeights(text)).toEqual(grams);
});

it.each([
  '',
  'pollo',
  '2 tacos grandes',
  '250 ml de leche',
  '8 oz de carne',
  '2 galletas',
  '3 guayabas',
  '0 g de azúcar',
  'un filete chico',
  'x200 g',
  '1/0 kg',
])('sin peso dicho: %s', (text) => {
  expect(statedWeights(text)).toEqual([]);
});

it('marca los alimentos con un peso dicho (1 g de tolerancia); con más alimentos que menciones, ninguno', () => {
  expect([...matchStatedWeights([201, 150, null], [200])]).toEqual([0]);
  expect([...matchStatedWeights([202], [200])]).toEqual([]);
  expect([...matchStatedWeights([200, 200, 150], [200, 150])]).toEqual([2]);
  expect([...matchStatedWeights([200, 200], [200, 200])]).toEqual([0, 1]);
  expect([...matchStatedWeights([null], [200])]).toEqual([]);
});
