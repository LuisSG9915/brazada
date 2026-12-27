/** Rutinas propias: tipos y reglas sin Zod, para que el cliente no lo arrastre. */
export type RoutineExercise = {
  exercise_id: string;
  /** Copia del nombre, por si el ejercicio ya no está en el teléfono. */
  name: string;
  sets: number;
  /** Repeticiones, o segundos en los ejercicios por tiempo. */
  reps: number;
  rest_s: number;
  superset_next?: boolean;
};
export type Routine = { id: string; name: string; exercises: string; updated_at?: string; deleted_at?: string | null };

export const ROUTINE_NAME_MAX = 60;
export const MAX_ROUTINES = 30;
export const MAX_ROUTINE_EXERCISES = 30;
export const ROUTINE_JSON_MAX = 12_000;
/** Mínimo de descanso 15 s: el reproductor lee 0 como «sin dato». */
export const ROUTINE_LIMITS = { sets: [1, 20], reps: [1, 600], rest_s: [15, 600] } as const;

const inRange = (v: unknown, [min, max]: readonly [number, number]): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

export const validExercise = (e: Partial<RoutineExercise> | null | undefined): e is RoutineExercise =>
  !!e &&
  typeof e.exercise_id === 'string' &&
  e.exercise_id.length > 0 &&
  e.exercise_id.length <= 64 &&
  typeof e.name === 'string' &&
  e.name.trim().length > 0 &&
  e.name.length <= 200 &&
  inRange(e.sets, ROUTINE_LIMITS.sets) &&
  inRange(e.reps, ROUTINE_LIMITS.reps) &&
  inRange(e.rest_s, ROUTINE_LIMITS.rest_s);

/** El último no abre superserie, y el segundo de una pareja tampoco. */
export function cleanPairs(list: readonly RoutineExercise[]): RoutineExercise[] {
  let inPair = false;
  return list.map(({ superset_next, ...e }, i) => {
    const opens = Boolean(superset_next) && !inPair && i + 1 < list.length;
    inPair = opens;
    return opens ? { ...e, superset_next: true } : e;
  });
}

/** null si el texto no es una lista válida de 1 a 30 ejercicios distintos. */
export function parseRoutineExercises(json: string): RoutineExercise[] | null {
  if (json.length > ROUTINE_JSON_MAX) return null;
  try {
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list) || !list.length || list.length > MAX_ROUTINE_EXERCISES || !list.every(validExercise))
      return null;
    if (new Set(list.map((e) => e.exercise_id)).size !== list.length) return null;
    return cleanPairs(
      list.map(({ exercise_id, name, sets, reps, rest_s, superset_next }) => ({
        exercise_id,
        name,
        sets,
        reps,
        rest_s,
        ...(superset_next ? { superset_next } : {}),
      })),
    );
  } catch {
    return null;
  }
}

/** Separa la pareja de la que forma parte `i`. */
const split = (list: readonly RoutineExercise[], i: number): RoutineExercise[] =>
  cleanPairs(
    list.map((e, k) => (k === i || (k === i - 1 && e.superset_next) ? { ...e, superset_next: undefined } : e)),
  );

export function moveExercise(list: readonly RoutineExercise[], i: number, by: 1 | -1): RoutineExercise[] {
  const to = i + by;
  if (to < 0 || to >= list.length) return [...list];
  const next = split(split(list, i), to);
  [next[i], next[to]] = [next[to]!, next[i]!];
  return cleanPairs(next);
}

export const removeExercise = (list: readonly RoutineExercise[], i: number): RoutineExercise[] =>
  cleanPairs(split(list, i).filter((_, k) => k !== i));

/** Une `i` con el siguiente, o lo separa. No hace nada si alguno ya está en otra pareja. */
export function togglePair(list: readonly RoutineExercise[], i: number): RoutineExercise[] {
  if (list[i]?.superset_next) return split(list, i);
  if (i + 1 >= list.length || list[i - 1]?.superset_next || list[i + 1]?.superset_next) return [...list];
  return cleanPairs(list.map((e, k) => (k === i ? { ...e, superset_next: true } : e)));
}

export const routineTotals = (list: readonly RoutineExercise[]) => ({
  exercises: list.length,
  sets: list.reduce((n, e) => n + e.sets, 0),
});
