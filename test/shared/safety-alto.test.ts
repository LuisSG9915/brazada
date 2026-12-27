import { describe, expect, it } from 'vitest';
import { bmiOf, goalBlockedReason } from '../../src/shared/safety';
import { dailyTargets } from '../../src/shared/targets';

describe('IMC bajo bloquea déficit', () => {
  it('bmiOf', () => expect(bmiOf(50, 175)).toBeCloseTo(16.3, 1));
  it('bloquea perder con IMC < 18.5', () =>
    expect(goalBlockedReason('perder', { age: 30, edScreenPositive: false, bmi: 17 })).toBe('bajo_peso'));
  it('permite perder con IMC normal o desconocido', () => {
    expect(goalBlockedReason('perder', { age: 30, edScreenPositive: false, bmi: 24 })).toBeNull();
    expect(goalBlockedReason('perder', { age: 30, edScreenPositive: false, bmi: null })).toBeNull();
  });
});

describe('renal en metas', () => {
  const base = { sex: 'M' as const, heightCm: 175, goal: 'mantener' as const, protein_g_per_kg: 1.8 };
  const run = (conditions: string | null) =>
    dailyTargets({ profile: { ...base, conditions }, weightKg: 80, age: 35, workouts: [] });
  it('limita proteína y quita meta de agua', () => {
    const r = run(JSON.stringify(['renal']));
    expect(r.protein_g).toBe(64);
    expect(r.water_ml).toBe(0);
  });
  it('sin renal conserva proteína y agua', () => {
    const r = run(null);
    expect(r.protein_g).toBe(144);
    expect(r.water_ml).toBeGreaterThan(0);
  });
});
