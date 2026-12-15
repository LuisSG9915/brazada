import { it, expect } from 'vitest';
import { gramsFromCount } from '../../src/shared/portion-count';

const taco = { portion_g: 100, portion_label: '1 taco', portions: [] };

it('cuenta piezas de la unidad de la porción', () => {
  expect(gramsFromCount(3, 'tacos', taco)).toBe(300);
  expect(gramsFromCount(3, 'pieza', taco)).toBe(300);
});
it('"pieza" no sirve si la porción es de taza', () => {
  expect(gramsFromCount(3, 'pieza', { portion_g: 158, portion_label: '1 taza', portions: [] })).toBeNull();
});
it('usa la medida extra con esa unidad', () => {
  expect(gramsFromCount(2, 'platos', { portion_g: 240, portion_label: '1 taza', portions: [{ label: '1 plato', grams: 350 }] })).toBe(700);
});
it('fracciones: gramos de una unidad = medida entre cantidad', () => {
  expect(gramsFromCount(1, 'pieza', { portion_g: 50, portion_label: '1/4 pieza', portions: [] })).toBe(200);
  expect(gramsFromCount(2, 'piezas', { portion_g: 280, portion_label: '3 piezas', portions: [] })).toBeCloseTo(186.67, 1);
  expect(gramsFromCount(1, 'pieza', { portion_g: 120, portion_label: '1/2 taza', portions: [] })).toBeNull();
});
it('entre medidas con la misma unidad gana la primera', () => {
  expect(gramsFromCount(2, 'taco', { portion_g: 100, portion_label: '1 taco', portions: [{ label: '1 taco grande', grams: 150 }, { label: '1 taco', grams: 90 }] })).toBe(200);
});
it('unidad con acento o mayúsculas coincide', () => {
  expect(gramsFromCount(2, 'Órdenes', { portion_g: 150, portion_label: '1 orden', portions: [] })).toBe(300);
});
it('cantidad o unidad ausente, fuera de rango o inválida → null', () => {
  expect(gramsFromCount(null, 'taco', taco)).toBeNull();
  expect(gramsFromCount(3, null, taco)).toBeNull();
  expect(gramsFromCount(50, 'taco', taco)).toBeNull();
  expect(gramsFromCount(0.1, 'taco', taco)).toBeNull();
  expect(gramsFromCount(0, 'taco', taco)).toBeNull();
  expect(gramsFromCount(-2, 'taco', taco)).toBeNull();
  expect(gramsFromCount(NaN, 'taco', taco)).toBeNull();
  expect(gramsFromCount('3' as any, 'taco', taco)).toBeNull();
});
it('etiqueta sin formato o sin porción no sirve', () => {
  expect(gramsFromCount(2, 'taco', { portion_g: 100, portion_label: 'taco', portions: [] })).toBeNull();
  expect(gramsFromCount(2, 'taco', { portion_g: null, portion_label: null, portions: [] })).toBeNull();
});
