import { addDays } from './dates';
import { mondayOf } from './tdee';
import { planForDate, type DayActivity, type DayPlanEntry, type TrainingProfile } from './training-profile';

/**
 * Planes de entrenamiento multi-semana: plan activo, semana actual y sesiones planeadas
 * (con `planForDate` del perfil de entrenamiento), avance con los entrenos hechos y foco
 * semanal (base, carga, consolidación, descarga). Funciones puras y sin red.
 */

export type PlanStatus = 'activo' | 'archivado';

export type PlanRow = {
  id: string;
  name: string;
  goal: string | null;
  start_date: string;
  weeks: number;
  days_per_week: number;
  status: PlanStatus;
  deleted_at?: string | null;
};

export type PlanWeekFocus = 'base' | 'carga' | 'consolidacion' | 'descarga';

export const FOCUS_LABEL: Record<PlanWeekFocus, string> = {
  base: 'Semana base: construir hábito y técnica',
  carga: 'Semana de carga: sumar volumen con calma',
  consolidacion: 'Semana de consolidación: asentar lo logrado',
  descarga: 'Semana de descarga: bajar el volumen y recuperarse',
};

/** Actividad del perfil → valor `activity` del entreno registrado (la misma conversión que Hoy). */
const PLAN_WORKOUT: Record<Exclude<DayActivity, 'descanso'>, string> = {
  natacion: 'natacion', gimnasio: 'fuerza', casa: 'casa', caminata: 'caminata', carrera: 'carrera', bici: 'bici', futbol: 'futbol',
};

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Último día del plan (inclusive): `weeks` semanas desde `start_date`. */
export function planEnd(plan: Pick<PlanRow, 'start_date' | 'weeks'>): string {
  return addDays(plan.start_date, plan.weeks * 7 - 1);
}

/** Plan activo más reciente (por fecha de inicio); null si no hay ninguno. */
export function activePlan(plans: PlanRow[]): PlanRow | null {
  const act = plans.filter((p) => p.status === 'activo' && !p.deleted_at);
  if (act.length === 0) return null;
  return [...act].sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id.localeCompare(a.id))[0];
}

/** Número de semana del plan (1-based) que contiene `date`; null si la fecha queda fuera. */
export function weekNumberFor(plan: Pick<PlanRow, 'start_date' | 'weeks'>, date: string): number | null {
  if (date < plan.start_date || date > planEnd(plan)) return null;
  return Math.floor(daysBetween(plan.start_date, date) / 7) + 1;
}

/**
 * Foco de la semana dentro del plan: base al inicio (al menos 1 semana), carga en el
 * cuerpo, consolidación antes del final y descarga en la última semana.
 */
export function weekFocus(week: number, totalWeeks: number): PlanWeekFocus {
  if (totalWeeks <= 1) return 'base';
  if (totalWeeks === 2) return week >= totalWeeks ? 'descarga' : 'base';
  if (week >= totalWeeks) return 'descarga';
  if (week === totalWeeks - 1) return 'consolidacion';
  return week <= Math.max(1, Math.floor(totalWeeks / 3)) ? 'base' : 'carga';
}

export type PlanDay = { date: string; session: DayPlanEntry | null; done: boolean };

export type PlanWeekView = {
  week: number | null;
  focus: PlanWeekFocus | null;
  /** Lunes a domingo de la semana calendario de `date`. */
  days: PlanDay[];
  doneCount: number;
  plannedCount: number;
};

/**
 * Semana en curso (lunes a domingo) con la sesión que el perfil tiene para cada día y si
 * ese día ya hay un entreno registrado de esa actividad. Sin perfil, los días van sin sesión.
 */
export function planWeek(
  profile: TrainingProfile | null,
  plan: PlanRow,
  date: string,
  workouts: { local_date: string; activity: string | null }[],
): PlanWeekView {
  const week = weekNumberFor(plan, date);
  if (week == null) return { week: null, focus: null, days: [], doneCount: 0, plannedCount: 0 };
  const monday = mondayOf(date);
  const days: PlanDay[] = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const session = profile && profile.activities.length > 0 ? planForDate(profile, d) : null;
    const active = session != null && session.activity !== 'descanso';
    const done = active && workouts.some((w) => w.local_date === d && w.activity === PLAN_WORKOUT[session.activity as Exclude<DayActivity, 'descanso'>]);
    days.push({ date: d, session, done });
  }
  const plannedCount = days.filter((x) => x.session != null && x.session.activity !== 'descanso').length;
  const doneCount = days.filter((x) => x.done).length;
  return { week, focus: weekFocus(week, plan.weeks), days, doneCount, plannedCount };
}
