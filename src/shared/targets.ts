import type { DayPlanEntry } from './training-profile';
import { bmiOf, effectiveGoal, kcalSafetyFloor } from './safety';
import { hasPregnancyOrLactation, parseConditions } from './clinical';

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
  /** Kcal que midió el reloj en este entreno; solo sirven para no contarlo dos veces en la actividad del día. */
  kcalDevice?: number | null;
};

/** MET aproximado por actividad de tipo 'other' (Compendium of Physical Activities). */
export function otherMet(rpe: number, activity?: string | null): number {
  if (activity === 'caminata') return rpe <= 4 ? 3.0 : rpe <= 6 ? 3.8 : 5.0;
  if (activity === 'carrera') return rpe <= 4 ? 7.0 : rpe <= 6 ? 9.0 : 11.0;
  if (activity === 'bici') return rpe <= 4 ? 5.5 : rpe <= 6 ? 7.5 : 10.0;
  if (activity === 'futbol') return rpe <= 4 ? 5.0 : rpe <= 6 ? 7.0 : 10.0;
  // Elíptica, remo, escaladora o cuerda: valores prudentes, porque la máquina exacta no llega aquí.
  if (activity === 'cardio') return rpe <= 4 ? 5.0 : rpe <= 6 ? 7.0 : 8.5;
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
  perder: -0.15,
  recomposicion: -0.075,
  mantener: 0,
  rendimiento: 0,
  ganar: 0.075,
};
/** Mantenimiento sin ejercicio nunca baja de esto cuando se usa el TDEE adaptativo. */
const MIN_MAINTENANCE_KCAL = 1100;
/** Tope de kcal por actividad diaria: algunos relojes sobreestiman mucho. */
export const MAX_ACTIVE_EXTRA_KCAL = 800;
export const FAT_MIN_G_PER_KG = 0.8;
export const WATER_ML_PER_KG = 35;
/** Enfermedad renal: proteína conservadora (g/kg) y sin meta de agua; el ajuste real lo define su profesional. */
export const RENAL_PROTEIN_G_PER_KG = 0.8;
export const WATER_ML_PER_SWIM_HOUR = 625;
/** Recarga de carbohidratos tras déficit energético severo de 3 días (g/kg extra). */
export const CARB_RELOAD_G_PER_KG = 1;

/** Kcal de recarga guardadas en `basis` (para excluirlas al medir el balance y no realimentar el déficit). */
export function carbReloadKcal(basisJson: string | null | undefined): number {
  if (!basisJson) return 0;
  try {
    const v = (JSON.parse(basisJson) as { carb_reload_kcal?: unknown }).carb_reload_kcal;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

/** Kcal que un plan sumó a la meta guardada de un día. */
export function plannedKcal(basisJson: string | null | undefined): number {
  if (!basisJson) return 0;
  try {
    const v = (JSON.parse(basisJson) as { planned_exercise_kcal?: unknown }).planned_exercise_kcal;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

const REFERENCE_BMI = 30;
/**
 * Peso para calcular proteína, grasa y agua. Sobre un IMC de 30 solo cuenta una cuarta parte del exceso: con el peso
 * total, la proteína y la grasa mínima se llevarían casi todas las kcal y dejarían los carbohidratos en cero.
 */
export function referenceWeight(weightKg: number, heightCm: number): number {
  const top = REFERENCE_BMI * (heightCm / 100) ** 2;
  return weightKg <= top || !(top > 0) ? weightKg : top + 0.25 * (weightKg - top);
}

export type DailyTargets = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  water_ml: number;
  basis: Record<string, unknown>;
};

export function dailyTargets(input: {
  profile: {
    sex: Sex;
    heightCm: number;
    goal: Goal;
    protein_g_per_kg: number;
    ed_screen_positive?: number | boolean | null;
    /** JSON de condiciones clínicas (embarazo, lactancia, etc.). */
    conditions?: string | null;
  };
  weightKg: number;
  age: number;
  workouts: (WorkoutInput & { srpe: number })[];
  /** TDEE adaptativo (§6.3): sustituye a `BMR × 1.2 + ejercicio promedio`; se le suma solo el ejercicio del día. */
  adaptive?: { tdeeKcal: number; exerciseAvgKcal: number } | null;
  /** Kcal activas de todo el día según el reloj (incluyen los entrenos). */
  activeKcal?: number | null;
  /** Kcal de la sesión planeada que se suman aparte a la meta. */
  plannedKcal?: number;
}): DailyTargets {
  const { profile, weightKg: kg, age, workouts, adaptive } = input;
  const base = bmr({ sex: profile.sex, weightKg: kg, heightCm: profile.heightCm, age });
  const exercise = workouts.reduce((s, w) => s + exerciseKcalNet(w, kg), 0);
  const loadClass = dayLoadClass(workouts.reduce((s, w) => s + w.srpe, 0));
  const safetyCtx = {
    age,
    edScreenPositive: profile.ed_screen_positive === 1 || profile.ed_screen_positive === true,
    pregnantOrLactating: hasPregnancyOrLactation(parseConditions(profile.conditions)),
    bmi: bmiOf(kg, profile.heightCm),
  };
  const goal = effectiveGoal(profile.goal, safetyCtx);
  const adjust = GOAL_ADJUST[goal];

  const baseNoExercise = adaptive
    ? Math.max(MIN_MAINTENANCE_KCAL, adaptive.tdeeKcal - adaptive.exerciseAvgKcal)
    : base * 1.2;
  // Del reloj solo suma lo que la meta aún no trae: ni los entrenos, ni el plan, ni la actividad habitual ya incluida.
  const included =
    Math.max(base * 0.2, baseNoExercise - base) +
    (input.plannedKcal ?? 0) +
    workouts.reduce((s, w) => s + Math.max(exerciseKcalNet(w, kg), w.kcalDevice ?? 0), 0);
  const activeExtra = Math.round(Math.min(MAX_ACTIVE_EXTRA_KCAL, Math.max(0, (input.activeKcal ?? 0) - included)));
  const maintenance = baseNoExercise + exercise + activeExtra;
  const rawKcal = Math.round(maintenance * (1 + adjust));
  const safetyFloor = kcalSafetyFloor(profile.sex, age);
  const kcal = Math.max(rawKcal, safetyFloor);
  const refKg = referenceWeight(kg, profile.heightCm);
  const renal = parseConditions(profile.conditions).includes('renal');
  const protein = Math.round(
    (renal ? Math.min(profile.protein_g_per_kg, RENAL_PROTEIN_G_PER_KG) : profile.protein_g_per_kg) * refKg,
  );
  const fatMin = FAT_MIN_G_PER_KG * refKg;
  const carbs = Math.max(
    0,
    Math.round(Math.min(CARBS_G_PER_KG[loadClass] * refKg, (kcal - protein * 4 - fatMin * 9) / 4)),
  );
  const fat = Math.max(0, Math.round((kcal - protein * 4 - carbs * 4) / 9));
  const swimMinutes = workouts.filter((w) => w.kind === 'swim').reduce((s, w) => s + w.durationMin, 0);
  // 0 = sin meta de agua (la UI lo trata como sin objetivo).
  const water = renal ? 0 : Math.round(WATER_ML_PER_KG * refKg + (WATER_ML_PER_SWIM_HOUR * swimMinutes) / 60);

  return {
    kcal,
    protein_g: protein,
    carbs_g: carbs,
    fat_g: fat,
    water_ml: water,
    basis: {
      bmr: base,
      tdee_source: adaptive ? 'adaptive' : 'formula',
      exercise_kcal: Math.round(exercise),
      load_class: loadClass,
      goal_adjust: adjust,
      goal_requested: profile.goal,
      goal_effective: goal,
      weight_kg: kg,
      safety_floor: safetyFloor,
      safety_override: goal !== profile.goal,
      safety_floor_applied: kcal > rawKcal,
      ...(activeExtra > 0 ? { active_extra_kcal: activeExtra } : {}),
    },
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
  let kcal: number;
  let carbShare: number;
  let waterPerHour: number;

  if (plan.activity === 'natacion') {
    kcal = exerciseKcalNet(
      { kind: 'swim', rpe: plan.coach ? 7 : 6, durationMin: plan.minutes, stroke: 'crol' },
      weightKg,
    );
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
    kcal = exerciseKcalNet({ kind: 'other', activity: plan.activity, rpe: 4, durationMin: plan.minutes }, weightKg);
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

export type WeeklyBufferDay = {
  date: string;
  consumedKcal: number;
  targetKcal: number;
};

export type WeeklyBufferInput = {
  /** Días registrados previos en la ventana rodante (hasta 6 días antes de hoy). */
  days: WeeklyBufferDay[];
  /** Meta base de hoy. */
  todayTarget: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
  /** Peso corporal en kg para proteger el piso de grasa (FAT_MIN_G_PER_KG * weightKg). */
  weightKg: number;
  /** Días sobre los que se redistribuye suavemente el ajuste (default 3, rango 1–6). */
  remainingDays?: number;
  /** Tope diario de ajuste en kcal (default 200, acotado a 150–250 kcal/día). */
  maxDailyAdjustKcal?: number;
  /** Piso calórico de seguridad (además del piso de proteína y grasa). */
  kcalFloor?: number;
};

export type WeeklyBuffer = {
  /** Suma de (consumido - meta) en los días válidos de la ventana rodante. */
  delta_kcal: number;
  /** Cantidad de días válidos incluidos. */
  days_counted: number;
  /** Ajuste suave sugerido para hoy en kcal (negativo si hubo superávit, positivo si hubo déficit). */
  daily_adjust_kcal: number;
  /** Meta calórica ajustada para hoy respetando pisos de proteína y grasa. */
  adjusted_kcal: number;
  /** Carbohidratos ajustados para absorber el colchón. */
  adjusted_carbs_g: number;
  /** Proteína intacta (>= piso). */
  protein_g: number;
  /** Grasa respetando piso >= FAT_MIN_G_PER_KG * weightKg. */
  fat_g: number;
  /** Días sobre los que se distribuye el colchón. */
  remaining_days: number;
  /** True solo cuando el ajuste merece mostrarse (al menos 2 días y |ajuste| >= 40 kcal). */
  meaningful: boolean;
  /** Mensaje breve y sin culpa para la UI (null si !meaningful). */
  message: string | null;
};

const WEEKLY_BUFFER_MIN_DAYS = 2;
const WEEKLY_BUFFER_MIN_DISPLAY_KCAL = 40;
const WEEKLY_BUFFER_MIN_CAP = 150;
const WEEKLY_BUFFER_MAX_CAP = 250;
const WEEKLY_BUFFER_DEFAULT_CAP = 200;
const WEEKLY_BUFFER_DEFAULT_REMAINING_DAYS = 3;

/**
 * Colchón calórico semanal rodante: calcula el delta de los últimos días vs meta
 * y reparte un ajuste suave (tope ±150–250 kcal/día) protegiendo estrictamente
 * los pisos de proteína y grasa.
 */
export function computeWeeklyBuffer(input: WeeklyBufferInput): WeeklyBuffer {
  const { days, todayTarget, weightKg } = input;
  const remainingDays = Math.max(
    1,
    Math.min(6, Math.round(input.remainingDays ?? WEEKLY_BUFFER_DEFAULT_REMAINING_DAYS)),
  );
  const cap = Math.max(
    WEEKLY_BUFFER_MIN_CAP,
    Math.min(WEEKLY_BUFFER_MAX_CAP, Math.round(input.maxDailyAdjustKcal ?? WEEKLY_BUFFER_DEFAULT_CAP)),
  );

  const validDays = days
    .filter(
      (d) => Number.isFinite(d.consumedKcal) && Number.isFinite(d.targetKcal) && d.consumedKcal > 0 && d.targetKcal > 0,
    )
    .slice(-6);

  const proteinG = Math.max(0, Math.round(todayTarget.protein_g));
  const baseCarbsG = Math.max(0, Math.round(todayTarget.carbs_g));
  const baseFatG = Math.max(0, Math.round(todayTarget.fat_g));
  const baseKcal = Math.max(0, Math.round(todayTarget.kcal));
  const fatFloorG = Math.max(0, Math.ceil(FAT_MIN_G_PER_KG * Math.max(0, weightKg)));

  if (validDays.length === 0) {
    return {
      delta_kcal: 0,
      days_counted: 0,
      daily_adjust_kcal: 0,
      adjusted_kcal: baseKcal,
      adjusted_carbs_g: baseCarbsG,
      protein_g: proteinG,
      fat_g: baseFatG,
      remaining_days: remainingDays,
      meaningful: false,
      message: null,
    };
  }

  const deltaKcal = Math.round(validDays.reduce((s, d) => s + (d.consumedKcal - d.targetKcal), 0));
  const rawAdjust = -deltaKcal / remainingDays;
  const clampedAdjust = Math.max(-cap, Math.min(cap, Math.round(rawAdjust)));

  // Piso calórico estricto para proteger proteína y grasa mínima (y el piso de seguridad si se indica).
  const floorKcal = Math.max(proteinG * 4 + fatFloorG * 9, input.kcalFloor ?? 0);
  let adjustedKcal = baseKcal;
  let dailyAdjust = 0;

  if (clampedAdjust < 0) {
    if (baseKcal > floorKcal) {
      adjustedKcal = Math.max(floorKcal, baseKcal + clampedAdjust);
      dailyAdjust = adjustedKcal - baseKcal;
    }
  } else if (clampedAdjust > 0) {
    adjustedKcal = baseKcal + clampedAdjust;
    dailyAdjust = clampedAdjust;
  }

  let adjustedCarbsG = baseCarbsG;
  let adjustedFatG = baseFatG;

  if (dailyAdjust > 0) {
    adjustedCarbsG = baseCarbsG + Math.round(dailyAdjust / 4);
  } else if (dailyAdjust < 0) {
    const kcalToCut = -dailyAdjust;
    const carbCutG = Math.min(baseCarbsG, Math.round(kcalToCut / 4));
    adjustedCarbsG = Math.max(0, baseCarbsG - carbCutG);
    const remainingCutKcal = Math.max(0, kcalToCut - carbCutG * 4);
    const maxFatCutG = Math.max(0, baseFatG - fatFloorG);
    const fatCutG = Math.min(maxFatCutG, Math.round(remainingCutKcal / 9));
    adjustedFatG = Math.max(Math.min(baseFatG, fatFloorG), baseFatG - fatCutG);
  }

  // Normalizar -0 a 0
  if (dailyAdjust === 0) dailyAdjust = 0;

  const meaningful =
    validDays.length >= WEEKLY_BUFFER_MIN_DAYS && Math.abs(dailyAdjust) >= WEEKLY_BUFFER_MIN_DISPLAY_KCAL;
  let message: string | null = null;
  if (meaningful) {
    if (dailyAdjust > 0) {
      message = `Colchón semanal: +${dailyAdjust} kcal disponibles hoy para equilibrar tu semana con calma.`;
    } else {
      message = `Colchón semanal: ${dailyAdjust} kcal suaves hoy para equilibrar la semana, cuidando tu proteína.`;
    }
  }

  return {
    delta_kcal: deltaKcal === 0 ? 0 : deltaKcal,
    days_counted: validDays.length,
    daily_adjust_kcal: dailyAdjust,
    adjusted_kcal: adjustedKcal,
    adjusted_carbs_g: adjustedCarbsG,
    protein_g: proteinG,
    fat_g: adjustedFatG,
    remaining_days: remainingDays,
    meaningful,
    message,
  };
}
