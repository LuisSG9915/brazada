import { addDays } from './dates';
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

/** Primer día de la semana del plan que contiene `date` (bloques de 7 días desde el inicio); null fuera del plan. */
export function planWeekStart(plan: Pick<PlanRow, 'start_date' | 'weeks'>, date: string): string | null {
  const week = weekNumberFor(plan, date);
  return week == null ? null : addDays(plan.start_date, (week - 1) * 7);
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
  /** Los 7 días de la semana del plan que contiene `date`. */
  days: PlanDay[];
  doneCount: number;
  plannedCount: number;
};

/**
 * Semana en curso del plan (7 días desde su inicio) con las sesiones que el perfil tiene para
 * cada día, hasta `days_per_week`: primero las ya hechas y luego por fecha, así saltar un día y
 * entrenar otro también cuenta. Sin sesiones en el perfil, la meta son `days_per_week` días con
 * cualquier entreno.
 */
export function planWeek(
  profile: TrainingProfile | null,
  plan: PlanRow,
  date: string,
  workouts: { local_date: string; activity: string | null }[],
): PlanWeekView {
  const week = weekNumberFor(plan, date);
  const start = planWeekStart(plan, date);
  if (week == null || start == null) return { week: null, focus: null, days: [], doneCount: 0, plannedCount: 0 };
  const focus = weekFocus(week, plan.weeks);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const all: PlanDay[] = dates.map((d) => {
    const session = profile && profile.activities.length > 0 ? planForDate(profile, d) : null;
    const done = session != null && session.activity !== 'descanso'
      && workouts.some((w) => w.local_date === d && w.activity === PLAN_WORKOUT[session.activity as Exclude<DayActivity, 'descanso'>]);
    return { date: d, session, done };
  });
  const active = all.filter((x) => x.session != null && x.session.activity !== 'descanso');

  if (active.length === 0) {
    const days = dates.map((d) => ({ date: d, session: null, done: workouts.some((w) => w.local_date === d) }));
    const doneCount = Math.min(days.filter((x) => x.done).length, plan.days_per_week);
    return { week, focus, days, doneCount, plannedCount: plan.days_per_week };
  }

  const chosen = new Set([...active.filter((x) => x.done), ...active.filter((x) => !x.done)].slice(0, plan.days_per_week));
  const days = all.map((x) => (active.includes(x) && !chosen.has(x) ? { date: x.date, session: null, done: false } : x));
  return { week, focus, days, doneCount: days.filter((x) => x.done).length, plannedCount: chosen.size };
}
