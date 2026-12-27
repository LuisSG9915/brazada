import { it, expect } from 'vitest';
import { gramsFromCount, isServingVessel } from '../../src/shared/portion-count';

const taco = { portion_g: 100, portion_label: '1 taco', portions: [] };

it('cuenta piezas de la unidad de la porción', () => {
  expect(gramsFromCount(3, 'tacos', taco)).toBe(300);
  expect(gramsFromCount(3, 'pieza', taco)).toBe(300);
});
it('"pieza" no sirve si la porción es de taza', () => {
  expect(gramsFromCount(3, 'pieza', { portion_g: 158, portion_label: '1 taza', portions: [] })).toBeNull();
});
it('usa la medida extra con esa unidad', () => {
  expect(
    gramsFromCount(2, 'platos', {
      portion_g: 240,
      portion_label: '1 taza',
      portions: [{ label: '1 plato', grams: 350 }],
    }),
  ).toBe(700);
});
it('fracciones: gramos de una unidad = medida entre cantidad', () => {
  expect(gramsFromCount(1, 'pieza', { portion_g: 50, portion_label: '1/4 pieza', portions: [] })).toBe(200);
  expect(gramsFromCount(2, 'piezas', { portion_g: 280, portion_label: '3 piezas', portions: [] })).toBeCloseTo(
    186.67,
    1,
  );
  expect(gramsFromCount(1, 'pieza', { portion_g: 120, portion_label: '1/2 taza', portions: [] })).toBeNull();
});
it('entre medidas con la misma unidad gana la primera', () => {
  expect(
    gramsFromCount(2, 'taco', {
      portion_g: 100,
      portion_label: '1 taco',
      portions: [
        { label: '1 taco grande', grams: 150 },
        { label: '1 taco', grams: 90 },
      ],
    }),
  ).toBe(200);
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
it('etiqueta en masa: "pieza" usa la porción entera', () => {
  expect(gramsFromCount(2, 'piezas', { portion_g: 30, portion_label: '30 g', portions: [] })).toBe(60);
  expect(gramsFromCount(2, 'pieza', { portion_g: 30, portion_label: '30g', portions: [] })).toBe(60);
  expect(gramsFromCount(1, 'pieza', { portion_g: 100, portion_label: '100 gramos', portions: [] })).toBe(100);
});
it('etiqueta en volumen: "pieza" no sirve', () => {
  expect(gramsFromCount(1, 'pieza', { portion_g: 250, portion_label: '250 ml', portions: [] })).toBeNull();
  expect(gramsFromCount(1, 'pieza', { portion_g: 250, portion_label: '1 l', portions: [] })).toBeNull();
});
it('unidad de masa o volumen pedida siempre es null', () => {
  const f = { portion_g: 30, portion_label: '30 g', portions: [] };
  expect(gramsFromCount(2, 'g', f)).toBeNull();
  expect(gramsFromCount(2, 'gramos', f)).toBeNull();
  expect(gramsFromCount(2, 'ml', { portion_g: 250, portion_label: '250 ml', portions: [] })).toBeNull();
});
it('"1 pieza (30 g)" sigue siendo pieza', () => {
  expect(gramsFromCount(2, 'piezas', { portion_g: 30, portion_label: '1 pieza (30 g)', portions: [] })).toBe(60);
});
it('números mixtos: "1 1/2 taza" es 1.5 tazas', () => {
  expect(gramsFromCount(2, 'tazas', { portion_g: 300, portion_label: '1 1/2 taza', portions: [] })).toBe(400);
  expect(gramsFromCount(1, 'pieza', { portion_g: 300, portion_label: '1 1/2 taza', portions: [] })).toBeNull();
  expect(gramsFromCount(1, '1/2', { portion_g: 300, portion_label: '1 1/2 taza', portions: [] })).toBeNull();
});
it('"litro" es una unidad contable del catálogo', () => {
  const agua = { portion_g: 240, portion_label: '1 vaso', portions: [{ label: '1 litro', grams: 1000 }] };
  expect(gramsFromCount(1, 'litro', agua)).toBe(1000);
  expect(gramsFromCount(2, 'litros', agua)).toBe(2000);
  expect(gramsFromCount(0.5, 'litro', agua)).toBe(500);
  expect(gramsFromCount(1, 'pieza', { portion_g: 1000, portion_label: '1 litro', portions: [] })).toBeNull();
});

it('un recipiente o porción servida no es una pieza', () => {
  for (const u of [
    'plato',
    'Platos',
    'platillo',
    'taza',
    'tazón',
    'tazones',
    'vaso',
    'bowl',
    'porción',
    'porciones',
    'litros',
  ]) {
    expect(isServingVessel(u), u).toBe(true);
  }
  for (const u of ['taco', 'pieza', 'cucharada', 'cucharaditas', 'rebanada', '', null, undefined]) {
    expect(isServingVessel(u), String(u)).toBe(false);
  }
});
