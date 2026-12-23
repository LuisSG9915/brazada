import { activePlan, planDose, type PlanRow } from '../shared/plan';
import { addDays } from '../shared/dates';
import { groupCardioSessions, isBeginner } from '../shared/combined-session';
import { isMobility } from '../shared/exercise-meta';
import { deriveReadinessAndConstraints, type WorkoutHistoryRow } from '../shared/readiness';
import type { CatalogExercise } from '../shared/workout-templates';
import { localDb } from './db/local';

/** Intervalos de cardio guardados en el teléfono, como los lee el servidor (56 días, del más reciente al más antiguo). */
export async function localCardioSessions(date: string) {
  const from = addDays(date, -56);
  const workouts = (await localDb.table('workout').toArray())
    .filter((w) => !w.deleted_at && String(w.local_date) >= from && String(w.local_date) < date)
    // Mismo orden que el servidor: fecha, hora de inicio (sin hora al final) e id, todo de mayor a menor.
    .sort((a, b) => String(b.local_date).localeCompare(String(a.local_date))
      || String(b.started_at ?? '').localeCompare(String(a.started_at ?? ''))
      || (String(b.id) < String(a.id) ? -1 : String(b.id) > String(a.id) ? 1 : 0));
  const order = new Map(workouts.map((w, i) => [String(w.id), i]));
  const rows = (await localDb.table('gym_set').toArray())
    .filter((s) => !s.deleted_at && s.block === 'cardio' && order.has(String(s.workout_id)))
    .sort((a, b) => order.get(String(a.workout_id))! - order.get(String(b.workout_id))! || Number(a.ord) - Number(b.ord));
  return groupCardioSessions(rows.map((s) => {
    const w = workouts[order.get(String(s.workout_id))!];
    return {
      workout_id: String(s.workout_id), exercise_id: String(s.exercise_id), duration_s: s.duration_s == null ? null : Number(s.duration_s), rounds: s.rounds == null ? null : Number(s.rounds),
      duration_min: Number(w.duration_min ?? 0), rpe: w.rpe == null ? null : Number(w.rpe),
    };
  }));
}

/** Músculos trabajados ayer en pesas, para cuidar el hombro como lo hace el servidor. */
export async function localYesterdayMuscles(date: string): Promise<string[]> {
  const yesterday = addDays(date, -1);
  const ids = new Set((await localDb.table('workout').toArray())
    .filter((w) => !w.deleted_at && w.local_date === yesterday).map((w) => String(w.id)));
  if (!ids.size) return [];
  const sets = (await localDb.table('gym_set').where('workout_id').anyOf([...ids]).toArray()).filter((s) => !s.deleted_at);
  const found = await localDb.exercises.bulkGet([...new Set(sets.map((s) => String(s.exercise_id)))].filter((id) => !isMobility(id)));
  return found.flatMap((e) => (Array.isArray(e?.muscle_groups) ? (e.muscle_groups as string[]) : []));
}

/** Estado de hoy, catálogo e historial guardados en el teléfono. */
export async function loadLocalContext(date: string, yesterdayGymMuscles: string[] = []) {
  const wellness = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
  const d28 = addDays(date, -28);
  const rawWorkouts = (await localDb.table('workout').toArray())
    .filter((w) => !w.deleted_at && String(w.local_date) >= d28 && String(w.local_date) <= date);
  const allWorkouts = rawWorkouts
    .map((w) => ({
      local_date: String(w.local_date),
      kind: (w.kind as 'swim' | 'gym' | 'other') ?? 'swim',
      duration_min: Number(w.duration_min ?? 30),
      distance_m: w.distance_m == null ? null : Number(w.distance_m),
      rpe: w.rpe == null ? null : Number(w.rpe),
      load_srpe: w.load_srpe == null ? null : Number(w.load_srpe),
    })) satisfies WorkoutHistoryRow[];

  const toCatalog = (e: Record<string, unknown>) => ({
    id: String(e.id),
    name: String(e.name),
    muscle_groups: Array.isArray(e.muscle_groups) ? (e.muscle_groups as string[]) : [],
    place: (e.place as string | null) ?? null,
    images: Array.isArray(e.images) ? (e.images as string[]) : [],
  }) satisfies CatalogExercise;
  const rows = (await localDb.exercises.toArray()) as Record<string, unknown>[];
  // Los propios van aparte: el motor de sugerencias no sabe si son seguros con dolor o cansancio.
  const catalog = rows.filter((e) => e.owner !== 'mio').map(toCatalog);
  const ownExercises = rows.filter((e) => e.owner === 'mio' && !e.archived).map(toCatalog);

  const derived = deriveReadinessAndConstraints({
    date,
    wellness: wellness && !wellness.deleted_at ? (wellness as any) : null,
    workouts28d: allWorkouts,
    yesterdayGymMuscles,
  });
  const { readiness, constraints } = derived;
  const plan_dose = planDose(activePlan((await localDb.table('plan').toArray()) as PlanRow[], date), date);
  const cardioSessions = await localCardioSessions(date);
  return { wellness, rawWorkouts, catalog, readiness, constraints, cardioSessions, plan_dose, ownExercises, beginner: isBeginner(allWorkouts) };
}
