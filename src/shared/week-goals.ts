import { addDays } from './dates';
import { mondayOf } from './tdee';

export const WEEK_GOAL_KINDS = [
  'text',
  'workouts',
  'complete_days',
  'protein_days',
  'water_days',
  'sleep_nights',
] as const;
export type WeekGoalKind = (typeof WEEK_GOAL_KINDS)[number];
export const MAX_WEEK_GOALS = 3;
export const WEEK_GOAL_TEXT_MAX = 140;

/** Mínimo por día de los tipos que lo piden (g, ml u horas). */
export const THRESHOLD_RANGE: Partial<Record<WeekGoalKind, { min: number; max: number }>> = {
  protein_days: { min: 10, max: 400 },
  water_days: { min: 250, max: 8000 },
  sleep_nights: { min: 4, max: 12 },
};

export type WeekGoal = {
  id: string;
  week_start: string;
  kind: WeekGoalKind;
  target?: number | null;
  threshold?: number | null;
  text?: string | null;
  done: number;
  updated_at?: string;
  deleted_at?: string | null;
};

/** Campos que exige cada tipo; false si la meta está mal formada. */
export function weekGoalValid(g: Omit<WeekGoal, 'id'>): boolean {
  if (mondayOf(g.week_start) !== g.week_start) return false;
  if (g.kind === 'text') return !!g.text?.trim();
  const range = THRESHOLD_RANGE[g.kind];
  if (range && !(g.threshold != null && g.threshold >= range.min && g.threshold <= range.max)) return false;
  return g.target != null && g.target >= 1 && g.target <= (g.kind === 'workouts' ? 14 : 7);
}

/** Valor de cada día (g, ml u horas) y conteos de la semana, ya sin registros borrados. */
export type WeekData = {
  workouts: { local_date: string }[];
  complete: { local_date: string }[];
  protein: Map<string, number>;
  water: Map<string, number>;
  sleep: Map<string, number>;
};

/** Avance hasta `today`; null en las de texto, que se marcan a mano. */
export function weekGoalCount(g: WeekGoal, d: WeekData, today: string): number | null {
  const end = addDays(g.week_start, 6);
  const inWeek = (date: string) => date >= g.week_start && date <= end && date <= today;
  const days = (m: Map<string, number>) =>
    [...m].filter(([date, v]) => inWeek(date) && v >= (g.threshold ?? Infinity) - 1e-6).length;
  switch (g.kind) {
    case 'workouts':
      return d.workouts.filter((w) => inWeek(w.local_date)).length;
    case 'complete_days':
      return new Set(d.complete.filter((c) => inWeek(c.local_date)).map((c) => c.local_date)).size;
    case 'protein_days':
      return days(d.protein);
    case 'water_days':
      return days(d.water);
    case 'sleep_nights':
      return days(d.sleep);
    default:
      return null;
  }
}

/** Metas sobre comida: no se ofrecen ni se muestran en modo suave. */
export const isFoodWeekGoal = (k: WeekGoalKind) => k === 'complete_days' || k === 'protein_days';
