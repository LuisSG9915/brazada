import { strengthCatalog } from '../shared/combined-session';
import { addDays } from '../shared/dates';
import { swapOptions } from '../shared/exercise-swap';
import { withPlanDose } from '../shared/plan';
import { homeCatalog } from '../shared/home-catalog';
import { resolveGear } from '../shared/home-gear';
import { GOAL_RANGES, type Goal } from '../shared/progression';
import { recentLoad } from '../shared/recent-load';
import { shoulderCare } from '../shared/shoulder-care';
import { withStartingWeights } from '../shared/starting-weight';
import { allowedPlaces } from '../shared/training-profile';
import { minRirFor, type SuggestedGymExercise, type SuggestedWorkout } from '../shared/workout-templates';
import { localDb } from './db/local';
import { localWeekEntries } from './db/programs';
import { loadLocalContext, loadStartingContext, localYesterdayMuscles } from './local-context';
import { cachedTrainingProfile } from './training-profile';

/** Sustitutos con lo guardado en el teléfono: mismos filtros de dolor, cansancio y equipo que la sugerencia, y peso estimado. */
export async function loadSwapOptions(
  date: string,
  workout: SuggestedWorkout,
  current: SuggestedGymExercise,
): Promise<SuggestedGymExercise[]> {
  const { catalog, readiness, constraints, beginner, plan_dose } = await loadLocalContext(
    date,
    await localYesterdayMuscles(date),
  );
  const planned = withPlanDose(constraints, plan_dose);
  const starting = await loadStartingContext(date, { constraints: planned, readiness, beginner });
  const tp = cachedTrainingProfile();
  const home = workout.activity === 'casa';
  const gear = home ? resolveGear(tp) : undefined;
  const saved = String((await localDb.table('profile').get('profile'))?.goal);
  const goal = saved in GOAL_RANGES ? (saved as Goal) : 'mantener';
  const usable = gear ? homeCatalog(catalog, { gear, starting, goal, minRir: minRirFor(planned) }) : catalog;
  const safe = strengthCatalog(usable, readiness, constraints, beginner);
  // El que se cambia puede no ser apto hoy; aun así dice qué músculo toca.
  const now = catalog.find((e) => e.id === current.exercise_id);
  const options = swapOptions(current, workout, {
    catalog: now && !safe.includes(now) ? [...safe, now] : safe,
    constraints,
    allowedPlaces: gear?.places ?? (tp?.activities.length ? allowedPlaces(tp, 'gimnasio') : undefined),
    protectShoulders: shoulderCare({
      swimsTomorrow: (await localWeekEntries([addDays(date, 1)]))?.[0]?.activity === 'natacion',
      upperSets: recentLoad(starting.sessions, catalog, date).upperSets,
      codes: constraints.codes,
    }),
    known: new Set(starting.lifts.map((l) => l.exercise_id)),
  });
  return (
    withStartingWeights({ ...workout, gym_exercises: options }, { ...starting, ...(gear ? { gear } : {}) })
      .gym_exercises ?? []
  );
}
