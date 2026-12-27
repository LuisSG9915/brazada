import { it, expect } from 'vitest';
import { bucketOf, buildAccuracyReport, percentile, sourceOf, type AccuracyRow } from '../../src/shared/accuracy';

const base = {
  input_mode: 'photo',
  ai_confidence: 0.9,
  cal_factor: null,
  grams_source: 'persona',
  food_id: 'f1',
  ai_food_id: 'f1',
  ai_name: 'Pollo',
};
const row = (over: Partial<AccuracyRow>): AccuracyRow => ({ ...base, grams: 120, ai_grams: 100, ...over });

it('percentil y bucket', () => {
  expect(percentile([], 0.5)).toBeNull();
  expect(percentile([10, 20, 30], 0.5)).toBe(20);
  expect(percentile([0, 1, 2, 3], 0.9)).toBeCloseTo(2.7);
  expect(bucketOf(0.8)).toBe('alta');
  expect(bucketOf(0.5)).toBe('media');
  expect(bucketOf(0.49)).toBe('baja');
  expect(bucketOf(null)).toBe('baja');
});

it('sourceOf usa el modo salvo que sea cuenta', () => {
  expect(sourceOf({ input_mode: 'photo', grams_source: 'persona' })).toBe('foto');
  expect(sourceOf({ input_mode: 'voice', grams_source: 'persona' })).toBe('texto');
  expect(sourceOf({ input_mode: 'photo', grams_source: 'cuenta' })).toBe('cuenta');
});

it('ignora aceptaciones sin editar, ajustes, razones absurdas y platillos mal identificados', () => {
  const r = buildAccuracyReport([
    row({}), // 120/100 = 20 % (cuenta)
    row({ grams: 100 }), // sin editar
    row({ grams: 101 }), // dentro de tolerancia 2 %
    row({ grams: 70, grams_source: 'ajuste' }), // Menos/Más
    row({ grams: 10 }), // razón 0.1 absurda
    row({ grams: 150, food_id: 'f2', ai_food_id: 'f1' }), // mal identificado
    row({ grams: 130, ai_confidence: 0.6 }), // confianza media
  ]);
  expect(r.totalItems).toBe(7);
  expect(r.unchanged).toBe(2);
  expect(r.excluded).toBe(3);
  expect(r.correctedSamples).toBe(2);
  expect(r.misidentified).toEqual({ total: 7, changed: 1, rate: 0.143 });
  expect(r.groups.map((g) => [g.source, g.bucket, g.n])).toEqual([
    ['foto', 'alta', 1],
    ['foto', 'media', 1],
  ]);
});

it('agrupa por origen y confianza, calcula mediana, p90 y sugiere margen solo con 5 muestras', () => {
  const rows: AccuracyRow[] = [];
  // 5 correcciones de foto con confianza alta: errores 10, 20, 30, 40, 50 %
  for (const g of [110, 120, 130, 140, 150]) rows.push(row({ grams: g }));
  // 2 de texto con confianza baja
  rows.push(row({ input_mode: 'text', grams: 80, ai_confidence: null }));
  rows.push(row({ input_mode: 'voice', grams: 70, ai_confidence: 0.2 }));
  const r = buildAccuracyReport(rows);
  const fotoAlta = r.groups.find((g) => g.source === 'foto' && g.bucket === 'alta')!;
  expect(fotoAlta).toMatchObject({ n: 5, enough: true, configuredMargin: 0.35, suggestedMargin: 0.5 });
  expect(fotoAlta.medianAbs).toBeCloseTo(0.3);
  expect(fotoAlta.p90Abs).toBeCloseTo(0.46);
  expect(fotoAlta.medianSigned).toBeCloseTo(0.3);
  const textoBaja = r.groups.find((g) => g.source === 'texto' && g.bucket === 'baja')!;
  expect(textoBaja).toMatchObject({ n: 2, enough: false, configuredMargin: 0.5, suggestedMargin: null });
  expect(textoBaja.medianSigned).toBeCloseTo(-0.25);
});

it('compara contra los gramos propuestos con cal_factor', () => {
  const r = buildAccuracyReport([
    row({ ai_grams: 100, cal_factor: 1.2, grams: 120 }), // propuesta 120, sin editar
    row({ ai_grams: 100, cal_factor: 1.2, grams: 150 }), // propuesta 120, +25 %
  ]);
  expect(r.unchanged).toBe(1);
  expect(r.correctedSamples).toBe(1);
  expect(r.groups[0].medianSigned).toBeCloseTo(0.25);
});
