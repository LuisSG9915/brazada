import type { DayPlanEntry } from './training-profile';

export type Sex = 'M' | 'F';
export type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
export type WorkoutKind = 'swim' | 'gym' | 'other';
export type LoadClass = 'descanso' | 'moderado' | 'alto';

export type WorkoutInput = {
  kind: WorkoutKind;
  rpe: number;
  durationMin: number;
  movingMin?: number | null;
  stroke?: string | null;
  /** Actividad concreta para kind 'other' (caminata, carrera, bici…). */
  activity?: string | null;
};

/** MET aproximado por actividad de tipo 'other' (Compendium of Physical Activities). */
export function otherMet(rpe: number, activity?: string | null): number {
  if (activity === 'caminata') return rpe <= 4 ? 3.0 : rpe <= 6 ? 3.8 : 5.0;
  if (activity === 'carrera') return rpe <= 4 ? 7.0 : rpe <= 6 ? 9.0 : 11.0;
  if (activity === 'bici') return rpe <= 4 ? 5.5 : rpe <= 6 ? 7.5 : 10.0;
  return 4;
}

/** Mifflin–St Jeor. */
export function bmr(p: { sex: Sex; weightKg: number; heightCm: number; age: number }): number {
  return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'M' ? 5 : -161);
}

/** MET de natación según RPE y estilo (spec §6.2). */
export function swimMet(rpe: number, stroke?: string | null): number {
  if (rpe <= 3) return 4.8;
  if (rpe < 7) return stroke === 'dorso' ? 5.0 : stroke === 'pecho' ? 5.3 : 6.5;
  if (rpe < 9) return 8.3;
  return 9.8;
}

/** kcal netas = (MET − 1) · kg · horas efectivas. */
export function exerciseKcalNet(w: WorkoutInput, weightKg: number): number {
  if (w.kind === 'swim') {
    const minutes = w.movingMin ?? w.durationMin * 0.75;
    return (swimMet(w.rpe, w.stroke) - 1) * weightKg * (minutes / 60);
  }
  const met = w.kind === 'gym' ? (w.rpe <= 5 ? 3.5 : 5.0) : otherMet(w.rpe, w.activity);
  return (met - 1) * weightKg * (w.durationMin / 60);
}

export function dayLoadClass(srpeSum: number): LoadClass {
  if (srpeSum <= 150) return 'descanso';
  if (srpeSum <= 450) return 'moderado';
  return 'alto';
}

export const CARBS_G_PER_KG: Record<LoadClass, number> = { descanso: 4, moderado: 6, alto: 8 };
export const GOAL_ADJUST: Record<Goal, number> = {
  perder: -0.15, recomposicion: -0.075, mantener: 0, rendimiento: 0, ganar: 0.075,
};
/** Mantenimiento sin ejercicio nunca baja de esto cuando se usa el TDEE adaptativo. */
const MIN_MAINTENANCE_KCAL = 1100;
export const FAT_MIN_G_PER_KG = 0.8;
export const WATER_ML_PER_KG = 35;
export const WATER_ML_PER_SWIM_HOUR = 625;

export type DailyTargets = {
  kcal: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number;
  basis: Record<string, unknown>;
};

export function dailyTargets(input: {
  profile: { sex: Sex; heightCm: number; goal: Goal; protein_g_per_kg: number };
  weightKg: number;
  age: number;
  workouts: (WorkoutInput & { srpe: number })[];
  /** TDEE adaptativo (§6.3): sustituye a `BMR × 1.2 + ejercicio promedio`; se le suma solo el ejercicio del día. */
  adaptive?: { tdeeKcal: number; exerciseAvgKcal: number } | null;
}): DailyTargets {
  const { profile, weightKg: kg, age, workouts, adaptive } = input;
  const base = bmr({ sex: profile.sex, weightKg: kg, heightCm: profile.heightCm, age });
  const exercise = workouts.reduce((s, w) => s + exerciseKcalNet(w, kg), 0);
  const loadClass = dayLoadClass(workouts.reduce((s, w) => s + w.srpe, 0));
  const adjust = GOAL_ADJUST[profile.goal];

  const maintenance = adaptive
    ? Math.max(MIN_MAINTENANCE_KCAL, adaptive.tdeeKcal - adaptive.exerciseAvgKcal) + exercise
    : base * 1.2 + exercise;
  const kcal = Math.round(maintenance * (1 + adjust));
  const protein = Math.round(profile.protein_g_per_kg * kg);
  const fatMin = FAT_MIN_G_PER_KG * kg;
  const carbs = Math.max(0, Math.round(Math.min(CARBS_G_PER_KG[loadClass] * kg, (kcal - protein * 4 - fatMin * 9) / 4)));
  const fat = Math.max(0, Math.round((kcal - protein * 4 - carbs * 4) / 9));
  const swimMinutes = workouts.filter((w) => w.kind === 'swim').reduce((s, w) => s + w.durationMin, 0);
  const water = Math.round(WATER_ML_PER_KG * kg + (WATER_ML_PER_SWIM_HOUR * swimMinutes) / 60);

  return {
    kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, water_ml: water,
    basis: { bmr: base, tdee_source: adaptive ? 'adaptive' : 'formula', exercise_kcal: Math.round(exercise), load_class: loadClass, goal_adjust: adjust, weight_kg: kg },
  };
}

export type PlannedExerciseEstimate = {
  kcal: number;
  carbs_bonus: number;
  water_ml: number;
};

/** Estima kcal, carbohidratos extra y agua para una sesión planeada del horario antes de registrarla. */
export function plannedExerciseEstimate(
  plan: DayPlanEntry | null | undefined,
  weightKg: number,
): PlannedExerciseEstimate {
  if (!plan || plan.activity === 'descanso' || plan.minutes <= 0 || weightKg <= 0) {
    return { kcal: 0, carbs_bonus: 0, water_ml: 0 };
  }
  const hours = plan.minutes / 60;
  let kcal = 0;
  let carbShare = 0.5;
  let waterPerHour = 400;

  if (plan.activity === 'natacion') {
    kcal = exerciseKcalNet({ kind: 'swim', rpe: plan.coach ? 7 : 6, durationMin: plan.minutes, stroke: 'crol' }, weightKg);
    carbShare = 0.6;
    waterPerHour = WATER_ML_PER_SWIM_HOUR;
  } else if (plan.activity === 'gimnasio') {
    kcal = exerciseKcalNet({ kind: 'gym', rpe: plan.coach ? 7 : 6, durationMin: plan.minutes }, weightKg);
    carbShare = 0.5;
    waterPerHour = 450;
  } else if (plan.activity === 'casa') {
    kcal = exerciseKcalNet({ kind: 'gym', rpe: 5, durationMin: plan.minutes }, weightKg);
    carbShare = 0.45;
    waterPerHour = 350;
  } else {
    kcal = exerciseKcalNet({ kind: 'other', activity: 'caminata', rpe: 4, durationMin: plan.minutes }, weightKg);
    carbShare = 0.4;
    waterPerHour = 300;
  }

  const roundedKcal = Math.round(kcal);
  return {
    kcal: roundedKcal,
    carbs_bonus: Math.round((roundedKcal * carbShare) / 4),
    water_ml: Math.round(waterPerHour * hours),
  };
}
