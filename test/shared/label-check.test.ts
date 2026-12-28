import { expect, it } from 'vitest';
import { kcalMismatch } from '../../src/shared/label-check';

it('avisa si las calorías no cuadran con los macros', () => {
  expect(kcalMismatch({ kcal: 430, protein_g: 7, carbs_g: 75, fat_g: 11 })).toBeNull();
  // Porción confundida con 100 g, o kJ en vez de kcal.
  expect(kcalMismatch({ kcal: 1800, protein_g: 7, carbs_g: 75, fat_g: 11 })).toBe(427);
  expect(kcalMismatch({ kcal: 43, protein_g: 7, carbs_g: 75, fat_g: 11 })).toBe(427);
  // Valores chicos: el redondeo de la etiqueta no cuenta.
  expect(kcalMismatch({ kcal: 20, protein_g: 1, carbs_g: 1, fat_g: 0 })).toBeNull();
});
