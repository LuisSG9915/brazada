import { levelOf } from './exercise-meta';
import { muscleOf } from './exercise-library';
import { foldMuscle, isTimedExercise } from './progression';
import type { DerivedConstraints } from './readiness';
import { LOAD } from './starting-weight';
import {
  isExerciseAllowed,
  isJumpExercise,
  type CatalogExercise,
  type ShoulderCare,
  type SuggestedGymExercise,
  type SuggestedWorkout,
} from './workout-templates';

export type SwapContext = {
  /** Ya sin cardio, estiramientos ni lo que hoy no conviene (`strengthCatalog`). */
  catalog: CatalogExercise[];
  constraints: DerivedConstraints;
  /** Equipo que tiene; sin perfil, cualquiera. */
  allowedPlaces?: Set<string>;
  protectShoulders?: ShoulderCare;
  /** Ejercicios que ya ha registrado. */
  known: Set<string>;
};

const EXPLOSIVE = /swing|slam|throw|clean|snatch|jerk/i;
export const isExplosive = (e: CatalogExercise) => EXPLOSIVE.test(e.id) || isJumpExercise(e);
export const isOneSided = (e: CatalogExercise) => /\ba una? (brazo|pierna|mano)\b/.test(e.name);
/** Con un aparato ocupado no sirven seis variantes del mismo. */
const MAX_PER_PLACE = 2;

/**
 * Ejercicios que cumplen lo mismo que `current`, del más al menos parecido. Conserva series, repeticiones, RIR y
 * descanso; el peso no se hereda, porque 40 kg en máquina no son 40 kg en mancuernas.
 */
export function swapOptions(
  current: SuggestedGymExercise,
  workout: SuggestedWorkout,
  ctx: SwapContext,
  limit = 6,
): SuggestedGymExercise[] {
  const base = ctx.catalog.find((e) => e.id === current.exercise_id);
  if (!base) return [];
  const original = current.swapped_from;
  const used = new Set((workout.gym_exercises ?? []).map((e) => e.exercise_id));
  const main = foldMuscle(base.muscle_groups[0] ?? '');
  const group = muscleOf(base);
  const family = LOAD[base.id]?.family;
  const timed = isTimedExercise(base);
  const place = base.place ?? 'casa';

  const score = (e: CatalogExercise): number | null => {
    if (e.id === original) return 100;
    if (used.has(e.id) || isTimedExercise(e) !== timed) return null;
    const sameMuscle = foldMuscle(e.muscle_groups[0] ?? '') === main;
    const sameFamily = family != null && LOAD[e.id]?.family === family;
    if (!sameFamily && !sameMuscle && (group == null || muscleOf(e) !== group)) return null;
    const to = e.place ?? 'casa';
    return (
      (sameFamily ? 8 : 0) +
      (sameMuscle ? 4 : 0) +
      // Si la máquina está ocupada, lo útil suele ser otro equipo.
      (to !== place ? 1 : 0) +
      (ctx.known.has(e.id) ? 2 : 0) -
      // Sin peso no sustituye bien a un ejercicio con carga, y al revés.
      ((to === 'casa') !== (place === 'casa') ? 3 : 0) -
      (levelOf(e.id) === 'experto' ? 3 : 0) -
      (isExplosive(e) && !isExplosive(base) ? 6 : 0) -
      (isOneSided(e) !== isOneSided(base) ? 0.5 : 0)
    );
  };

  const perPlace = new Map<string, number>();
  const ranked = ctx.catalog
    .filter(
      (e) =>
        e.id !== base.id &&
        isExerciseAllowed(e, ctx.constraints, 'cualquiera', false, ctx.allowedPlaces, ctx.protectShoulders),
    )
    .map((e) => ({ e, s: score(e) }))
    .filter((x): x is { e: CatalogExercise; s: number } => x.s != null)
    .sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name, 'es'))
    .map((x) => {
      const n = perPlace.get(x.e.place ?? 'casa') ?? 0;
      perPlace.set(x.e.place ?? 'casa', n + 1);
      return { ...x, extra: n >= MAX_PER_PLACE };
    });
  // Los que pasan del tope por equipo solo completan la lista.
  return [...ranked.filter((x) => !x.extra), ...ranked.filter((x) => x.extra)]
    .slice(0, limit)
    .sort((a, b) => b.s - a.s)
    .map(({ e }) => ({
      exercise_id: e.id,
      name: e.name,
      images: e.images,
      place: e.place,
      sets: current.sets,
      reps: current.reps,
      rir: current.rir,
      rest_s: current.rest_s,
      ...(e.id === original ? {} : { swapped_from: original ?? base.id }),
    }));
}

/** Cambia el ejercicio `idx` de las pesas. Las series hechas se quedan en el original y el nuevo toma las que faltan. */
export function swapExercise(
  w: SuggestedWorkout,
  idx: number,
  done: number,
  next: SuggestedGymExercise,
): SuggestedWorkout {
  const list = w.gym_exercises ?? [];
  const cur = list[idx];
  if (!cur || done >= cur.sets) return w;
  const changed =
    done > 0
      ? [
          { ...cur, sets: done },
          { ...next, sets: cur.sets - done },
        ]
      : [{ ...next, sets: cur.sets }];
  return { ...w, gym_exercises: [...list.slice(0, idx), ...changed, ...list.slice(idx + 1)] };
}

/** Cambia el ejercicio `idx` sin mover su lugar ni sus series: para uno que se alterna con otro. */
export function replaceExercise(w: SuggestedWorkout, idx: number, next: SuggestedGymExercise): SuggestedWorkout {
  return {
    ...w,
    gym_exercises: (w.gym_exercises ?? []).map((e, i) =>
      i === idx ? { ...next, sets: e.sets, ...(e.superset_next ? { superset_next: true } : {}) } : e,
    ),
  };
}
