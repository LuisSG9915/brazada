import type { Level } from '../shared/exercise-meta';
import type { MuscleGroup } from '../shared/exercise-library';

/** Cómo estaba la lista de ejercicios al abrir una ficha, para dejarla igual al volver. */
export type ExerciseListState = {
  q: string;
  muscle: MuscleGroup | '';
  place: string;
  level: Level | '';
  limit: number;
  /** Ejercicio abierto y a qué altura de la pantalla estaba. */
  id: string;
  top: number;
};

let saved: { list: string; state: ExerciseListState } | null = null;

/** `list` distingue pestaña y día: lo guardado en Pesas no se aplica en Movilidad. */
export function rememberExerciseList(list: string, state: ExerciseListState): void {
  saved = { list, state };
}

/** Se usa una sola vez: entrar de nuevo a la lista por otro camino empieza limpio. */
export function takeExerciseList(list: string): ExerciseListState | null {
  const state = saved?.list === list ? saved.state : null;
  saved = null;
  return state;
}

/** Ir a una pantalla que no es la lista ni una ficha olvida lo guardado. */
export function forgetExerciseListOutside(path: string): void {
  if (path !== '/entreno/sugerido' && !path.startsWith('/entreno/ejercicio/')) saved = null;
}
