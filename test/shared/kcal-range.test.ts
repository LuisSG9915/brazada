import { describe, expect, it } from 'vitest';
import {
  dayRange,
  effectiveSource,
  isWide,
  itemError,
  kcalLabel,
  mealError,
  rangeText,
  remainingLabel,
  toRange,
  type RangeItem,
} from '../../src/shared/kcal-range';

const taco = { kcal: 729, grams: 300, ai_grams: 300, ai_confidence: 0.9, grams_source: 'cuenta' } as const;
const dia = dayRange([
  { kcal: 500, kcal_err: 125 },
  { kcal: 700, kcal_err: 175 },
  { kcal: 600, kcal_err: 150 },
])!;

describe('effectiveSource', () => {
  it('deduce el origen cuando falta grams_source', () => {
    expect(effectiveSource({ kcal: 100, grams: 100, ai_grams: 100 })).toBe('texto');
    expect(effectiveSource({ kcal: 100, grams: 100, ai_grams: 100 }, 'photo')).toBe('foto');
    expect(effectiveSource({ kcal: 100, grams: 100, ai_grams: null })).toBe('persona');
  });
  it('gramos editados pasan a persona', () => {
    expect(effectiveSource({ ...taco, grams: 250 })).toBe('persona');
  });
  it('legacy editado: origen deducido, pero persona', () => {
    expect(effectiveSource({ kcal: 100, grams: 250, ai_grams: 100 }, 'photo')).toBe('persona');
  });
  it('respeta cal_factor al comparar', () => {
    expect(effectiveSource({ kcal: 1, grams: 120, ai_grams: 100, cal_factor: 1.2, grams_source: 'texto' })).toBe(
      'texto',
    );
  });
  it('ajuste y persona no se revisan contra ai_grams', () => {
    expect(effectiveSource({ kcal: 1, grams: 50, ai_grams: 100, grams_source: 'ajuste' })).toBe('ajuste');
    expect(effectiveSource({ kcal: 1, grams: 50, ai_grams: 100, grams_source: 'persona' })).toBe('persona');
  });
  it('una estimación recortada al tope de gramos sigue siendo estimación', () => {
    expect(effectiveSource({ kcal: 1, grams: 2000, ai_grams: 2500, grams_source: 'foto' })).toBe('foto');
    expect(effectiveSource({ kcal: 1, grams: 2000, ai_grams: 1800, cal_factor: 1.2, grams_source: 'texto' })).toBe(
      'texto',
    );
    expect(effectiveSource({ kcal: 1, grams: 1500, ai_grams: 2500, grams_source: 'foto' })).toBe('persona');
  });
  it('tolerancia: max(1 g, 2 %)', () => {
    expect(effectiveSource({ kcal: 1, grams: 100.9, ai_grams: 100, grams_source: 'foto' })).toBe('foto');
    expect(effectiveSource({ kcal: 1, grams: 1001, ai_grams: 1000, grams_source: 'foto' })).toBe('foto');
    expect(effectiveSource({ kcal: 1, grams: 1019, ai_grams: 1000, grams_source: 'foto' })).toBe('foto');
    expect(effectiveSource({ kcal: 1, grams: 1021, ai_grams: 1000, grams_source: 'foto' })).toBe('persona');
  });
});

describe('itemError', () => {
  it('ejemplos del plan', () => {
    expect(itemError({ kcal: 400, grams: 100, ai_grams: 100, ai_confidence: 0.6, grams_source: 'foto' })).toBeCloseTo(
      180,
    );
    expect(
      itemError({ kcal: 400, grams: 120, ai_grams: 100, ai_confidence: 0.6, cal_factor: 1.2, grams_source: 'foto' }),
    ).toBeCloseTo(100);
  });
  const base = { kcal: 1000, grams: 100, ai_grams: 100 };
  const casos: [RangeItem['grams_source'], number, number, number, number][] = [
    // origen, conf >= 0.8, 0.5, 0.49, null
    ['foto', 0.35, 0.45, 0.5, 0.5],
    ['texto', 0.25, 0.35, 0.5, 0.5],
    ['cuenta', 0.2, 0.2, 0.2, 0.2],
    ['ajuste', 0.2, 0.2, 0.2, 0.2],
    ['persona', 0.1, 0.1, 0.1, 0.1],
  ];
  it.each(casos)('tabla %s', (src, alta, media, baja, sin) => {
    const e = (c: number | null) => itemError({ ...base, ai_confidence: c, grams_source: src });
    expect(e(0.8)).toBeCloseTo(1000 * alta);
    expect(e(0.5)).toBeCloseTo(1000 * media);
    expect(e(0.49)).toBeCloseTo(1000 * baja);
    expect(e(null)).toBeCloseTo(1000 * sin);
  });
  it('cal_factor limita foto/texto a 0.25 pero no sube otros', () => {
    expect(itemError({ ...base, grams: 110, cal_factor: 1.1, ai_confidence: null, grams_source: 'texto' })).toBeCloseTo(
      250,
    );
    expect(itemError({ ...base, grams: 110, cal_factor: 1.1, ai_confidence: 0.9, grams_source: 'texto' })).toBeCloseTo(
      250,
    );
    expect(itemError({ ...base, grams: 110, cal_factor: 1.1, ai_confidence: 0.9, grams_source: 'cuenta' })).toBeCloseTo(
      200,
    );
  });
  it('usa inputMode para el origen deducido', () => {
    const i = { kcal: 1000, grams: 100, ai_grams: 100, ai_confidence: 0.9 };
    expect(itemError(i, 'photo')).toBeCloseTo(350);
    expect(itemError(i)).toBeCloseTo(250);
  });
  it('legacy editado cuenta como persona', () => {
    expect(itemError({ kcal: 1000, grams: 250, ai_grams: 100, ai_confidence: 0.9 }, 'photo')).toBeCloseTo(100);
  });
});

describe('mealError y dayRange', () => {
  it('suma directa dentro de la comida', () => {
    expect(mealError([taco, taco])).toBeCloseTo(291.6);
    const legacy = { kcal: 1000, grams: 100, ai_grams: 100, ai_confidence: 0.9 };
    expect(mealError([legacy, legacy], 'photo')).toBeCloseTo(700);
    expect(mealError([legacy, legacy])).toBeCloseTo(500);
  });
  it('raíz de suma de cuadrados entre comidas', () => {
    expect(kcalLabel(dia)).toBe('1550–2050 kcal');
  });
  it('null sin comidas o con kcal_err faltante', () => {
    expect(dayRange([{ kcal: 500, kcal_err: 125 }, { kcal: 700 }])).toBeNull();
    expect(
      dayRange([
        { kcal: 500, kcal_err: 125 },
        { kcal: 700, kcal_err: null },
      ]),
    ).toBeNull();
    expect(dayRange([])).toBeNull();
  });
});

describe('etiquetas', () => {
  it('rango ancho', () => {
    expect(kcalLabel(toRange(729, itemError(taco)))).toBe('580–870 kcal');
    expect(rangeText(dia)).toBe('1550–2050');
  });
  it('rango angosto o extremos iguales muestran el número', () => {
    expect(kcalLabel(toRange(420, 42))).toBe('420 kcal');
    expect(kcalLabel(toRange(155.3, itemError({ kcal: 155.3, grams: 100, grams_source: 'persona' })))).toBe('155 kcal');
    const fijos = [155.3, 731.7, 48.9].map((kcal) => ({ kcal, grams: 100, grams_source: 'persona' as const }));
    expect(kcalLabel(toRange(935.9, mealError(fijos)))).toBe('936 kcal');
    expect(kcalLabel(toRange(0, 0))).toBe('0 kcal');
    expect(kcalLabel(toRange(9, 2))).toBe('9 kcal');
    expect(kcalLabel(toRange(155, 15.53))).toBe('155 kcal');
    expect(kcalLabel(toRange(9, 0.94))).toBe('9 kcal');
  });
  it('low nunca baja de 0', () => {
    expect(toRange(100, 500).low).toBe(0);
    expect(kcalLabel(toRange(100, 500))).toBe('0–600 kcal');
  });
  it('isWide', () => {
    expect(isWide(toRange(420, 42))).toBe(false);
    expect(isWide(toRange(420, 43))).toBe(true);
    expect(isWide(toRange(0, 0))).toBe(false);
    expect(isWide(toRange(155, 15.53))).toBe(false);
    expect(isWide(toRange(9, 0.94))).toBe(false);
    expect(isWide(toRange(9, 2))).toBe(true);
  });
});

describe('remainingLabel', () => {
  it('casos del plan', () => {
    expect(remainingLabel(2200, dia)).toBe('Faltan entre 150 y 650 kcal');
    expect(remainingLabel(1900, dia)).toBe('Estás cerca de tu meta');
    expect(remainingLabel(1400, dia)).toBeNull();
    expect(remainingLabel(2200, toRange(1800, 90))).toBeNull();
    expect(remainingLabel(500, toRange(100, 15))).toBeNull();
  });
  it('meta dentro del rango pero lejos del centro: no dice que está cerca', () => {
    expect(remainingLabel(1650, toRange(1200, 540))).toBe('Puede que ya hayas llegado a tu meta');
    expect(remainingLabel(2200, toRange(2900, 800))).toBe('Puede que ya hayas llegado a tu meta');
  });
  it('justo a 10 % de la meta todavía es cerca', () => {
    expect(remainingLabel(2000, toRange(1800, 500))).toBe('Estás cerca de tu meta');
    expect(remainingLabel(2000, toRange(1799, 500))).toBe('Puede que ya hayas llegado a tu meta');
  });
  it('meta apenas sobre el extremo alto', () => {
    expect(remainingLabel(2100, dia)).toBe('Faltan entre 50 y 550 kcal');
  });
});
