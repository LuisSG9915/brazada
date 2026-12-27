import { it, expect } from 'vitest';
import {
  badgesFor,
  bestStreak,
  currentStreak,
  smoothWeights,
  type Progress,
  type ProgressDay,
} from '../../src/shared/progress';

const mk = (meals: number[]): ProgressDay[] =>
  meals.map((m, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    kcal: 0,
    protein_g: 0,
    meals: m,
    workouts: 0,
  }));

it('la racha cuenta hacia atrás desde hoy', () => expect(currentStreak(mk([0, 1, 1, 1]))).toBe(3));
it('si hoy aún no hay registro, cuenta desde ayer', () => expect(currentStreak(mk([1, 1, 1, 0]))).toBe(3));
it('un hueco se perdona con el comodín semanal', () => expect(currentStreak(mk([1, 1, 0, 1]))).toBe(3));
it('dos huecos en 7 días rompen la racha', () => expect(currentStreak(mk([1, 1, 0, 1, 0, 1]))).toBe(2));
it('dos días vacíos seguidos rompen la racha', () => expect(currentStreak(mk([1, 1, 0, 0, 1]))).toBe(1));
it('un entreno también cuenta como día activo', () => {
  const days = mk([1, 1, 0]);
  days[2].workouts = 1;
  expect(currentStreak(days)).toBe(3);
});
it('sin comidas, racha 0', () => expect(currentStreak(mk([0, 0, 0]))).toBe(0));
it('la mejor racha de la ventana', () => expect(bestStreak(mk([1, 1, 1, 0, 1, 1]))).toBe(3));

const base: Progress = {
  end: '2026-12-10',
  days: mk([0, 0]),
  targets: null,
  weights: [],
  totals: { logged_days: 0, workouts: 0, swim_m: 0 },
};
const earned = (p: Progress) =>
  badgesFor(p)
    .filter((b) => b.earned)
    .map((b) => b.id);

it('sin actividad no hay insignias', () => expect(earned(base)).toEqual([]));
it('insignias por racha, entrenos y natación', () => {
  const p = { ...base, days: mk([1, 1, 1, 1, 1, 1, 1]), totals: { logged_days: 12, workouts: 10, swim_m: 1500 } };
  expect(earned(p)).toEqual(['first-meal', 'streak-3', 'streak-7', 'first-workout', 'workouts-10', 'swim-1k']);
});

it('suaviza el peso con promedio móvil', () => {
  const w = [80, 82, 80].map((kg, i) => ({ date: `2026-12-0${i + 1}`, kg }));
  expect(smoothWeights(w).map((x) => x.kg)).toEqual([81, 80.7, 81]);
});
