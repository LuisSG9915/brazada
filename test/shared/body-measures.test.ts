import { describe, it, expect } from 'vitest';
import { MEASURES, latestWithChange, measureDays, parseMeasure } from '../../src/shared/body-measures';
import { weekReview } from '../../src/shared/weekly-review';
import { addDays } from '../../src/shared/dates';

const waist = MEASURES[0];
describe('parseMeasure', () => {
  it('vacío es null; coma decimal y redondeo a 1 decimal', () => {
    expect(parseMeasure(waist, '  ')).toBeNull();
    expect(parseMeasure(waist, '82,46')).toBe(82.5);
  });
  it('fuera de rango o texto inválido lanza con la etiqueta', () => {
    expect(() => parseMeasure(waist, '10')).toThrow(/Cintura/);
    expect(() => parseMeasure(MEASURES[3], '500')).toThrow(/Brazo/);
    expect(() => parseMeasure(waist, 'abc')).toThrow('Cintura: escribe un número, como 82.5');
    expect(() => parseMeasure(waist, '88,,5')).toThrow('Cintura: escribe un número, como 82.5');
  });
});

describe('latestWithChange', () => {
  const rows = [
    { local_date: '2026-11-01', waist_cm: 90 },
    { local_date: '2026-12-01', waist_cm: 88.5, hip_cm: 100 },
    { local_date: '2026-12-10', waist_cm: null, hip_cm: 99 },
    { local_date: '2026-12-15', waist_cm: 87, deleted_at: '2026-12-16T00:00:00Z' },
  ];
  it('usa la última válida, ignora borradas y calcula el cambio contra la anterior', () => {
    expect(latestWithChange(rows, 'waist_cm')).toEqual({ value: 88.5, date: '2026-12-01', change: -1.5 });
    expect(latestWithChange(rows, 'hip_cm')).toEqual({ value: 99, date: '2026-12-10', change: -1 });
  });
  it('sin datos es null; con un solo valor no hay cambio', () => {
    expect(latestWithChange(rows, 'chest_cm')).toBeNull();
    expect(latestWithChange([{ local_date: '2026-12-01', arm_cm: 30 }], 'arm_cm')?.change).toBeNull();
  });
});

describe('varias mediciones el mismo día', () => {
  const rows = [
    { local_date: '2026-12-01', waist_cm: 90, updated_at: '2026-12-01T10:00:00Z' },
    { local_date: '2026-12-08', waist_cm: 88, hip_cm: 99, updated_at: '2026-12-08T11:00:00Z' },
    { local_date: '2026-12-08', waist_cm: 89, updated_at: '2026-12-08T09:00:00Z' },
    { local_date: '2026-12-08', waist_cm: null, arm_cm: 30, updated_at: '2026-12-08T12:00:00Z' },
  ];
  it('cuenta un valor por día, el más nuevo, y compara con el día anterior', () => {
    for (const list of [rows, [...rows].reverse()])
      expect(latestWithChange(list, 'waist_cm')).toEqual({ value: 88, date: '2026-12-08', change: -2 });
  });
  it('el historial junta cada día, sin borradas ni filas que solo tienen peso', () => {
    const extra = [
      { local_date: '2026-12-09', weight_kg: 70 },
      { local_date: '2026-12-10', waist_cm: 70, deleted_at: 'x' },
    ];
    expect(measureDays([...rows, ...extra])).toEqual([
      { date: '2026-12-08', values: { waist_cm: 88, hip_cm: 99, arm_cm: 30 } },
      { date: '2026-12-01', values: { waist_cm: 90 } },
    ]);
  });
});

describe('modo suave', () => {
  const END = '2026-12-13';
  const days = Array.from({ length: 28 }, (_, i) => ({
    date: addDays(END, i - 27),
    kcal: 2000,
    protein_g: 140,
    meals: 3,
    workouts: 0,
  }));
  const progress = {
    end: END,
    days,
    targets: { kcal: 2000, protein_g: 140 },
    weights: [
      { date: '2026-12-01', kg: 70 },
      { date: '2026-12-12', kg: 70.1 },
    ],
    totals: { logged_days: 28, workouts: 0, swim_m: 0 },
  };
  it('con cintura -1 cm, peso estable y buena proteína marca recomposición, salvo en modo suave', () => {
    expect(weekReview(progress as never, { waist_delta_cm: -1 }).recomposition_signal).toBe(true);
    const g = weekReview(progress as never, { waist_delta_cm: -1, gentle: true });
    expect(g.recomposition_signal).toBe(false);
    expect(g.highlights.join(' ')).not.toMatch(/cintura/i);
  });
});

import { forGentleMode } from '../../src/shared/findings';
describe('forGentleMode (hallazgos)', () => {
  const f = (id: string) => ({ id, title: id, detail: '', samples: 10 });
  it('quita calorías, nutrientes, cuerpo y horarios de comida; deja sueño, hidratación y VFC', () => {
    const kept = forGentleMode(
      [
        'sueno_calorias',
        'entreno_calorias',
        'recomposicion_corporal',
        'cena_tardia_sueno',
        'carbs_pre_entreno',
        'sueno_vfc_alberca',
        'hidratacion_rendimiento',
        'sueno_profundo_rem_entreno',
      ].map(f),
    ).map((x) => x.id);
    expect(kept).toEqual(['sueno_vfc_alberca', 'hidratacion_rendimiento', 'sueno_profundo_rem_entreno']);
  });
});
