import { addDays } from './dates';
import { MUSCLE_GROUPS, muscleOf, sportOf, type MuscleGroup } from './exercise-library';
import type { Goal } from './goals';
import { inferMovementProfile, type MovementProfile } from './movement-profile';
import { activePlan, programOf, weekNumberFor, type PlanRow } from './plan';
import { programProgress } from './programs';
import { streakOf } from './progress';
import { isStrengthSet, type StrengthSet } from './strength';
import { mondayOf } from './tdee';
import { planForDate, type TrainingProfile } from './training-profile';

/** Constancia por semanas (lunes a domingo): quien entrena tres días no necesita entrenar a diario para llevar racha. */
export type WeekWorkout = {
  id: string;
  local_date: string;
  kind: string;
  activity?: string | null;
  duration_min: number;
  distance_m?: number | null;
  source?: string | null;
  rpe?: number | null;
  deleted_at?: string | null;
};
export type TargetSource = 'plan' | 'perfil' | 'meta' | 'base';
export type WeekTarget = {
  n: number;
  /** Días distintos, o entrenos si salió de una meta semanal. */
  by: 'dias' | 'entrenos';
  source: TargetSource;
  /** Si esa semana contaban las caminatas que detecta el reloj. */
  walks: boolean;
};
/** Meta que tuvo cada semana, por su lunes. */
export type WeekTargets = Record<string, WeekTarget>;

const DEFAULT_DAYS = 3;
/** Una semana floja (enfermedad, viaje) no corta la racha si no hubo otra en las cuatro anteriores. Criterio propio. */
const FORGIVE_EVERY = 4;
const USUAL_WEEKS = 4;
const MIN_USUAL_WEEKS = 2;

/** Lo que pide esta semana; null si no se sabe (`profile` null = no se ha leído) o si su meta es de pasos. */
export function trainingTarget(a: {
  plans: PlanRow[];
  profile: TrainingProfile | null;
  goals: Goal[];
  workouts: WeekWorkout[];
  movement: MovementProfile | null;
  date: string;
}): Omit<WeekTarget, 'walks'> | null {
  const monday = mondayOf(a.date);
  const days = a.profile
    ? Array.from({ length: 7 }, (_, i) => planForDate(a.profile!, addDays(monday, i))).filter(
        (d) => d.activity !== 'descanso',
      ).length
    : 0;
  const plan = activePlan(a.plans, a.date);
  const program = programOf(plan);
  if (plan && program) {
    if (
      plan.start_date <= a.date &&
      programProgress(
        plan.id,
        program,
        a.workouts.map((w) => ({ ...w, rpe: w.rpe ?? null })),
      ).next != null
    ) {
      return { n: plan.days_per_week, by: 'dias', source: 'plan' };
    }
  } else if (plan && weekNumberFor(plan, a.date) != null) {
    return { n: days ? Math.min(days, plan.days_per_week) : plan.days_per_week, by: 'dias', source: 'plan' };
  }
  if (days) return { n: days, by: 'dias', source: 'perfil' };
  const weekly = a.goals.find((g) => g.kind === 'weekly' && !g.completed_at && !g.deleted_at && g.start_date <= a.date);
  if (weekly) return { n: weekly.target_value, by: 'entrenos', source: 'meta' };
  if (!a.profile || (a.movement ?? inferMovementProfile(a.profile.activities)) === 'sedentario') return null;
  return { n: DEFAULT_DAYS, by: 'dias', source: 'base' };
}

/** El reloj anota cada caminata al trabajo: solo cuentan si caminar es parte de su semana. */
export const countsWalks = (profile: TrainingProfile | null): boolean =>
  !profile?.activities.length || profile.activities.includes('caminata');

/** Las que registra la persona cuentan siempre. */
export const countsForWeek = (w: WeekWorkout, walks: boolean): boolean =>
  walks || w.activity !== 'caminata' || !w.source || w.source === 'manual' || w.source === 'screenshot';

/**
 * Meta de la semana en curso cuando cambia lo configurado. Bajarla aplica ya y subirla espera al lunes. Si terminó la meta
 * o el programa del que salía, sigue hasta el domingo: cumplirla no debe deshacer la semana.
 */
export function nextTarget(before: WeekTarget | undefined, now: WeekTarget | null): WeekTarget | null {
  if (!before || !now) return before ?? now;
  // La general no la eligió nadie: cede en cuanto la persona pone la suya.
  if (before.source === 'base') return now;
  if (now.source === 'base' || now.by !== before.by) return before;
  return { ...now, n: Math.min(before.n, now.n), walks: before.walks || now.walks };
}

/** Meta de una semana: la suya o la anterior más cercana. Antes de la primera guardada no se sabe: una prudente. */
function targetOf(targets: WeekTargets, monday: string): WeekTarget | null {
  const known = Object.keys(targets).sort();
  const key = known.filter((k) => k <= monday).at(-1);
  if (key) return targets[key]!;
  const first = known[0] && targets[known[0]];
  return first ? { ...first, n: Math.min(first.n, DEFAULT_DAYS) } : null;
}

export type WeekStreak = {
  done: number;
  target: number;
  by: WeekTarget['by'];
  /** Semanas cumplidas de la racha. */ weeks: number;
};

export function weekStreak(workouts: WeekWorkout[], targets: WeekTargets, today: string): WeekStreak | null {
  const thisWeek = mondayOf(today);
  const now = targetOf(targets, thisWeek);
  if (!now) return null;
  const byWeek = new Map<string, WeekWorkout[]>();
  for (const w of workouts) {
    if (w.deleted_at || w.local_date > today) continue;
    const m = mondayOf(w.local_date);
    byWeek.set(m, [...(byWeek.get(m) ?? []), w]);
  }
  const doneIn = (monday: string, { by, walks }: WeekTarget) => {
    const rows = byWeek.get(monday) ?? [];
    // Con meta semanal se cuenta igual que en Metas.
    return by === 'entrenos'
      ? rows.length
      : new Set(rows.filter((w) => countsForWeek(w, walks)).map((w) => w.local_date)).size;
  };
  const first = [...byWeek.keys()].sort()[0] ?? thisWeek;
  const met: boolean[] = [];
  for (let m = first; m <= thisWeek; m = addDays(m, 7)) {
    const t = targetOf(targets, m)!;
    met.push(doneIn(m, t) >= t.n);
  }
  return { done: doneIn(thisWeek, now), target: now.n, by: now.by, weeks: streakOf(met, FORGIVE_EVERY) };
}

export type WeekTotals = { sessions: number; minutes: number };
export type WeekDistance = 'nado' | 'carrera' | 'caminata' | 'bici';
export type MuscleSets = {
  id: MuscleGroup | 'otros';
  name: string;
  sets: number;
  /** Series por semana de costumbre; 0 sin historial. */ usual: number;
};
export type WeekDay = { date: string; sessions: number; minutes: number };
export type WeekSummary = {
  now: WeekTotals;
  /** De lunes a domingo. */ days: WeekDay[];
  /** Sesiones de pesas de la semana que no tienen ninguna serie guardada. */ bare: number;
  usual: WeekTotals | null;
  distances: [WeekDistance, number][];
  muscles: MuscleSets[];
};

/** Semana en curso (lunes a hoy) junto a su promedio reciente. Cada serie cuenta en el músculo principal de su ejercicio. */
export function weekSummary(
  workouts: WeekWorkout[],
  sets: StrengthSet[],
  groupsOf: (exerciseId: string) => string[] | undefined,
  today: string,
): WeekSummary {
  const thisWeek = mondayOf(today);
  const live = workouts.filter((w) => !w.deleted_at && w.local_date <= today);
  const inWeek = (monday: string) => live.filter((w) => mondayOf(w.local_date) === monday);
  const totals = (rows: WeekWorkout[]): WeekTotals => ({
    sessions: rows.length,
    minutes: Math.round(rows.reduce((s, w) => s + (Number(w.duration_min) || 0), 0)),
  });
  const current = inWeek(thisWeek);

  // La semana del primer entreno no se cuenta: pudo empezar en jueves.
  const first = live.reduce<string | null>((m, w) => (m == null || w.local_date < m ? w.local_date : m), null);
  const past = Array.from({ length: USUAL_WEEKS }, (_, i) => addDays(thisWeek, -7 * (i + 1))).filter(
    (m) => first != null && m > mondayOf(first),
  );
  const known = past.length >= MIN_USUAL_WEEKS;
  const pastRows = past.flatMap(inWeek);
  const sum = totals(pastRows);
  const usual =
    known && Math.round(sum.sessions / past.length) > 0
      ? { sessions: Math.round(sum.sessions / past.length), minutes: Math.round(sum.minutes / past.length) }
      : null;

  const count = (rows: WeekWorkout[]) => {
    const ids = new Set(rows.map((w) => w.id));
    const out = new Map<MuscleSets['id'], number>();
    for (const s of sets) {
      if (!ids.has(s.workout_id) || !isStrengthSet(s)) continue;
      const id = muscleOf({ muscle_groups: groupsOf(s.exercise_id) ?? [] }) ?? 'otros';
      out.set(id, (out.get(id) ?? 0) + 1);
    }
    return out;
  };
  const nowSets = count(current),
    pastSets = known ? count(pastRows) : new Map<MuscleSets['id'], number>();
  const muscles = ([...MUSCLE_GROUPS, ['otros', 'Otros']] as [MuscleSets['id'], string][])
    .map(([id, name]) => ({
      id,
      name,
      sets: nowSets.get(id) ?? 0,
      usual: Math.round((pastSets.get(id) ?? 0) / Math.max(1, past.length)),
    }))
    .filter((m) => m.sets > 0 || m.usual > 0);

  const meters = (is: (w: WeekWorkout) => boolean) =>
    current.filter(is).reduce((s, w) => s + (Number(w.distance_m) || 0), 0);
  const distances = (
    [
      ['nado', meters((w) => sportOf(w) === 'alberca')],
      ['carrera', meters((w) => w.activity === 'carrera')],
      ['caminata', meters((w) => w.activity === 'caminata')],
      ['bici', meters((w) => w.activity === 'bici')],
    ] as [WeekDistance, number][]
  ).filter(([, m]) => m > 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(thisWeek, i);
    return { date, ...totals(current.filter((w) => w.local_date === date)) };
  });
  return {
    now: totals(current),
    days,
    bare: current.filter((w) => w.kind === 'gym' && !sets.some((s) => s.workout_id === w.id && !s.deleted_at)).length,
    usual,
    distances,
    muscles,
  };
}
