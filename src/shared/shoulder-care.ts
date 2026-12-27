import { muscleOf } from './muscle-group';
import type { ConstraintCode } from './readiness';
import {
  ALLOWED_SHOULDER_REHAB_IDS,
  estimateGymMinutes,
  type CatalogExercise,
  type ShoulderCare,
  type SuggestedWorkout,
} from './workout-templates';

/** Series de pecho, espalda y hombro en 7 días a partir de las cuales, la víspera de nadar, ya toca descansarlos. Criterio propio. */
const UPPER_SETS_ENOUGH = 8;
const EASED_SETS = 2;
const EASED_RIR = 3;

/** Cuánto cuidar el hombro hoy porque mañana se nada. */
export function shoulderCare(a: {
  swimsTomorrow: boolean;
  upperSets: number;
  codes: readonly ConstraintCode[];
}): ShoulderCare | undefined {
  if (!a.swimsTomorrow) return undefined;
  // `sin_paletas` sale con dolor de hombro de 2 o más y si ayer hubo empuje.
  const loaded = a.codes.includes('sin_paletas') || a.codes.includes('prehab_hombro');
  return loaded || a.upperSets >= UPPER_SETS_ENOUGH ? 'completo' : 'ligero';
}

type Catalog = ReadonlyMap<string, Pick<CatalogExercise, 'muscle_groups'>>;
function isUpper(id: string, catalog: Catalog): boolean {
  const ex = catalog.get(id);
  const m = ex && !ALLOWED_SHOULDER_REHAB_IDS.has(id) ? muscleOf(ex) : null;
  return m === 'pecho' || m === 'espalda' || m === 'hombro';
}
/** ¿La rutina trae trabajo de pecho, espalda u hombro, aparte del preventivo? */
export const hasUpperWork = (w: SuggestedWorkout, catalog: Catalog): boolean =>
  (w.gym_exercises ?? []).some((e) => isUpper(e.exercise_id, catalog));

/** Con cuidado ligero, el tren superior va con pocas series y lejos del límite. Va después de la progresión, que reescribe las series. */
export function easeUpperBody(
  w: SuggestedWorkout,
  care: ShoulderCare | undefined,
  catalog: Catalog,
  durationMin: number,
): SuggestedWorkout {
  if (care !== 'ligero' || !hasUpperWork(w, catalog)) return w;
  const gym_exercises = w.gym_exercises!.map((e) =>
    isUpper(e.exercise_id, catalog) ? { ...e, sets: Math.min(e.sets, EASED_SETS), rir: Math.max(e.rir, EASED_RIR) } : e,
  );
  return { ...w, gym_exercises, estimated_duration_min: estimateGymMinutes(gym_exercises, durationMin) };
}
