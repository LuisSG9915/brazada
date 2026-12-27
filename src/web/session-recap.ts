import {
  isStrengthSet,
  strengthHistories,
  type StrengthMode,
  type StrengthSet,
  type StrengthWorkout,
} from '../shared/strength';
import { localDb } from './db/local';
import type { LoggedEntry } from './rutina-player';
import { isTimedExercise } from '../shared/progression';
import { piecesPerRep } from '../shared/starting-weight';

export type Mark = { name: string; mode: StrengthMode; weight_kg: number | null; reps: number };
export type Recap = {
  kg: number;
  /** Algún peso se contó por las dos manos. */ pairs: boolean;
  marks: Mark[];
  muscles: { name: string; sets: number }[];
};

const NOW_ID = 'esta-sesion';
/** Diferencia que deja pasar de libras a kilos y de vuelta. */
const SAME_KG = 0.05;
const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Los segundos de una plancha no son repeticiones. */
const kgOf = (l: LoggedEntry) =>
  l.block || isTimedExercise({ id: l.exercise_id, name: l.name })
    ? 0
    : (num(l.reps) ?? 0) * (num(l.weight_kg) ?? 0) * piecesPerRep(l.exercise_id);

/** Kilos movidos según lo anotado; un peso «cada una» cuenta por las dos manos. */
export const movedKg = (logged: LoggedEntry[]): number => Math.round(logged.reduce((sum, l) => sum + kgOf(l), 0));
export const usesPairs = (logged: LoggedEntry[]): boolean =>
  logged.some((l) => piecesPerRep(l.exercise_id) === 2 && kgOf(l) > 0);

/** Marcas de esta sesión contra todo lo anterior, también lo de hoy. La primera vez de un ejercicio, o la primera con peso, no es marca: no hay con qué comparar. */
export function newMarks(
  logged: LoggedEntry[],
  date: string,
  workouts: StrengthWorkout[],
  sets: StrengthSet[],
): Mark[] {
  const names = new Map(logged.map((l) => [l.exercise_id, l.name]));
  const nameOf = (id: string) => names.get(id);
  const before = strengthHistories(workouts, sets, nameOf);
  const now = strengthHistories(
    [{ id: NOW_ID, local_date: date }],
    logged
      .filter((l) => !l.block)
      .map((l): StrengthSet => ({
        workout_id: NOW_ID,
        exercise_id: l.exercise_id,
        reps: num(l.reps),
        weight_kg: num(l.weight_kg),
        rir: num(l.rir),
      })),
    nameOf,
  );
  const kept = new Set(workouts.filter((w) => !w.deleted_at).map((w) => w.id));
  /** Más repeticiones que nunca con un peso que ya se había hecho, aunque antes hubiera uno más pesado. */
  const moreReps = (id: string, kg: number, reps: number) => {
    const past = sets.filter(
      (s) => s.exercise_id === id && isStrengthSet(s) && kept.has(s.workout_id) && (s.weight_kg ?? 0) >= kg - SAME_KG,
    );
    return past.some((s) => s.weight_kg! <= kg + SAME_KG) && past.every((s) => s.reps! < reps);
  };
  return [...now].flatMap(([id, h]) => {
    const old = before.get(id);
    if (!old || old.mode !== h.mode) return [];
    const { value, reps } = h.record;
    const beats = value > old.record.value || (value === old.record.value && reps > old.record.reps);
    const best = h.sessions[0]!.best;
    const more = h.mode === 'weight' && best.weight_kg != null && moreReps(id, best.weight_kg, best.reps);
    return beats || more ? [{ name: names.get(id)!, mode: h.mode, ...best }] : [];
  });
}

/** Resumen de lo hecho con lo guardado en el teléfono. */
export async function loadRecap(logged: LoggedEntry[], date: string): Promise<Recap> {
  const main = logged.filter((l) => !l.block);
  const ids = [...new Set(main.map((l) => l.exercise_id))];
  const sets = ids.length
    ? ((await localDb.table('gym_set').where('exercise_id').anyOf(ids).toArray()) as unknown as StrengthSet[])
    : [];
  const workouts = (
    (await localDb.table('workout').bulkGet([...new Set(sets.map((s) => s.workout_id))])) as unknown as (
      StrengthWorkout | undefined
    )[]
  ).filter((w): w is StrengthWorkout => !!w);
  const catalog = new Map(
    (await localDb.exercises.bulkGet(ids)).flatMap((e) => (e ? [[String(e.id), e] as const] : [])),
  );
  const muscles = new Map<string, number>();
  for (const l of main) {
    const groups = catalog.get(l.exercise_id)?.muscle_groups;
    const first = Array.isArray(groups) ? String(groups[0] ?? '') : '';
    if (first) muscles.set(first, (muscles.get(first) ?? 0) + 1);
  }
  return {
    kg: movedKg(logged),
    pairs: usesPairs(logged),
    marks: newMarks(logged, date, workouts, sets),
    muscles: [...muscles]
      .map(([name, n]) => ({ name, sets: n }))
      .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name, 'es'))
      .slice(0, 4),
  };
}
