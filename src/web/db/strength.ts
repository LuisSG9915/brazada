import { strengthHistories, type StrengthHistory, type StrengthSet, type StrengthWorkout } from '../../shared/strength';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { localDb } from './local';

export type ExerciseStrength = { id: string; name: string; history: StrengthHistory };

/** Historial de fuerza desde lo guardado en el teléfono; del ejercicio más reciente al más antiguo. */
export async function loadStrength(exerciseId?: string): Promise<ExerciseStrength[]> {
  const table = localDb.table('gym_set');
  const sets = (
    exerciseId ? await table.where('exercise_id').equals(exerciseId).toArray() : await table.toArray()
  ) as StrengthSet[];
  if (!sets.length) return [];
  const workouts = (
    (await localDb.table('workout').bulkGet([...new Set(sets.map((s) => s.workout_id))])) as (
      StrengthWorkout | undefined
    )[]
  ).filter((w): w is StrengthWorkout => !!w);
  const ids = [...new Set(sets.map((s) => s.exercise_id))];
  const read = async () =>
    new Map((await localDb.exercises.bulkGet(ids)).flatMap((x) => (x ? [[x.id, String(x.name)] as const] : [])));
  let names = await read();
  // Sin el nombre no se sabe si sus «repeticiones» son segundos (planchas).
  if (ids.some((i) => !names.has(i))) {
    await refreshExerciseCatalog(true);
    names = await read();
  }
  return [...strengthHistories(workouts, sets, (i) => names.get(i))]
    .map(([id, history]) => ({ id, name: names.get(id) ?? 'Ejercicio', history }))
    .sort(
      (a, b) =>
        b.history.sessions.at(-1)!.date.localeCompare(a.history.sessions.at(-1)!.date) ||
        a.name.localeCompare(b.name, 'es'),
    );
}
