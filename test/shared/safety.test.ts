import { it, expect } from 'vitest';
import {
  ED_SCREEN_QUESTIONS,
  ageFromBirthDate,
  edScreenPositive,
  effectiveGoal,
  goalBlockedReason,
  kcalSafetyFloor,
} from '../../src/shared/safety';
import { computeWeeklyBuffer, dailyTargets } from '../../src/shared/targets';

const profile = { sex: 'M' as const, heightCm: 178, goal: 'perder' as const, protein_g_per_kg: 1.8 };

it('cribado SCOFF: positivo con 2 o más sí', () => {
  expect(ED_SCREEN_QUESTIONS).toHaveLength(5);
  expect(edScreenPositive([true, false, false, false, false])).toBe(false);
  expect(edScreenPositive([true, true, false, false, false])).toBe(true);
  expect(edScreenPositive([true, null, undefined, false, false])).toBe(false);
});

it('bloquea déficit en menores y en cribado positivo', () => {
  expect(goalBlockedReason('perder', { age: 17, edScreenPositive: false })).toBe('menor');
  expect(goalBlockedReason('recomposicion', { age: 17, edScreenPositive: false })).toBe('menor');
  expect(goalBlockedReason('perder', { age: 30, edScreenPositive: true })).toBe('cribado');
  expect(goalBlockedReason('perder', { age: 18, edScreenPositive: false })).toBeNull();
  expect(goalBlockedReason('mantener', { age: 15, edScreenPositive: true })).toBeNull();
  expect(effectiveGoal('perder', { age: 15, edScreenPositive: false })).toBe('mantener');
  expect(effectiveGoal('perder', { age: 30, edScreenPositive: false })).toBe('perder');
});

it('pisos calóricos por sexo y edad', () => {
  expect(kcalSafetyFloor('F', 30)).toBe(1200);
  expect(kcalSafetyFloor('M', 30)).toBe(1500);
  expect(kcalSafetyFloor('F', 16)).toBe(1600);
  expect(kcalSafetyFloor('M', 16)).toBe(1800);
  expect(ageFromBirthDate('2010-05-01', '2026-12-16')).toBe(16);
  expect(ageFromBirthDate(null, '2026-12-16')).toBeNull();
});

it('dailyTargets ignora el déficit de un menor y lo marca en basis', () => {
  const t = dailyTargets({ profile, weightKg: 60, age: 16, workouts: [] });
  expect(t.basis).toMatchObject({
    goal_requested: 'perder',
    goal_effective: 'mantener',
    safety_override: true,
    goal_adjust: 0,
  });
  const adult = dailyTargets({ profile, weightKg: 60, age: 30, workouts: [] });
  expect(t.kcal).toBeGreaterThan(adult.kcal);
});

it('dailyTargets ignora el déficit con cribado positivo', () => {
  const t = dailyTargets({ profile: { ...profile, ed_screen_positive: 1 }, weightKg: 80, age: 35, workouts: [] });
  expect(t.basis).toMatchObject({ goal_effective: 'mantener', safety_override: true, goal_adjust: 0 });
});

it('dailyTargets aplica el piso calórico de seguridad', () => {
  const t = dailyTargets({
    profile: { sex: 'F', heightCm: 150, goal: 'mantener', protein_g_per_kg: 1.8 },
    weightKg: 45,
    age: 60,
    workouts: [],
  });
  expect(t.kcal).toBe(1200);
  expect(t.basis).toMatchObject({ safety_floor: 1200, safety_floor_applied: true });
});

it('computeWeeklyBuffer respeta el piso calórico de seguridad', () => {
  const b = computeWeeklyBuffer({
    days: [{ date: '2026-12-14', consumedKcal: 2000, targetKcal: 1500 }],
    todayTarget: { kcal: 1400, protein_g: 80, carbs_g: 150, fat_g: 50 },
    weightKg: 60,
    kcalFloor: 1400,
  });
  expect(b.adjusted_kcal).toBeGreaterThanOrEqual(1400);
  expect(b.daily_adjust_kcal).toBe(0);
});
