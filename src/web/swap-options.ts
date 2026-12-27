import { strengthCatalog } from '../shared/combined-session';
import { addDays } from '../shared/dates';
import { swapOptions } from '../shared/exercise-swap';
import { withPlanDose } from '../shared/plan';
import { withStartingWeights } from '../shared/starting-weight';
import { allowedPlaces, planForDate } from '../shared/training-profile';
import type { SuggestedGymExercise, SuggestedWorkout } from '../shared/workout-templates';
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
  const starting = await loadStartingContext(date, {
    constraints: withPlanDose(constraints, plan_dose),
    readiness,
    beginner,
  });
  const tp = cachedTrainingProfile();
  const home = workout.activity === 'casa';
  const safe = strengthCatalog(catalog, readiness, constraints, beginner);
  // El que se cambia puede no ser apto hoy; aun así dice qué músculo toca.
  const now = catalog.find((e) => e.id === current.exercise_id);
  const options = swapOptions(current, workout, {
    catalog: now && !safe.includes(now) ? [...safe, now] : safe,
    constraints,
    allowedPlaces: tp?.activities.length
      ? allowedPlaces(tp, home ? 'casa' : 'gimnasio')
      : home
        ? new Set(['casa'])
        : undefined,
    protectShoulders: Boolean(tp?.activities.length && planForDate(tp, addDays(date, 1)).activity === 'natacion'),
    known: new Set(starting.lifts.map((l) => l.exercise_id)),
  });
  return withStartingWeights({ ...workout, gym_exercises: options }, starting).gym_exercises ?? [];
}
