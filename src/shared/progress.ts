import { addDays } from './dates';
import { mondayOf } from './tdee';

export type ProgressDay = { date: string; kcal: number; protein_g: number; meals: number; workouts: number };
/**
 * Días para promediar comida: el día en curso va incompleto y bajaría el promedio,
 * así que solo cuenta si no hay otro con registro.
 */
export function finishedDays<T>(logged: T[], isCurrent: (d: T) => boolean): T[] {
  const done = logged.filter((d) => !isCurrent(d));
  return done.length ? done : logged;
}
export type TdeeStatus = {
  confidence: 'baja' | 'media' | 'alta';
  valid_weeks: number;
  is_adaptive: boolean;
  tdee_kcal: number | null;
  week_logged_days: number;
  week_weigh_ins: number;
  min_logged_days: number;
  min_weigh_ins: number;
};
export type SwimSession = { date: string; swolf: number | null; pace_100_s: number | null; avg_hr: number | null };
export type Progress = {
  end: string;
  /** Una entrada por día, en orden ascendente y sin huecos, que termina en `end`. */
  days: ProgressDay[];
  targets: { kcal: number; protein_g: number } | null;
  weights: { date: string; kg: number }[];
  /** Acumulados de toda la vida del usuario, para las insignias. */
  totals: {
    logged_days: number;
    workouts: number;
    swim_m: number;
    /** De toda la vida (opcionales por cachés previos). */
    best_streak?: number;
    week_streak?: number;
  };
  /** Últimas sesiones de natación, de la más antigua a la más reciente. */
  swim_sessions?: SwimSession[];
  /** Estado del TDEE adaptativo (opcional para compatibilidad con cachés previos). */
  tdee_status?: TdeeStatus;
};

/** Texto amable para mostrar el estado del TDEE adaptativo en Progreso y Revisión. */
export function tdeeStatusCopy(s: TdeeStatus): { badge: string; detail: string } {
  const missDays = Math.max(0, s.min_logged_days - s.week_logged_days);
  const missWeights = Math.max(0, s.min_weigh_ins - s.week_weigh_ins);
  const weeksLabel = `${s.valid_weeks} ${s.valid_weeks === 1 ? 'semana calibrada' : 'semanas calibradas'}`;

  if (s.is_adaptive) {
    const badge = `Metas calibradas · confianza ${s.confidence}`;
    if (missWeights > 0 && missDays === 0) {
      return {
        badge,
        detail: `Te ${missWeights === 1 ? 'falta 1 pesaje' : `faltan ${missWeights} pesajes`} esta semana para seguir afinando tus kcal.`,
      };
    }
    if (missDays > 0 && missWeights === 0) {
      return {
        badge,
        detail: `Te ${missDays === 1 ? 'falta 1 día completo' : `faltan ${missDays} días completos`} esta semana para seguir afinando tus kcal.`,
      };
    }
    if (missDays > 0 && missWeights > 0) {
      return {
        badge,
        detail: `Con ${s.min_logged_days} días completos y ${s.min_weigh_ins} pesajes esta semana seguiremos afinando tus kcal (${weeksLabel}).`,
      };
    }
    return {
      badge,
      detail: `Esta semana ya tienes datos suficientes (${weeksLabel}).`,
    };
  }

  const badge = 'Calibrando tus calorías';
  if (missWeights > 0 && missDays === 0) {
    return {
      badge,
      detail: `Te ${missWeights === 1 ? 'falta 1 pesaje' : `faltan ${missWeights} pesajes`} esta semana para afinar tus kcal.`,
    };
  }
  if (missDays > 0 && missWeights === 0) {
    return {
      badge,
      detail: `Te ${missDays === 1 ? 'falta 1 día completo' : `faltan ${missDays} días completos`} esta semana para afinar tus kcal.`,
    };
  }
  if (missDays > 0 && missWeights > 0) {
    return {
      badge,
      detail: `Te ${missDays === 1 ? 'falta 1 día completo' : `faltan ${missDays} días completos`} y ${missWeights === 1 ? '1 pesaje' : `${missWeights} pesajes`} esta semana para afinar tus kcal.`,
    };
  }
  return {
    badge,
    detail: 'Esta semana ya cumple los datos: el lunes calibraremos tus kcal automáticamente.',
  };
}

/** Un día cuenta si hubo al menos una comida o un entreno. */
const isActive = (d: ProgressDay) => d.meals > 0 || d.workouts > 0;

/**
 * Días activos seguidos (comida o entreno). Comodín: un día sin registro no rompe la racha si
 * no hubo otro hueco en los 7 días anteriores. Si hoy aún no hay registro, cuenta desde ayer.
 */
export const currentStreak = (days: ProgressDay[]): number => streakOf(days.map(isActive), 7);

/** Racha al final de la lista, con el mismo comodín: un hueco se perdona cada `every` lugares. El último no la rompe: aún puede cumplirse. */
export function streakOf(active: boolean[], every: number): number {
  let i = active.length - 1;
  if (i >= 0 && !active[i]) i--;
  let n = 0;
  let lastGap = -Infinity; // índice (de atrás hacia adelante) del último hueco perdonado
  let step = 0;
  for (; i >= 0; i--, step++) {
    if (active[i]) {
      n++;
      continue;
    }
    // Un hueco solo se perdona si hay racha detrás (el siguiente es activo) y el comodín está libre.
    if (i > 0 && active[i - 1] && step - lastGap >= every) {
      lastGap = step;
      continue;
    }
    break;
  }
  return n;
}

export function bestStreak(days: ProgressDay[]): number {
  let best = 0,
    run = 0;
  for (const d of days) {
    run = isActive(d) ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

export type Badge = { id: string; label: string; hint: string; earned: boolean };

export function badgesFor(p: Progress): Badge[] {
  const best = Math.max(bestStreak(p.days), currentStreak(p.days), p.totals.best_streak ?? 0);
  return [
    { id: 'first-meal', label: 'Primera comida', hint: 'Registra una comida', earned: p.totals.logged_days >= 1 },
    { id: 'streak-3', label: '3 días seguidos', hint: 'Registra comidas 3 días seguidos', earned: best >= 3 },
    { id: 'streak-7', label: 'Semana completa', hint: 'Registra comidas 7 días seguidos', earned: best >= 7 },
    { id: 'streak-14', label: 'Dos semanas', hint: 'Registra comidas 14 días seguidos', earned: best >= 14 },
    { id: 'first-workout', label: 'Primer entreno', hint: 'Registra un entreno', earned: p.totals.workouts >= 1 },
    { id: 'workouts-10', label: '10 entrenos', hint: 'Registra 10 entrenos', earned: p.totals.workouts >= 10 },
    { id: 'swim-1k', label: 'Primer km nadado', hint: 'Suma 1 000 m de natación', earned: p.totals.swim_m >= 1000 },
  ];
}

/** Promedio móvil centrado para suavizar el ruido diario del peso. */
export function smoothWeights(w: { date: string; kg: number }[], radius = 1): { date: string; kg: number }[] {
  return w.map((p, i) => {
    const slice = w.slice(Math.max(0, i - radius), i + radius + 1);
    return { date: p.date, kg: Math.round((slice.reduce((s, x) => s + x.kg, 0) / slice.length) * 10) / 10 };
  });
}

/** Días de una semana (lunes a domingo) que hacen falta para que cuente como constante. */
const CONSISTENT_DAYS = 5;

/** Rachas de toda la vida a partir de las fechas con comidas registradas (sin repetidos). */
export function consistency(dates: string[], end: string): { best_streak: number; week_streak: number } {
  const sorted = [...dates].sort();
  let best = 0,
    run = 0;
  const perWeek = new Map<string, number>();
  sorted.forEach((d, i) => {
    run = i > 0 && addDays(sorted[i - 1], 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    const week = mondayOf(d);
    perWeek.set(week, (perWeek.get(week) ?? 0) + 1);
  });
  const good = (week: string) => (perWeek.get(week) ?? 0) >= CONSISTENT_DAYS;
  let week = mondayOf(end);
  if (!good(week)) week = addDays(week, -7); // la semana en curso aún puede cumplirse
  let weeks = 0;
  for (; good(week); week = addDays(week, -7)) weeks++;
  return { best_streak: best, week_streak: weeks };
}

export const TRAVESIAS = [
  { id: '1k', label: 'Primer kilómetro', km: 1 },
  { id: '5k', label: '5 kilómetros', km: 5 },
  { id: 'cozumel', label: 'Cozumel a Playa del Carmen', km: 18 },
  { id: 'mancha', label: 'Canal de la Mancha', km: 34 },
] as const;

export function travesiaProgress(swim_m: number) {
  const done = TRAVESIAS.filter((t) => swim_m >= t.km * 1000);
  const next = TRAVESIAS[done.length] ?? null;
  return { done, next, pct: next ? Math.floor(swim_m / (next.km * 10)) : 100 };
}

/** Meta de travesía sin repetir la distancia: «5 km», pero «Canal de la Mancha (34 km)». */
export function travesiaGoal(t: { label: string; km: number }): string {
  return /kil[oó]metro/i.test(t.label) ? `${t.km} km` : `${t.label} (${t.km} km)`;
}
