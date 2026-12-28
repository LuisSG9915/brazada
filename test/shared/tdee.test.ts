import { it, expect } from 'vitest';
import {
  measuredTdee,
  mondayOf,
  nextTdee,
  tdeeConfidence,
  trendSeries,
  weekIsValid,
  weightSlope,
} from '../../src/shared/tdee';
import { dailyTargets, type WorkoutInput } from '../../src/shared/targets';
import { addDays } from '../../src/shared/dates';

it('lunes de la semana', () => {
  expect(mondayOf('2026-12-09')).toBe('2026-12-07');
  expect(mondayOf('2026-12-07')).toBe('2026-12-07');
  expect(mondayOf('2026-12-13')).toBe('2026-12-07');
});

it('tendencia: interpola los días sin pesaje y aplica α = 0.1', () => {
  const t = trendSeries(
    [
      { date: '2026-12-01', kg: 80 },
      { date: '2026-12-03', kg: 82 },
    ],
    '2026-12-05',
  );
  expect(t.get('2026-12-01')).toBe(80);
  expect(t.get('2026-12-02')).toBeCloseTo(80.1, 5); // crudo interpolado 81
  expect(t.get('2026-12-03')).toBeCloseTo(80.29, 5); // crudo 82
  expect(t.get('2026-12-04')).toBeCloseTo(80.29 + 0.1 * (82 - 80.29), 5); // sin pesajes después: mantiene 82
  expect(t.has('2026-11-30')).toBe(false);
});

it('tendencia constante y sin datos', () => {
  const t = trendSeries([{ date: '2026-12-01', kg: 80 }], '2026-12-04');
  expect([...t.values()]).toEqual([80, 80, 80, 80]);
  expect(trendSeries([], '2026-12-04').size).toBe(0);
  expect(trendSeries([{ date: '2026-12-10', kg: 80 }], '2026-12-04').size).toBe(0);
});

it('tdee medido: ingesta − Δpeso × 7700 / días', () => {
  expect(measuredTdee(2500, 80, 80)).toBe(2500);
  expect(measuredTdee(2500, 80, 79.5)).toBeCloseTo(2500 + (0.5 * 7700) / 7, 5);
  expect(measuredTdee(2500, 80, 80.5)).toBeCloseTo(2500 - (0.5 * 7700) / 7, 5);
});

it('tdee nuevo: 70/30 con tope de ±150 kcal por semana y suelo de seguridad', () => {
  expect(nextTdee(2500, 2600)).toBe(2530);
  expect(nextTdee(2500, 4000)).toBe(2650);
  expect(nextTdee(2500, 1000)).toBe(2350);
  expect(nextTdee(1250, 0)).toBe(1200);
});

it('semana válida: ≥5 días con comidas y ≥2 pesajes', () => {
  expect(weekIsValid(5, 2)).toBe(true);
  expect(weekIsValid(4, 2)).toBe(false);
  expect(weekIsValid(7, 1)).toBe(false);
});

it('confianza según semanas válidas', () => {
  expect([0, 2, 3, 5, 6].map(tdeeConfidence)).toEqual(['baja', 'baja', 'media', 'media', 'alta']);
});

const profile = { sex: 'M' as const, heightCm: 178, goal: 'mantener' as const, protein_g_per_kg: 1.8 };
const swim: WorkoutInput & { srpe: number } = {
  kind: 'swim',
  rpe: 6,
  durationMin: 60,
  movingMin: 45,
  stroke: 'crol',
  srpe: 360,
};

it('metas con TDEE adaptativo: sustituye la fórmula y suma solo el ejercicio del día', () => {
  const formula = dailyTargets({ profile, weightKg: 80, age: 35, workouts: [] });
  expect(formula.basis.tdee_source).toBe('formula');
  const rest = dailyTargets({
    profile,
    weightKg: 80,
    age: 35,
    workouts: [],
    adaptive: { tdeeKcal: 2800, exerciseAvgKcal: 200 },
  });
  expect(rest.kcal).toBe(2600);
  expect(rest.basis.tdee_source).toBe('adaptive');
  const withSwim = dailyTargets({
    profile,
    weightKg: 80,
    age: 35,
    workouts: [swim],
    adaptive: { tdeeKcal: 2800, exerciseAvgKcal: 200 },
  });
  const exercise = withSwim.basis.exercise_kcal as number;
  expect(withSwim.kcal).toBeCloseTo(2600 + exercise, -1);
  expect(withSwim.kcal).toBeGreaterThan(rest.kcal);
});

it('el ajuste por objetivo y el suelo de mantenimiento siguen aplicando con TDEE adaptativo', () => {
  const lose = dailyTargets({
    profile: { ...profile, goal: 'perder' },
    weightKg: 80,
    age: 35,
    workouts: [],
    adaptive: { tdeeKcal: 2800, exerciseAvgKcal: 200 },
  });
  expect(lose.kcal).toBe(Math.round(2600 * 0.85));
  const floor = dailyTargets({
    profile,
    weightKg: 80,
    age: 35,
    workouts: [],
    adaptive: { tdeeKcal: 1300, exerciseAvgKcal: 900 },
  });
  expect(floor.kcal).toBe(1500);
  expect(floor.basis).toMatchObject({ safety_floor: 1500, safety_floor_applied: true });
});

it('al empezar a bajar de peso mide la pérdida real, no la de la media móvil', () => {
  // 0.1 kg al día durante 3 semanas desde el primer pesaje.
  const w = Array.from({ length: 11 }, (_, i) => ({ date: addDays('2026-11-01', i * 2), kg: 80 - i * 0.2 }));
  expect(weightSlope(w, '2026-11-21')).toBeCloseTo(-0.1, 5);
  const trend = trendSeries(w, '2026-11-21');
  expect((trend.get('2026-11-21')! - trend.get('2026-11-14')!) / 7).toBeGreaterThan(-0.095);
  expect(weightSlope(w.slice(-2), '2026-11-21')).toBeNull();
});
