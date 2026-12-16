import { it, expect } from 'vitest';
import { bmr, swimMet, exerciseKcalNet, dayLoadClass, dailyTargets, plannedExerciseEstimate, otherMet } from '../../src/shared/targets';

const profile = { sex: 'M' as const, heightCm: 178, goal: 'mantener' as const, protein_g_per_kg: 1.8 };
const swim = { kind: 'swim' as const, rpe: 6, durationMin: 52, movingMin: 43, stroke: 'crol', srpe: 312 };

it('bmr Mifflin–St Jeor', () => {
  expect(bmr({ sex: 'M', weightKg: 80, heightCm: 178, age: 35 })).toBe(1742.5);
  expect(bmr({ sex: 'F', weightKg: 60, heightCm: 165, age: 30 })).toBeCloseTo(1320.25);
});

it('swimMet por RPE y estilo', () => {
  expect(swimMet(3)).toBe(4.8);
  expect(swimMet(5, 'crol')).toBe(6.5);
  expect(swimMet(5, 'dorso')).toBe(5.0);
  expect(swimMet(5, 'pecho')).toBe(5.3);
  expect(swimMet(5)).toBe(6.5);
  expect(swimMet(5, 'combinado')).toBe(6.5);
  expect(swimMet(7)).toBe(8.3);
  expect(swimMet(9)).toBe(9.8);
});

it('exerciseKcalNet natación usa tiempo en movimiento, o 75% de la duración', () => {
  expect(exerciseKcalNet({ kind: 'swim', rpe: 6, durationMin: 52, movingMin: 43, stroke: 'crol' }, 80)).toBeCloseTo(315.33, 1);
  expect(exerciseKcalNet({ kind: 'swim', rpe: 6, durationMin: 52, stroke: 'crol' }, 80)).toBeCloseTo(286, 0);
});

it('exerciseKcalNet gimnasio y otro', () => {
  expect(exerciseKcalNet({ kind: 'gym', rpe: 5, durationMin: 60 }, 80)).toBeCloseTo(200, 5);  // (3.5-1)*80*1
  expect(exerciseKcalNet({ kind: 'gym', rpe: 8, durationMin: 60 }, 80)).toBeCloseTo(320, 5);  // (5-1)*80*1
  expect(exerciseKcalNet({ kind: 'other', rpe: 5, durationMin: 30 }, 80)).toBeCloseTo(120, 5); // (4-1)*80*0.5
});

it('dayLoadClass por suma de sRPE', () => {
  expect(dayLoadClass(0)).toBe('descanso');
  expect(dayLoadClass(150)).toBe('descanso');
  expect(dayLoadClass(312)).toBe('moderado');
  expect(dayLoadClass(450)).toBe('moderado');
  expect(dayLoadClass(451)).toBe('alto');
});

it('dailyTargets día con natación', () => {
  const t = dailyTargets({ profile, weightKg: 80, age: 35, workouts: [swim] });
  expect(t).toMatchObject({ kcal: 2406, protein_g: 144, carbs_g: 314, fat_g: 64, water_ml: 3342 });
});

it('dailyTargets descanso: carbohidratos topados por kcal', () => {
  const t = dailyTargets({ profile, weightKg: 80, age: 35, workouts: [] });
  expect(t).toMatchObject({ kcal: 2091, protein_g: 144, carbs_g: 235, fat_g: 64, water_ml: 2800 });
});

it('dailyTargets aplica ajuste por objetivo', () => {
  const t = dailyTargets({ profile: { ...profile, goal: 'perder' }, weightKg: 80, age: 35, workouts: [] });
  expect(t.kcal).toBe(Math.round(2091 * 0.85));
});

it('dailyTargets con objetivo alto deja carbos en g/kg', () => {
  const t = dailyTargets({ profile: { ...profile, sex: 'M' }, weightKg: 60, age: 25, workouts: [{ ...swim, durationMin: 120, movingMin: 100, rpe: 8, srpe: 960 }] });
  // carbos objetivo alto = 8*60 = 480; ¿cabe? kcal alta → se toma el menor
  expect(t.carbs_g).toBeLessThanOrEqual(480);
  expect(t.basis).toMatchObject({ load_class: 'alto' });
});

it('dailyTargets nunca da carbohidratos negativos', () => {
  const t = dailyTargets({ profile: { sex: 'F', heightCm: 150, goal: 'perder', protein_g_per_kg: 4 }, weightKg: 45, age: 60, workouts: [] });
  expect(t.carbs_g).toBeGreaterThanOrEqual(0);
  expect(t.fat_g).toBeGreaterThanOrEqual(0);
});

it('dailyTargets nunca da grasas negativas cuando protein * 4 > kcal', () => {
  const t = dailyTargets({
    profile: { sex: 'F', heightCm: 150, goal: 'perder', protein_g_per_kg: 4 },
    weightKg: 90,
    age: 60,
    workouts: [],
    adaptive: { tdeeKcal: 1100, exerciseAvgKcal: 0 },
  });
  // kcal ≈ 935, protein = 360 g → protein * 4 = 1440 > kcal
  expect(t.protein_g * 4).toBeGreaterThan(t.kcal);
  expect(t.carbs_g).toBe(0);
  expect(t.fat_g).toBe(0);
  expect(Object.is(t.fat_g, -0)).toBe(false);
});

it('plannedExerciseEstimate estima kcal, carbs_bonus y water_ml según actividad y descanso devuelve ceros', () => {
  expect(plannedExerciseEstimate(null, 80)).toEqual({ kcal: 0, carbs_bonus: 0, water_ml: 0 });
  expect(plannedExerciseEstimate({ activity: 'descanso', minutes: 60, coach: false }, 80)).toEqual({ kcal: 0, carbs_bonus: 0, water_ml: 0 });

  const swimPlan = plannedExerciseEstimate({ activity: 'natacion', minutes: 60, coach: false }, 80);
  const swimCoach = plannedExerciseEstimate({ activity: 'natacion', minutes: 60, coach: true }, 80);
  expect(swimPlan.kcal).toBeGreaterThan(250);
  expect(swimPlan.carbs_bonus).toBeGreaterThan(30);
  expect(swimPlan.water_ml).toBe(625);
  expect(swimCoach.kcal).toBeGreaterThan(swimPlan.kcal);

  const gymPlan = plannedExerciseEstimate({ activity: 'gimnasio', minutes: 60, coach: false }, 80);
  const homePlan = plannedExerciseEstimate({ activity: 'casa', minutes: 45, coach: false }, 80);
  expect(gymPlan.kcal).toBeGreaterThan(homePlan.kcal);
  expect(gymPlan.water_ml).toBe(450);
  expect(homePlan.carbs_bonus).toBeGreaterThan(0);
});

it('otherMet futbol: 5.0 / 7.0 / 10.0 por RPE', () => {
  expect(otherMet(3, 'futbol')).toBe(5.0);
  expect(otherMet(5, 'futbol')).toBe(7.0);
  expect(otherMet(8, 'futbol')).toBe(10.0);
});
it('plannedExerciseEstimate: carrera proyecta más kcal que caminata', () => {
  const run = plannedExerciseEstimate({ activity: 'carrera', minutes: 30, coach: false }, 70);
  const walk = plannedExerciseEstimate({ activity: 'caminata', minutes: 30, coach: false }, 70);
  expect(run.kcal).toBeGreaterThan(walk.kcal);
});

it('ACTIVITY_LABEL de workout-metrics etiqueta futbol', async () => {
  const { ACTIVITY_LABEL } = await import('../../src/shared/workout-metrics');
  expect(ACTIVITY_LABEL.futbol).toBe('Fútbol');
});
