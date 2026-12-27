import { rangeFor } from './gym-progression';
import { missingFor, weightsFor, type ResolvedGear } from './home-gear';
import { MIN_HOME_REPS, isTimedExercise, type Goal } from './progression';
import { estimated1rm, repsWith, type StartingContext } from './starting-weight';
import type { CatalogExercise } from './workout-templates';

/** Lo que hace falta para decidir qué se puede hacer en casa. */
export type HomeKit = { gear: ResolvedGear; starting: StartingContext; goal: Goal; minRir: number };

/** Hay equipo, hay par si hace falta y el peso más ligero no es demasiado. */
export function canDoAtHome(ex: CatalogExercise, kit: HomeKit): boolean {
  if (missingFor(ex, kit.gear).length) return false;
  const lightest = weightsFor(ex, kit.gear)?.[0];
  if (lightest == null || isTimedExercise(ex)) return true;
  // Ya lo hizo con ese peso: un mal día baja la dosis, no quita el ejercicio.
  const own = kit.starting.lifts.find((l) => l.exercise_id === ex.id);
  if (own?.sets.some((s) => (s.weight_kg ?? 0) >= lightest - 0.03 && (s.reps ?? 0) >= MIN_HOME_REPS)) return true;
  const oneRm = estimated1rm(ex.id, kit.starting);
  if (oneRm == null) return true;
  return repsWith(oneRm, lightest, Math.max(kit.minRir, rangeFor(kit.goal, ex.id, ex).rir)) >= MIN_HOME_REPS;
}

/** Catálogo para una sesión en casa. `keepIds`: ejercicios de una rutina ya armada, que no desaparecen por falta de equipo. */
export function homeCatalog(
  catalog: CatalogExercise[],
  kit: HomeKit,
  keepIds: Iterable<string> = [],
): CatalogExercise[] {
  const keep = new Set(keepIds);
  return catalog.filter((e) => keep.has(e.id) || canDoAtHome(e, kit));
}
