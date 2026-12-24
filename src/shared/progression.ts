import { isMobility } from './exercise-meta';
export type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
export type RepRange = { min: number; max: number; sets: number; rir: number; rest_s: number };

export const GOAL_RANGES: Record<Goal, RepRange> = {
  perder: { min: 12, max: 15, sets: 3, rir: 2, rest_s: 45 },
  mantener: { min: 8, max: 12, sets: 3, rir: 2, rest_s: 75 },
  recomposicion: { min: 6, max: 10, sets: 4, rir: 2, rest_s: 90 },
  ganar: { min: 6, max: 12, sets: 4, rir: 1, rest_s: 90 },
  rendimiento: { min: 6, max: 10, sets: 3, rir: 2, rest_s: 90 },
};

export type LoggedSet = { reps: number | null; weight_kg: number | null; rir: number | null };
export type GymPrescription = {
  sets: number; reps: number; rir: number; rest_s: number;
  weight_kg: number | null; progression_note: string | null;
  upgrade_ready?: boolean;
};

/** Salto entre un peso y el siguiente, por equipo (kg). */
export const WEIGHT_STEP: Record<string, number> = {
  barra: 2.5,
  maquinas: 5,
  poleas: 2.5,
  mancuernas: 2,
  kettlebell: 2,
};
export const BODYWEIGHT_UPGRADE: Record<string, string> = {
  'fx_Incline_Push-Up': 'ex_lagartijas',
  ex_lagartijas: 'fx_Push-Ups_With_Feet_Elevated',
  fx_Butt_Lift_Bridge: 'fx_Single_Leg_Glute_Bridge',
  fx_Bodyweight_Squat: 'ex_zancadas',
};
const MAX_BODYWEIGHT_REPS = 25;

export const foldMuscle = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Isométricos por tiempo (planchas) y estiramientos: sus "reps" son segundos y no siguen la doble progresión. */
export function isTimedExercise(ex: { id: string; name: string }): boolean {
  const name = fold(ex.name);
  return name.includes('plancha') || name.includes('colgarse') || isMobility(ex.id);
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

export function nextGymPrescription(args: {
  goal: Goal; place: string; last: LoggedSet[] | null; holdProgress: boolean; deload?: boolean;
}): GymPrescription {
  const range = GOAL_RANGES[args.goal];
  const base = { sets: range.sets, rir: range.rir, rest_s: range.rest_s };
  const logged = (args.last ?? []).filter(
    (s): s is LoggedSet & { reps: number } => s.reps != null && Number.isFinite(s.reps) && s.reps > 0,
  );
  if (logged.length === 0) {
    return { ...base, reps: range.min, weight_kg: null, progression_note: null };
  }

  const step = WEIGHT_STEP[args.place];
  const weights = step !== undefined
    ? logged.map((s) => s.weight_kg).filter((w): w is number => w != null && Number.isFinite(w) && w > 0)
    : [];
  const weight0 = step !== undefined && weights.length > 0 ? Math.max(...weights) : null;
  const workingSets = weight0 != null ? logged.filter((s) => s.weight_kg === weight0) : logged;
  const reps0 = Math.max(...workingSets.map((s) => s.reps));

  const repeat: GymPrescription = { ...base, reps: reps0, weight_kg: weight0, progression_note: null };
  if (args.deload) {
    // 36 kg en barra se queda en 35: siempre hacia abajo, a un peso que exista y nunca a 0
    // (mancuerna de 2 kg con paso de 2 se queda en 2; ahí la descarga son las series y el RIR).
    const down = step !== undefined && weight0 != null && weight0 > 0 ? Math.floor((weight0 * 0.9) / step) * step : null;
    const light = down != null && down > 0 ? down : weight0;
    const lighter = light != null && weight0 != null && light < weight0;
    return {
      ...repeat,
      weight_kg: light,
      progression_note: lighter
        ? 'Semana de descarga: menos peso y series para recuperar'
        : 'Semana de descarga: menos series y más reserva para recuperar',
    };
  }
  if (args.holdProgress) return repeat;

  const validSets = workingSets.filter((s) =>
    s.reps >= reps0 && (s.rir == null || s.rir >= range.rir));
  const completed = validSets.length === workingSets.length && validSets.length >= range.sets;
  if (!completed) return repeat;

  const withW = step !== undefined && weight0 != null ? ` con ${fmt(weight0)} kg` : '';
  const prefix = `La vez pasada ${workingSets.length}×${reps0}${withW}`;

  if (step === undefined) {
    // Peso corporal / sin peso: sube reps hasta el máximo absoluto.
    if (reps0 >= MAX_BODYWEIGHT_REPS) return { ...repeat, weight_kg: null, upgrade_ready: true };
    const reps = reps0 + 1;
    return { ...base, reps, weight_kg: null, progression_note: `${prefix} → ${reps} reps` };
  }
  if (reps0 >= range.max) {
    if (weight0 == null) return { ...base, reps: range.max, weight_kg: null, progression_note: null };
    const w = weight0 + step;
    const rirs = workingSets.map((s) => s.rir).filter((r): r is number => r != null);
    const spare = rirs.length ? ` y te sobraron ${Math.min(...rirs)}` : '';
    return { ...base, reps: range.min, weight_kg: w, progression_note: `${prefix}${spare} → ${fmt(w)} kg` };
  }
  const reps = reps0 + 1;
  return { ...base, reps, weight_kg: weight0, progression_note: `${prefix} → ${reps} reps` };
}

const round5 = (n: number) => Math.round(n / 5) * 5;

export function nextWalkMinutes(args: {
  goal: Goal; dayMinutes: number;
  lastWalks: { duration_min: number; rpe: number | null }[]; holdProgress: boolean;
}): { minutes: number; pace: 'suave' | 'ligero' | 'rapido'; note: string | null } {
  const defaultPace: 'suave' | 'ligero' =
    args.goal === 'ganar' || args.goal === 'rendimiento' ? 'suave' : 'ligero';
  if (!args.lastWalks.length) {
    const start = args.goal === 'perder' ? 40
      : args.goal === 'mantener' || args.goal === 'recomposicion' ? 30 : 20;
    return { minutes: Math.min(start, args.dayMinutes), pace: defaultPace, note: null };
  }
  const avg = args.lastWalks.reduce((a, w) => a + w.duration_min, 0) / args.lastWalks.length;
  const baseRounded = round5(avg);
  const lastWalk = args.lastWalks[args.lastWalks.length - 1];
  const tooHard = lastWalk?.rpe != null && lastWalk.rpe >= 7;
  const hold = args.holdProgress || tooHard;
  const grown = hold ? baseRounded : Math.max(round5(avg * 1.1), baseRounded);
  const minutes = Math.min(args.dayMinutes, grown);
  const lastTwo = args.lastWalks.slice(-2);
  const rapido = !hold && lastTwo.length === 2 &&
    lastTwo.every((w) => w.rpe != null && w.rpe <= 4);
  const note = minutes > baseRounded ? `Subimos de ${baseRounded} a ${minutes} min` : null;
  return { minutes, pace: rapido ? 'rapido' : defaultPace, note };
}

/** Escala el volumen de referencia de natación (la última sesión sin entrenador cuando existe). */
export function swimVolumeFactor(args: {
  last: { distance_m: number; rpe: number | null; target_rpe: number } | null; holdProgress: boolean;
}): number {
  const l = args.last;
  if (args.holdProgress || !l || l.rpe == null) return 1;
  return l.rpe <= l.target_rpe ? 1.05 : 1;
}

/** Carga semanal (sRPE) a partir de la cual una semana cuenta como alta por sí sola. */
const HIGH_WEEK_LOAD = 1500;

/**
 * ¿Toca descarga? Las 3 últimas semanas completas fueron de carga alta: ≥ 1500 u.a.,
 * o ≥ 1.15 × la media de las semanas anteriores (con una base mínima de 600).
 * `weeklyLoads` va de la más antigua a la más reciente.
 */
export function needsDeload(weeklyLoads: number[]): boolean {
  if (weeklyLoads.length < 3) return false;
  const prior = weeklyLoads.slice(0, -3).slice(-4);
  const base = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
  return weeklyLoads.slice(-3).every((l) => l >= HIGH_WEEK_LOAD || (base >= 600 && l >= base * 1.15));
}

/**
 * 1RM estimado (Epley) ajustado por RIR: `weight * (1 + (reps + rir) / 30)` cuando hay RIR.
 * Sin peso, devuelve repeticiones efectivas (`reps + rir`).
 */
export function e1rmWithRir(set: LoggedSet): number {
  const reps = set.reps != null && Number.isFinite(set.reps) && set.reps > 0 ? set.reps : 0;
  if (reps <= 0) return 0;
  const rir = set.rir != null && Number.isFinite(set.rir) ? Math.max(0, Math.min(10, set.rir)) : 0;
  const effReps = reps + rir;
  if (set.weight_kg != null && Number.isFinite(set.weight_kg) && set.weight_kg > 0) {
    return set.weight_kg * (1 + effReps / 30);
  }
  return effReps;
}

/** Mejor marca de una sesión usando e1RM ajustado por RIR. */
function sessionScore(sets: LoggedSet[]): number {
  return Math.max(0, ...sets.map(e1rmWithRir));
}

/** Más de 3 sesiones sin superar la marca (e1RM ajustado por RIR). `sessions` va de la más reciente a la más antigua. */
export function isStalled(sessions: LoggedSet[][]): boolean {
  if (sessions.length < 4) return false;
  const baseline = sessionScore(sessions[3]);
  return baseline > 0 && sessions.slice(0, 3).every((s) => sessionScore(s) <= baseline);
}

export type EffectiveSetEntry = {
  muscle_groups: string[];
  sets?: number;
  rir?: number | null;
  rpe?: number | null;
};

/** Serie efectiva (estimulante): RIR ≤ 4 (o RPE ≥ 6 si falta RIR; sin ambos se cuenta como efectiva). */
export function isEffectiveSet(entry: { rir?: number | null; rpe?: number | null }): boolean {
  if (entry.rir != null && Number.isFinite(entry.rir)) return entry.rir <= 4;
  if (entry.rpe != null && Number.isFinite(entry.rpe)) return entry.rpe >= 6;
  return true;
}

/** Cuenta series efectivas semanales (RIR ≤ 4) agregadas por grupo muscular normalizado. */
export function weeklyEffectiveSetsByMuscle(entries: EffectiveSetEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of entries) {
    if (!isEffectiveSet(e)) continue;
    const sets = e.sets != null && Number.isFinite(e.sets) && e.sets > 0 ? e.sets : 1;
    const uniqueMuscles = new Set(e.muscle_groups.map((m) => fold(m.trim())).filter(Boolean));
    for (const m of uniqueMuscles) {
      counts[m] = (counts[m] ?? 0) + sets;
    }
  }
  return counts;
}
