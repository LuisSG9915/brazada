import { describe, it, expect } from 'vitest';
import {
  findPatterns,
  hedgesG,
  isStatisticallyMeaningful,
  welchTTest,
  type FindingDay,
} from '../../src/shared/findings';
import { weekReview } from '../../src/shared/weekly-review';
import { addDays } from '../../src/shared/dates';
import type { Progress, ProgressDay } from '../../src/shared/progress';

const START = '2026-09-14'; // lunes
const build = (n: number, f: (i: number, date: string) => Partial<FindingDay>): FindingDay[] =>
  Array.from({ length: n }, (_, i) => {
    const date = addDays(START, i);
    return { date, kcal: 2000, protein_g: 120, meals: 3, workouts: 0, sleep_h: null, ...f(i, date) };
  });

describe('estadística pura (Hedges g + Welch t-test)', () => {
  it('rechaza falsos positivos con muestras pequeñas (n=5) y varianza alta', () => {
    // Media A = 2300, Media B = 2000 (300 kcal de diferencia), pero con ruido enorme
    const noisyA = [1500, 1800, 2100, 2500, 3600];
    const noisyB = [1600, 1900, 2000, 2100, 2400];
    const { p } = welchTTest(noisyA, noisyB);
    expect(p).toBeGreaterThan(0.05);
    expect(isStatisticallyMeaningful(noisyA, noisyB)).toBe(false);

    // En findPatterns tampoco debe emitir entreno_calorias por ruido
    const days = build(10, (i) => (i < 5 ? { workouts: 1, kcal: noisyA[i] } : { workouts: 0, kcal: noisyB[i - 5] }));
    expect(findPatterns(days).map((f) => f.id)).not.toContain('entreno_calorias');
  });

  it('acepta diferencias claras y consistentes (|g| >= 0.5 y p < 0.05)', () => {
    const high = [2380, 2410, 2390, 2430, 2400, 2420];
    const low = [1980, 2010, 1995, 2020, 2005, 1990];
    expect(Math.abs(hedgesG(high, low))).toBeGreaterThan(5);
    const { p } = welchTTest(high, low);
    expect(p).toBeLessThan(0.001);
    expect(isStatisticallyMeaningful(high, low)).toBe(true);
  });

  it('maneja varianza cero en fixtures sintéticos sin NaN', () => {
    expect(hedgesG([10, 10, 10, 10, 10], [10, 10, 10, 10, 10])).toBe(0);
    expect(welchTTest([10, 10, 10, 10, 10], [10, 10, 10, 10, 10]).p).toBe(1);
    expect(isStatisticallyMeaningful([10, 10, 10, 10, 10], [10, 10, 10, 10, 10])).toBe(false);
    expect(isStatisticallyMeaningful([20, 20, 20, 20, 20], [10, 10, 10, 10, 10])).toBe(true);
  });
});

it('con muchas comparaciones en datos al azar casi nunca aparece un patrón', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let hits = 0;
  for (let r = 0; r < 200; r++) {
    const xs = Array.from({ length: 20 }, () => 2000 + rnd() * 600);
    if (isStatisticallyMeaningful(xs.slice(0, 10), xs.slice(10))) hits++;
  }
  expect(hits).toBeLessThanOrEqual(4);
});

describe('sodio en alerta semanal de micronutrientes', () => {
  it('alerta sodio alto (> 2300 mg/día) en los últimos 7 días registrados', () => {
    const days = build(7, () => ({ fiber_g: 25, iron_mg: 12, sodium_mg: 2850 }));
    const f = findPatterns(days).find((x) => x.id === 'sodio_alto');
    expect(f).toBeDefined();
    expect(f!.category).toBe('micronutrientes');
    expect(f!.detail).toContain('2850 mg/día');
  });

  it('sodio alto con días incompletos: lo conocido es un mínimo, así que avisa con "al menos"', () => {
    const days = build(7, (i) => ({ fiber_g: 25, iron_mg: 12, sodium_mg: 3000, sodium_incomplete: i < 3 }));
    const f = findPatterns(days).find((x) => x.id === 'sodio_alto');
    expect(f?.detail).toContain('promediaste al menos 3000 mg/día de sodio');
    const completos = findPatterns(
      build(7, () => ({ fiber_g: 25, iron_mg: 12, sodium_mg: 3000, sodium_incomplete: false })),
    );
    expect(completos.find((x) => x.id === 'sodio_alto')?.detail).toContain('promediaste 3000 mg/día de sodio');
  });

  it('sodio bajo ignora los días incompletos: solo avisa con 5 o más días completos', () => {
    const conIncompletos = (n: number) =>
      findPatterns(
        build(7, (i) => ({
          has_swim: true,
          workouts: 1,
          fiber_g: 25,
          iron_mg: 12,
          potassium_mg: 3000,
          magnesium_mg: 350,
          sodium_mg: 900,
          sodium_incomplete: i < n,
        })),
      ).find((x) => x.id === 'micronutrientes_bajos');
    expect(conIncompletos(3)).toBeUndefined();
    expect(conIncompletos(7)).toBeUndefined();
    expect(conIncompletos(2)?.detail).toContain('sodio (900 mg/día)');
    expect(conIncompletos(0)?.detail).toContain('sodio (900 mg/día)');
  });

  it('incluye sodio bajo (< 1200 mg/día) en micronutrientes_bajos si hubo natación reciente', () => {
    const days = build(7, (i) => ({
      fiber_g: 25,
      iron_mg: 12,
      potassium_mg: 2600,
      magnesium_mg: 300,
      sodium_mg: 900,
      has_swim: i === 5,
      workouts: i === 5 ? 1 : 0,
    }));
    const f = findPatterns(days).find((x) => x.id === 'micronutrientes_bajos');
    expect(f).toBeDefined();
    expect(f!.detail).toContain('sodio (900 mg/día)');
  });
});

describe('nuevas correlaciones de timing, hidratación, sueño profundo/REM y recomposición', () => {
  it('1. carbohidratos pre-entreno vs SWOLF y RPE', () => {
    const bySwolf = build(14, (i) => ({
      workouts: 1,
      has_swim: true,
      pre_workout_carbs_g: i % 2 === 0 ? 55 + (i % 3) : 10 + (i % 2),
      swim_swolf: i % 2 === 0 ? 39 + (i % 2) * 0.4 : 43.5 + (i % 2) * 0.4,
    }));
    const fSwolf = findPatterns(bySwolf).find((x) => x.id === 'carbs_pre_entreno');
    expect(fSwolf).toBeDefined();
    expect(fSwolf!.category).toBe('entreno');
    expect(fSwolf!.title).toMatch(/SWOLF/);

    const byRpe = build(14, (i) => ({
      workouts: 1,
      pre_workout_carbs_g: i % 2 === 0 ? 60 : 5,
      workout_rpe: i % 2 === 0 ? 5.5 + (i % 2) * 0.2 : 7.8 + (i % 2) * 0.2,
    }));
    const fRpe = findPatterns(byRpe).find((x) => x.id === 'carbs_pre_entreno');
    expect(fRpe).toBeDefined();
    expect(fRpe!.detail).toContain('RPE');
  });

  it('2. hidratación (water_ml) vs SWOLF y FC en reposo', () => {
    const bySwolf = build(14, (i) => ({
      workouts: 1,
      has_swim: true,
      water_ml: i % 2 === 0 ? 2800 : 1400,
      swim_swolf: i % 2 === 0 ? 39.5 : 43.2,
    }));
    const fSwolf = findPatterns(bySwolf).find((x) => x.id === 'hidratacion_rendimiento');
    expect(fSwolf).toBeDefined();
    expect(fSwolf!.detail).toContain('SWOLF');

    const byRhr = build(14, (i) => ({
      water_ml: i % 2 === 0 ? 2900 : 1200,
      resting_hr: i % 2 === 0 ? 53 : 59,
    }));
    const fRhr = findPatterns(byRhr).find((x) => x.id === 'hidratacion_rendimiento');
    expect(fRhr).toBeDefined();
    expect(fRhr!.detail).toContain('FC en reposo');
  });

  it('3. sueño profundo + REM vs rendimiento del entreno', () => {
    const byRpe = build(14, (i) => ({
      workouts: 1,
      deep_min: i % 2 === 0 ? 95 : 45,
      rem_min: i % 2 === 0 ? 110 : 65,
      workout_rpe: i % 2 === 0 ? 5.4 : 7.6,
    }));
    const f = findPatterns(byRpe).find((x) => x.id === 'sueno_profundo_rem_entreno');
    expect(f).toBeDefined();
    expect(f!.category).toBe('sueno');
    expect(f!.detail).toContain('sueño profundo + REM');
  });

  it('4. recomposición corporal real en findings.ts y weekly-review.ts', () => {
    const days = build(28, (i) => ({
      protein_g: 145,
      weight_kg: i % 7 === 0 ? 78.0 + (i === 14 ? 0.2 : 0) : null,
      waist_cm: i === 0 ? 86.0 : i === 14 ? 85.0 : i === 27 ? 83.8 : null,
    }));
    const f = findPatterns(days).find((x) => x.id === 'recomposicion_corporal');
    expect(f).toBeDefined();
    expect(f!.category).toBe('nutricion');
    expect(f!.detail).toContain('cintura bajó');

    // En weekly-review.ts también detecta recomposición cuando cintura baja con peso estable y buena proteína
    const END = '2026-12-13';
    const pDays: ProgressDay[] = Array.from({ length: 28 }, (_, i) => ({
      date: addDays(END, i - 27),
      kcal: i >= 21 ? 2100 : 0,
      protein_g: i >= 21 ? 145 : 0,
      meals: i >= 21 ? 3 : 0,
      workouts: i >= 21 && i % 2 === 0 ? 1 : 0,
    }));
    const progress: Progress = {
      end: END,
      days: pDays,
      targets: { kcal: 2100, protein_g: 140 },
      weights: [
        { date: '2026-12-01', kg: 78.0 },
        { date: '2026-12-06', kg: 78.1 },
        { date: '2026-12-12', kg: 78.0 },
      ],
      totals: { logged_days: 20, workouts: 8, swim_m: 0 },
    };
    const rev = weekReview(progress, { waist_delta_cm: -1.0 });
    expect(rev.recomposition_signal).toBe(true);
    expect(rev.waist_delta_cm).toBe(-1.0);
    expect(rev.highlights.some((h) => /Recomposición corporal/i.test(h))).toBe(true);
    expect(rev.tip).toMatch(/recomposición corporal/i);
  });
});
