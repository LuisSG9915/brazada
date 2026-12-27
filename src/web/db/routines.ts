import { newId } from '../../shared/ids';
import {
  MAX_ROUTINES,
  MAX_ROUTINE_EXERCISES,
  ROUTINE_JSON_MAX,
  ROUTINE_NAME_MAX,
  cleanPairs,
  parseRoutineExercises,
  validExercise,
  type Routine,
  type RoutineExercise,
} from '../../shared/routines';
import { localDb, remove, restore, save } from './local';

const table = () => localDb.table('routine');

export async function loadRoutines(): Promise<Routine[]> {
  return ((await table().toArray()) as Routine[]).filter((r) => !r.deleted_at).sort((a, b) => a.id.localeCompare(b.id));
}

export type RoutineInput = { id?: string; name: string; exercises: RoutineExercise[] };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** «Pecho», «Pecho 2»… sin pasarse del largo. */
function freeName(name: string, taken: string[]): string {
  let out = name;
  for (let i = 2; taken.some((t) => same(t, out)); i++)
    out = `${name.slice(0, ROUTINE_NAME_MAX - String(i).length - 1)} ${i}`;
  return out;
}

/** Crea o cambia una rutina y devuelve su id. Lanza Error con un texto para la persona. `rename`: si el nombre ya existe, le agrega un número. */
export async function saveRoutine(input: RoutineInput, { rename = false } = {}): Promise<string> {
  let name = input.name.trim().slice(0, ROUTINE_NAME_MAX);
  if (!name) throw new Error('Ponle nombre a tu rutina.');
  if (!input.exercises.length) throw new Error('Agrega al menos un ejercicio.');
  if (input.exercises.length > MAX_ROUTINE_EXERCISES)
    throw new Error(`Una rutina lleva máximo ${MAX_ROUTINE_EXERCISES} ejercicios.`);
  if (!input.exercises.every(validExercise)) throw new Error('Revisa series, repeticiones y descanso.');
  const exercises = JSON.stringify(cleanPairs(input.exercises));
  if (new Set(input.exercises.map((e) => e.exercise_id)).size < input.exercises.length)
    throw new Error('Un ejercicio está repetido.');
  if (exercises.length > ROUTINE_JSON_MAX) throw new Error('Tu rutina es muy larga. Quita algún ejercicio.');
  const id = input.id ?? newId();
  await localDb.transaction('rw', table(), localDb.outbox, async () => {
    const others = (await loadRoutines()).filter((r) => r.id !== id);
    if (!input.id && others.length >= MAX_ROUTINES)
      throw new Error(`Llegaste a ${MAX_ROUTINES} rutinas. Quita una para crear otra.`);
    // Dos teléfonos pueden crear el mismo nombre: solo estorba si es nueva o si se cambió.
    const kept = input.id != null && same(((await table().get(id)) as Routine | undefined)?.name ?? '', name);
    if (rename)
      name = freeName(
        name,
        others.map((r) => r.name),
      );
    else if (!kept && others.some((r) => same(r.name, name))) throw new Error('Ya tienes una rutina con ese nombre.');
    await save('routine', { id, name, exercises });
  });
  return id;
}

/** Agrega al final; false si ya estaba. Relee la rutina: otro teléfono pudo cambiarla. */
export async function addToRoutine(id: string, ex: RoutineExercise): Promise<boolean> {
  return localDb.transaction('rw', table(), localDb.outbox, async () => {
    const cur = (await table().get(id)) as Routine | undefined;
    const list = cur && !cur.deleted_at ? parseRoutineExercises(cur.exercises) : null;
    if (!cur || !list) throw new Error('No se pudo leer esa rutina.');
    if (list.some((e) => e.exercise_id === ex.exercise_id)) return false;
    await saveRoutine({ id, name: cur.name, exercises: [...list, ex] });
    return true;
  });
}

export const deleteRoutine = (id: string): Promise<void> => remove('routine', id);
export const restoreRoutine = (id: string): Promise<boolean> => restore('routine', id);
