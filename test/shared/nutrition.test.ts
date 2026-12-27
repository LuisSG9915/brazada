import { it, expect } from 'vitest';
import { nutrientsFor, recipePer100, sumNutrients, clampGrams } from '../../src/shared/nutrition';

const tortilla = { kcal: 218, protein_g: 5.7, carbs_g: 44.6, fat_g: 2.9 };

it('nutrientsFor escala por gramos y redondea a 1 decimal', () => {
  const n = nutrientsFor(tortilla, 60);
  expect(n.kcal).toBe(130.8);
  expect(n.protein_g).toBe(3.4);
  expect(n.carbs_g).toBe(26.8);
});

it('nutrientes nulos o ausentes cuentan como 0', () => {
  expect(nutrientsFor({ kcal: 165, iron_mg: null as unknown as number }, 150).iron_mg).toBe(0);
  expect(nutrientsFor({ kcal: 165 }, 150).sodium_mg).toBe(0);
});

it('recipePer100 reparte por el rendimiento cocinado', () => {
  expect(
    recipePer100(
      [
        { per100: { kcal: 250 }, grams: 1000 },
        { per100: { kcal: 77 }, grams: 500 },
      ],
      1800,
    ).kcal,
  ).toBe(160.3);
});

it('sumNutrients suma todos los campos', () => {
  const s = sumNutrients([nutrientsFor(tortilla, 60), nutrientsFor(tortilla, 40)]);
  expect(s.kcal).toBe(218);
  expect(sumNutrients([]).kcal).toBe(0);
});

it('clampGrams limita a 1–2000 y marca', () => {
  expect(clampGrams(5000)).toEqual({ grams: 2000, flag: 'gramos_fuera_de_rango' });
  expect(clampGrams(0)).toEqual({ grams: 1, flag: 'gramos_fuera_de_rango' });
  expect(clampGrams(Number.NaN)).toEqual({ grams: 1, flag: 'gramos_fuera_de_rango' });
  expect(clampGrams(150)).toEqual({ grams: 150 });
});
