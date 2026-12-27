import { addDays } from '../../shared/dates';
import type { Goal } from '../../shared/goals';
import { isMovementProfile } from '../../shared/movement-profile';
import type { PlanRow } from '../../shared/plan';
import type { StrengthSet } from '../../shared/strength';
import { mondayOf } from '../../shared/tdee';
import {
  countsWalks,
  nextTarget,
  trainingTarget,
  weekStreak,
  weekSummary,
  type WeekStreak,
  type WeekSummary,
  type WeekTargets,
  type WeekWorkout,
} from '../../shared/training-week';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { cachedTrainingProfile } from '../training-profile';
import { localDb } from './local';
import { getMovementProfile } from './preferences';

/** Meta de cada semana: el perfil no guarda historial, y medir el pasado con la semana de hoy borraría lo ya ganado. */
export const TARGETS_KEY = 'training_week_targets';
const WEEKS = 104;

export type TrainingWeek = { streak: WeekStreak | null; workouts: WeekWorkout[] };

/** Constancia desde lo guardado en el teléfono; sirve sin conexión. */
export async function loadTrainingWeek(today: string): Promise<TrainingWeek> {
  const monday = mondayOf(today);
  const plans = (await localDb.table('plan').toArray()) as PlanRow[];
  // Un programa puede haber empezado antes: hacen falta todas sus sesiones para saber si terminó.
  const from = plans
    .filter((p) => p.status === 'activo' && !p.deleted_at)
    .reduce((m, p) => (p.start_date < m ? p.start_date : m), addDays(monday, -7 * WEEKS));
  const [workouts, goals, profileRow, stored] = await Promise.all([
    localDb.table('workout').where('local_date').between(from, today, true, true).toArray() as Promise<WeekWorkout[]>,
    localDb.table('goal').toArray() as Promise<Goal[]>,
    localDb.table('profile').get('profile'),
    localDb.meta.get(TARGETS_KEY),
  ]);
  const profile = cachedTrainingProfile();
  const mp = profileRow?.movement_profile;
  const now = trainingTarget({
    plans,
    profile,
    goals,
    workouts,
    movement: isMovementProfile(mp) ? mp : getMovementProfile(),
    date: today,
  });
  let targets = (stored?.value ?? {}) as WeekTargets;
  const next = nextTarget(targets[monday], now && { ...now, walks: countsWalks(profile) });
  if (next) {
    const changed = JSON.stringify(next) !== JSON.stringify(targets[monday]);
    targets = { ...targets, [monday]: next };
    // Sin el perfil la meta es una suposición: se usa, pero no se guarda.
    if (changed && profile) await localDb.meta.put({ key: TARGETS_KEY, value: targets });
  }
  return { streak: weekStreak(workouts, targets, today), workouts };
}

/** Resumen de la semana con sus músculos. `catalog`: descarga los ejercicios que falten; sin ella caen en «Otros». */
export async function loadWeekSummary(
  workouts: WeekWorkout[],
  today: string,
  catalog = false,
): Promise<WeekSummary & { missing: boolean }> {
  const from = addDays(mondayOf(today), -7 * 4);
  const ids = workouts.filter((w) => !w.deleted_at && w.local_date >= from).map((w) => w.id);
  const sets = (await localDb.table('gym_set').where('workout_id').anyOf(ids).toArray()) as StrengthSet[];
  const exercises = [...new Set(sets.map((s) => s.exercise_id))];
  const read = async () =>
    new Map(
      (await localDb.exercises.bulkGet(exercises)).flatMap((e) =>
        e ? [[String(e.id), Array.isArray(e.muscle_groups) ? (e.muscle_groups as string[]) : []] as const] : [],
      ),
    );
  let groups = await read();
  if (catalog && groups.size < exercises.length) {
    await refreshExerciseCatalog(true);
    groups = await read();
  }
  return { ...weekSummary(workouts, sets, (id) => groups.get(id), today), missing: groups.size < exercises.length };
}
