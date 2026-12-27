import { addDays } from '../shared/dates';
import { isStrengthSet, type StrengthSet } from '../shared/strength';
import { listSessions, muscleOf, type SessionOption, type WorkoutRow } from '../shared/exercise-library';
import { withPlanDose } from '../shared/plan';
import type { DerivedConstraints, ReadinessSummary } from '../shared/readiness';
import { needsLowImpact, strengthCatalog } from '../shared/combined-session';
import { homeCatalog } from '../shared/home-catalog';
import { missingFor, resolveGear, type ResolvedGear } from '../shared/home-gear';
import { GOAL_RANGES, type Goal } from '../shared/progression';
import { allowedPlaces } from '../shared/training-profile';
import {
  isExerciseAllowed,
  isJumpExercise,
  minRirFor,
  type CatalogExercise,
  type SuggestedWorkout,
} from '../shared/workout-templates';
import { localDb } from './db/local';
import { withStartingWeights } from '../shared/starting-weight';
import { loadLocalContext, loadStartingContext, localYesterdayMuscles } from './local-context';
import { cachedTrainingProfile } from './training-profile';

export type Library = {
  sessions: SessionOption[];
  catalog: CatalogExercise[];
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  /** Equipo de casa; `null` si las sesiones son de gimnasio. */
  gear: ResolvedGear | null;
};

/** Lo que hoy no conviene: dolor, fatiga o saltos que habría que cambiar. */
export const isDiscouraged = (ex: CatalogExercise, lib: Library): boolean =>
  !isExerciseAllowed(ex, lib.constraints) ||
  (needsLowImpact(lib.readiness, lib.constraints) != null && isJumpExercise(ex));

/** Lo que falta para hacerlo en casa; vacío en el gimnasio. */
export const missingHere = (ex: CatalogExercise, lib: Pick<Library, 'gear'>): string[] =>
  lib.gear ? missingFor(ex, lib.gear) : [];

/** Sesiones y ejercicios de la fecha, armados con lo guardado en el teléfono. */
export async function loadLibrary(date: string, durationMin = 45, place?: 'casa' | 'gimnasio'): Promise<Library> {
  const [{ catalog, ownExercises, readiness, constraints, beginner, plan_dose }, profile] = await Promise.all([
    localYesterdayMuscles(date).then((m) => loadLocalContext(date, m)),
    localDb.table('profile').get('profile'),
  ]);
  const pool = profile?.pool_length_m === 50 ? 50 : 25;
  const tp = cachedTrainingProfile();
  const acts = tp?.activities ?? [];
  const gymActivity = place ?? (acts.includes('casa') && !acts.includes('gimnasio') ? 'casa' : 'gimnasio');
  const gear = gymActivity === 'casa' ? resolveGear(tp) : null;
  const planned = withPlanDose(constraints, plan_dose);
  const starting = await loadStartingContext(date, { constraints: planned, readiness, beginner });
  const goal = String(profile?.goal) in GOAL_RANGES ? (profile!.goal as Goal) : 'mantener';
  const usable = gear ? homeCatalog(catalog, { gear, starting, goal, minRir: minRirFor(planned) }) : catalog;
  const sessions = listSessions({
    durationMin,
    constraints,
    poolLengthM: pool,
    medianSwimM: readiness.median_swim_m,
    // Sin perfil no se dan por hechas las paletas, igual que en la sugerencia.
    swimEquipment: tp && acts.includes('natacion') ? tp.equipment.natacion : ['aletas', 'pull_buoy', 'snorkel'],
    catalog: strengthCatalog(usable, readiness, constraints, beginner),
    ...(gear
      ? { allowedPlaces: gear.places, home: { catalog, gear } }
      : tp && acts.includes('gimnasio')
        ? { allowedPlaces: allowedPlaces(tp, 'gimnasio') }
        : {}),
    gymActivity,
  });
  const weighed = { ...starting, ...(gear ? { gear } : {}) };
  return {
    gear,
    sessions: sessions.map((s) => ({ ...s, workout: s.workout && withStartingWeights(s.workout, weighed) })),
    catalog: [...catalog, ...ownExercises],
    readiness,
    constraints,
  };
}

const LOAD_DAYS = 6;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Series de los últimos 7 días por músculo principal, con más peso las recientes, y los ejercicios del último entreno de fuerza. */
export type RecentLoad = { load: (exerciseId: string) => number; last: Set<string> };
export async function loadRecentLoad(date: string): Promise<RecentLoad> {
  const workouts = (
    await localDb.table('workout').where('local_date').between(addDays(date, -LOAD_DAYS), date, true, true).toArray()
  ).filter((w) => !w.deleted_at);
  const [sets, exercises] = await Promise.all([
    localDb
      .table('gym_set')
      .where('workout_id')
      .anyOf(workouts.map((w) => String(w.id)))
      .toArray() as unknown as Promise<StrengthSet[]>,
    localDb.exercises.toArray() as unknown as Promise<CatalogExercise[]>,
  ]);
  const muscles = new Map(exercises.map((e) => [e.id, muscleOf(e)]));
  const freshness = new Map(
    workouts.map((w) => [String(w.id), 1 - daysBetween(String(w.local_date), date) / (LOAD_DAYS + 1)]),
  );
  const done = new Map<string, number>();
  for (const s of sets) {
    const m = muscles.get(s.exercise_id);
    if (m && isStrengthSet(s)) done.set(m, (done.get(m) ?? 0) + (freshness.get(s.workout_id) ?? 0));
  }
  const strength = sets.filter(isStrengthSet);
  const when = new Map(workouts.map((w) => [String(w.id), `${w.local_date}|${w.started_at ?? ''}|${w.id}`]));
  const newest = strength.reduce<string | null>(
    (a, s) => (a == null || when.get(s.workout_id)! > when.get(a)! ? s.workout_id : a),
    null,
  );
  return {
    load: (id) => done.get(muscles.get(id) ?? '') ?? 0,
    last: new Set(strength.filter((s) => s.workout_id === newest).map((s) => s.exercise_id)),
  };
}

export async function loadWorkouts(): Promise<WorkoutRow[]> {
  return (await localDb.table('workout').toArray()) as unknown as WorkoutRow[];
}

/**
 * Deja la sesión lista para el reproductor o el registro.
 * El avance se guarda por `template_id`: con la duración incluida, una sesión de 30 min no retoma la de 60.
 */
export async function saveDraft(date: string, workout: SuggestedWorkout, durationMin: number): Promise<void> {
  const picked = { ...workout, template_id: `manual:${workout.template_id}:${durationMin}` };
  await localDb.meta.put({ key: 'workout_draft', value: { date, suggestionId: null, workout: picked } });
}
