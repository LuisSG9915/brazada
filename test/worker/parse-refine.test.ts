import { it, expect } from 'vitest';
import { parseMealInput } from '../../src/worker/meals/parse';

it('refine opcional: acepta ítems previos y corrección corta', () => {
  const ok = parseMealInput.safeParse({
    text: '2 tacos', slot: 'comida',
    refine: { previous_items: [{ name_es: 'Taco de pastor', grams: 180 }], correction: 'eran 3 tacos' },
  });
  expect(ok.success).toBe(true);
});

it('refine rechaza corrección larga, gramos fuera de rango y demasiados ítems', () => {
  const base = { text: 'x', slot: 'comida' as const };
  expect(parseMealInput.safeParse({ ...base, refine: { previous_items: [], correction: 'a'.repeat(201) } }).success).toBe(false);
  expect(parseMealInput.safeParse({ ...base, refine: { previous_items: [{ name_es: 'a', grams: 9000 }], correction: 'b' } }).success).toBe(false);
  const many = Array.from({ length: 31 }, () => ({ name_es: 'a', grams: 1 }));
  expect(parseMealInput.safeParse({ ...base, refine: { previous_items: many, correction: 'b' } }).success).toBe(false);
});
