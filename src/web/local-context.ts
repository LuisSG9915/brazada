import { activePlan, planDose, type PlanRow } from '../shared/plan';
import { addDays } from '../shared/dates';
import { withCarriedPain } from '../shared/pain';
import { parseConditions } from '../shared/clinical';
import { withProfileCare, withTodayTraining } from '../shared/day-limits';
import { ageFromBirthDate } from '../shared/safety';
import { groupCardioSessions, isBeginner } from '../shared/combined-session';
import { isMobility } from '../shared/exercise-meta';
import {
  deriveReadinessAndConstraints,
  type DerivedConstraints,
  type ReadinessSummary,
  type WorkoutHistoryRow,
  type ReadinessInput,
} from '../shared/readiness';
import type { CatalogExercise } from '../shared/workout-templates';
import { startingReductions, type StartingContext } from '../shared/starting-weight';
import { defaultAutoKind, isMovementProfile, type AutoKind } from '../shared/movement-profile';
import { groupGymSessions, type GymSession } from '../shared/gym-progression';
import { localDb } from './db/local';
import { getMovementProfile } from './db/preferences';

/** Intervalos de cardio guardados en el teléfono, como los lee el servidor (56 días, del más reciente al más antiguo). */
export async function localCardioSessions(date: string) {
  const from = addDays(date, -56);
  const workouts = (await localDb.table('workout').toArray())
    .filter((w) => !w.deleted_at && String(w.local_date) >= from && String(w.local_date) < date)
    // Mismo orden que el servidor: fecha, hora de inicio (sin hora al final) e id, todo de mayor a menor.
    .sort(
      (a, b) =>
        String(b.local_date).localeCompare(String(a.local_date)) ||
        String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')) ||
        (String(b.id) < String(a.id) ? -1 : String(b.id) > String(a.id) ? 1 : 0),
    );
  const order = new Map(workouts.map((w, i) => [String(w.id), i]));
  const rows = (await localDb.table('gym_set').toArray())
    .filter((s) => !s.deleted_at && s.block === 'cardio' && order.has(String(s.workout_id)))
    .sort(
      (a, b) => order.get(String(a.workout_id))! - order.get(String(b.workout_id))! || Number(a.ord) - Number(b.ord),
    );
  return groupCardioSessions(
    rows.map((s) => {
      const w = workouts[order.get(String(s.workout_id))!];
      return {
        workout_id: String(s.workout_id),
        exercise_id: String(s.exercise_id),
        duration_s: s.duration_s == null ? null : Number(s.duration_s),
        rounds: s.rounds == null ? null : Number(s.rounds),
        duration_min: Number(w.duration_min ?? 0),
        rpe: w.rpe == null ? null : Number(w.rpe),
      };
    }),
  );
}

/** Músculos trabajados ayer en pesas, para cuidar el hombro como lo hace el servidor. */
export async function localYesterdayMuscles(date: string): Promise<string[]> {
  const yesterday = addDays(date, -1);
  const ids = new Set(
    (await localDb.table('workout').toArray())
      .filter((w) => !w.deleted_at && w.local_date === yesterday)
      .map((w) => String(w.id)),
  );
  if (!ids.size) return [];
  const sets = (
    await localDb
      .table('gym_set')
      .where('workout_id')
      .anyOf([...ids])
      .toArray()
  ).filter((s) => !s.deleted_at);
  const found = await localDb.exercises.bulkGet(
    [...new Set(sets.map((s) => String(s.exercise_id)))].filter((id) => !isMobility(id)),
  );
  return found.flatMap((e) => (Array.isArray(e?.muscle_groups) ? (e.muscle_groups as string[]) : []));
}

/** Datos del teléfono para estimar pesos iniciales y progresar, con los mismos filtros que el servidor. */
export async function loadStartingContext(
  date: string,
  s: { constraints: DerivedConstraints; readiness: ReadinessSummary; beginner: boolean },
): Promise<StartingContext & { sessions: Map<string, GymSession[]> }> {
  const [profile, bodies, workouts, sets] = await Promise.all([
    localDb.table('profile').get('profile'),
    localDb.table('body_metric').toArray(),
    localDb.table('workout').toArray(),
    localDb.table('gym_set').toArray(),
  ]);
  const body = bodies
    .filter((b) => !b.deleted_at && b.weight_kg != null && String(b.local_date) <= date)
    .sort(
      (a, b) =>
        String(b.local_date).localeCompare(String(a.local_date)) ||
        String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')),
    )[0];
  // La clave ordena como el servidor: fecha, hora de inicio e id.
  const past = new Map(
    workouts
      .filter((w) => !w.deleted_at && String(w.local_date) < date)
      .map((w) => [String(w.id), { date: String(w.local_date), key: `${w.local_date}|${w.started_at ?? ''}|${w.id}` }]),
  );
  const rows = sets
    .flatMap((g) => {
      const w = past.get(String(g.workout_id));
      if (!w || g.deleted_at || (g.block && g.block !== 'principal') || !(Number(g.reps) > 0)) return [];
      return [
        {
          key: w.key,
          ord: Number(g.ord ?? 0),
          exercise_id: String(g.exercise_id),
          workout_id: String(g.workout_id),
          date: w.date,
          reps: Number(g.reps),
          weight_kg: g.weight_kg == null ? null : Number(g.weight_kg),
          rir: g.rir == null ? null : Number(g.rir),
        },
      ];
    })
    .sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : a.ord - b.ord));
  const sessions = groupGymSessions(rows);
  return {
    date,
    sessions,
    lifts: [...sessions].map(([exercise_id, l]) => ({ exercise_id, ...l[0]! })),
    bodyKg: body ? Number(body.weight_kg) : null,
    sex: profile?.sex === 'M' || profile?.sex === 'F' ? profile.sex : null,
    beginner: s.beginner,
    reduce: startingReductions(s.constraints, s.readiness),
  };
}

/** Como en el servidor: qué sugerir en automático sin semana configurada. `rows` son los entrenos de los últimos 28 días. */
export function localAutoBase(
  profile: Record<string, unknown> | undefined,
  rows: readonly Record<string, unknown>[],
): AutoKind {
  const mp = profile?.movement_profile;
  const kinds = rows.map((w) => w.kind ?? 'swim');
  return defaultAutoKind({
    movement: isMovementProfile(mp) ? mp : getMovementProfile(),
    goal: profile?.goal == null ? null : String(profile.goal),
    swims: kinds.includes('swim'),
    lifts: kinds.includes('gym'),
    others: kinds.includes('other'),
  });
}

/** Estado de hoy, catálogo e historial guardados en el teléfono. */
export async function loadLocalContext(date: string, yesterdayGymMuscles: string[] = []) {
  const wellness = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
  const d28 = addDays(date, -28);
  const rawWorkouts = (await localDb.table('workout').toArray()).filter(
    (w) => !w.deleted_at && String(w.local_date) >= d28 && String(w.local_date) <= date,
  );
  const allWorkouts = rawWorkouts.map((w) => ({
    local_date: String(w.local_date),
    kind: (w.kind as 'swim' | 'gym' | 'other') ?? 'swim',
    activity: w.activity == null ? null : String(w.activity),
    duration_min: Number(w.duration_min ?? 30),
    distance_m: w.distance_m == null ? null : Number(w.distance_m),
    rpe: w.rpe == null ? null : Number(w.rpe),
    load_srpe: w.load_srpe == null ? null : Number(w.load_srpe),
  })) satisfies (WorkoutHistoryRow & { activity: string | null })[];

  const toCatalog = (e: Record<string, unknown>) =>
    ({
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
    wellness: withCarriedPain(
      wellness && !wellness.deleted_at ? (wellness as NonNullable<ReadinessInput['wellness']>) : null,
      await localDb.table('wellness').toArray(),
      date,
    ),
    workouts28d: allWorkouts,
    yesterdayGymMuscles,
  });
  const { readiness } = derived;
  const profile = await localDb.table('profile').get('profile');
  const birth = typeof profile?.birth_date === 'string' ? profile.birth_date : null;
  const constraints_before_today = withProfileCare(derived.constraints, {
    conditions: parseConditions(profile?.conditions),
    age: ageFromBirthDate(birth, date),
  });
  const constraints = withTodayTraining(constraints_before_today, allWorkouts, date);
  const plan_dose = planDose(activePlan((await localDb.table('plan').toArray()) as PlanRow[], date), date);
  const cardioSessions = await localCardioSessions(date);
  return {
    wellness,
    rawWorkouts,
    catalog,
    readiness,
    constraints,
    /** Sin contar lo entrenado hoy: para mostrar la rutina que ya se hizo. */
    constraints_before_today,
    cardioSessions,
    plan_dose,
    ownExercises,
    beginner: isBeginner(allWorkouts),
  };
}
