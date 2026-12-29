import { addDays } from './dates';
import { planForDate, type DayActivity, type DayPlanEntry, type TrainingProfile } from './training-profile';
import {
  isProgramDay,
  isProgramId,
  programProgress,
  programSession,
  type ProgramId,
  type ProgramProgress,
  type ProgramWorkoutRow,
} from './programs';
import type { DerivedConstraints } from './readiness';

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
  /** Programa para principiantes; sin él, las sesiones salen del perfil. */
  program?: string | null;
  program_days?: string | null;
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
  natacion: 'natacion',
  gimnasio: 'fuerza',
  casa: 'casa',
  caminata: 'caminata',
  carrera: 'carrera',
  bici: 'bici',
  futbol: 'futbol',
};
export const workoutActivityOf = (a: Exclude<DayActivity, 'descanso'>): string => PLAN_WORKOUT[a];

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Último día del plan (inclusive): `weeks` semanas desde `start_date`. */
export function planEnd(plan: Pick<PlanRow, 'start_date' | 'weeks'>): string {
  return addDays(plan.start_date, plan.weeks * 7 - 1);
}

/**
 * Plan activo más reciente (por fecha de inicio); null si no hay ninguno. Con `date` prefiere uno que ya empezó y no ha
 * terminado: un plan a futuro no tapa al vigente. Los programas no caducan por calendario.
 */
export function activePlan(plans: PlanRow[], date?: string): PlanRow | null {
  const act = plans
    .filter((p) => p.status === 'activo' && !p.deleted_at)
    .sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id.localeCompare(a.id));
  const current = date && act.find((p) => date >= p.start_date && (programOf(p) != null || date <= planEnd(p)));
  return current || act[0] || null;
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
    const done =
      session != null &&
      session.activity !== 'descanso' &&
      workouts.some(
        (w) =>
          w.local_date === d && w.activity === workoutActivityOf(session.activity as Exclude<DayActivity, 'descanso'>),
      );
    return { date: d, session, done };
  });
  const active = all.filter((x) => x.session != null && x.session.activity !== 'descanso');

  if (active.length === 0) {
    const days = dates.map((d) => ({ date: d, session: null, done: workouts.some((w) => w.local_date === d) }));
    const doneCount = Math.min(days.filter((x) => x.done).length, plan.days_per_week);
    return { week, focus, days, doneCount, plannedCount: plan.days_per_week };
  }

  const chosen = new Set(
    [...active.filter((x) => x.done), ...active.filter((x) => !x.done)].slice(0, plan.days_per_week),
  );
  const days = all.map((x) =>
    active.includes(x) && !chosen.has(x) ? { date: x.date, session: null, done: false } : x,
  );
  return { week, focus, days, doneCount: days.filter((x) => x.done).length, plannedCount: chosen.size };
}

/** Programa de un plan; null si es un plan normal o de una versión más nueva de la app. */
export const programOf = (plan: PlanRow | null): ProgramId | null =>
  plan && isProgramId(plan.program) ? plan.program : null;

/** Lo que toca un día: la sesión del programa, el día del plan o la semana del perfil. */
export type DayTraining =
  | { kind: 'program'; program: ProgramId; progress: ProgramProgress; done: boolean }
  | { kind: 'profile'; entry: DayPlanEntry };

/**
 * Une plan y perfil. El programa manda en sus días; en un plan normal, los días que pasan de `days_per_week` son de descanso.
 * `workouts`: todos los del programa y, al menos, los de la semana del plan.
 */
export function trainingForDate(
  plan: PlanRow | null,
  profile: TrainingProfile | null,
  date: string,
  workouts: (ProgramWorkoutRow & { local_date: string; activity: string | null })[],
): DayTraining | null {
  const program = programOf(plan);
  if (plan && program && date >= plan.start_date) {
    const progress = programProgress(plan.id, program, workouts);
    const done = workouts.some((w) => !w.deleted_at && w.local_date === date && w.id.startsWith(`${plan.id}_s`));
    if (done || (progress.next != null && isProgramDay(plan.program_days, date)))
      return { kind: 'program', program, progress, done };
  }
  if (!profile || profile.activities.length === 0) return null;
  const entry = planForDate(profile, date);
  if (plan && !program && entry.activity !== 'descanso') {
    const day = planWeek(
      profile,
      plan,
      date,
      workouts.filter((w) => !w.deleted_at),
    ).days.find((d) => d.date === date);
    if (day && !day.session)
      return { kind: 'profile', entry: { activity: 'descanso', minutes: entry.minutes, coach: false } };
  }
  return { kind: 'profile', entry };
}

/** Motivo del descanso cuando viene de la semana o del plan, no del cansancio. */
export const REST_FROM_PLAN = 'Hoy toca descanso según tu semana. Aprovecha para recuperarte.';

/**
 * Lo que toca un día según la semana del perfil y los días del plan: la misma regla en Hoy y en la sugerencia.
 * La sesión de un programa se abre aparte, así que sus días conservan la entrada del perfil.
 */
export function weekEntry(
  plans: PlanRow[],
  profile: TrainingProfile,
  date: string,
  workouts: Parameters<typeof trainingForDate>[3],
): DayPlanEntry {
  const t = trainingForDate(activePlan(plans, date), profile, date, workouts);
  return t?.kind === 'profile' ? t.entry : planForDate(profile, date);
}

/** El entreno del día como entrada de la semana, para metas de comida y avisos. */
export function dayEntryOf(t: DayTraining | null): DayPlanEntry | null {
  if (!t) return null;
  if (t.kind === 'profile') return t.entry;
  const minutes = programSession(t.program, t.progress.next ?? t.progress.total).estimated_duration_min;
  return { activity: t.program === 'cero_a_5k' ? 'carrera' : 'gimnasio', minutes, coach: false };
}

/** Ajuste de la semana del plan a la sesión del día. `key` cambia cuando la sugerencia guardada ya no corresponde. */
export type PlanDose = { key: string; label: string; volume: number; rpe: number; hold: boolean };

/** null si no hay plan vigente. Los programas traen su propia progresión y no ajustan los demás entrenos. */
export function planDose(plan: PlanRow | null, date: string): PlanDose | null {
  const week = plan && !plan.program ? weekNumberFor(plan, date) : null;
  if (!plan || week == null) return null;
  const focus = weekFocus(week, plan.weeks);
  const dose = {
    base: { label: 'base, sin llegar al límite', volume: 1, rpe: 7, hold: false },
    carga: { label: 'carga, sumas volumen con calma', volume: 1, rpe: 10, hold: false },
    consolidacion: { label: 'consolidación, sin subir la carga', volume: 1, rpe: 10, hold: true },
    descarga: { label: 'descarga, menos volumen', volume: 0.6, rpe: 6, hold: true },
  }[focus];
  return {
    ...dose,
    key: `${plan.id}|${focus}`,
    label: `${plan.name}, semana ${week} de ${plan.weeks}: ${dose.label}.`,
  };
}

/**
 * Límites para dosificar la sesión. Solo bajan la exigencia y van aparte de los avisos de salud:
 * una semana de descarga no significa que el cuerpo venga cansado.
 */
export function withPlanDose(c: DerivedConstraints, dose: PlanDose | null): DerivedConstraints {
  if (!dose) return c;
  return {
    ...c,
    volume_factor: Math.min(c.volume_factor, dose.volume),
    rpe_max: Math.min(c.rpe_max, dose.rpe),
    codes: dose.hold && !c.codes.includes('hold_progress') ? [...c.codes, 'hold_progress'] : c.codes,
  };
}
