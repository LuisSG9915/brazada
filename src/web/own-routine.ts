import { workoutName } from '../shared/exercise-library';
import { rangeFor } from '../shared/gym-progression';
import { withPlanDose } from '../shared/plan';
import { canDoAtHome } from '../shared/home-catalog';
import { missingFor, resolveGear, sameKg, weightsFor } from '../shared/home-gear';
import {
  GOAL_RANGES,
  atMost,
  e1rmWithRir,
  homeReps,
  isTimedExercise,
  mainSets,
  type Goal,
} from '../shared/progression';
import { parseRoutineExercises, type Routine, type RoutineExercise } from '../shared/routines';
import { LOAD, withStartingWeights } from '../shared/starting-weight';
import { unsafeItems } from '../shared/suggestion-state';
import {
  estimateGymMinutes,
  minRirFor,
  type CatalogExercise,
  type SuggestedGymExercise,
  type SuggestedWorkout,
} from '../shared/workout-templates';
import { addDays } from '../shared/dates';
import { localDb } from './db/local';
import type { RoutineInput } from './db/routines';
import { refreshExerciseCatalog } from './exercise-catalog';
import { loadLocalContext, loadStartingContext, localYesterdayMuscles } from './local-context';
import type { LoggedEntry } from './rutina-player';
import { todayLocal } from './today';
import type { Place } from './training-place';
import { cachedTrainingProfile } from './training-profile';

/** Un peso más viejo que esto ya no se da por bueno: se estima. Mismo plazo que las sugerencias. */
const WEIGHT_DAYS = 56;
/** Repeticiones de menos con que un peso todavía sirve para la rutina. */
const REPS_SLACK = 2;
const TIMED = { sets: 3, reps: 30, rest_s: 45 };

type SetRow = {
  ord?: unknown;
  exercise_id: unknown;
  reps?: unknown;
  weight_kg?: unknown;
  rir?: unknown;
  block?: unknown;
  deleted_at?: unknown;
};
export type Deduced = { exercise_id: string; sets: number; reps: number; superset_next?: boolean };
/** `reps`/`weight_kg` null = los de la última vez. */
type Item = {
  exercise_id: string;
  name?: string;
  sets: number;
  reps: number | null;
  rest_s?: number;
  superset_next?: boolean;
};

const isMain = (r: SetRow) => !r.deleted_at && (!r.block || r.block === 'principal') && Number(r.reps) > 0;
const logged = (rows: SetRow[]) =>
  mainSets(
    rows.map((r) => ({ reps: Number(r.reps), weight_kg: r.weight_kg == null ? null : Number(r.weight_kg), rir: null })),
  );

/** Ejercicios de un entreno guardado, en orden. Superserie solo si de verdad se alternaron dos vueltas o más. */
export function deduceExercises(rows: SetRow[]): Deduced[] {
  const main = rows.filter(isMain).sort((a, b) => Number(a.ord) - Number(b.ord));
  const at = new Map<string, number[]>();
  main.forEach((r, i) => at.set(String(r.exercise_id), [...(at.get(String(r.exercise_id)) ?? []), i]));
  const ids = [...at.keys()];
  const alternated = (a: number[], b?: number[]) => {
    const rounds = Math.min(a.length, b?.length ?? 0);
    if (rounds < 2) return false;
    const all = [...a, ...b!].sort((x, y) => x - y);
    const together = all.at(-1)! - all[0]! === all.length - 1;
    return (
      together &&
      Array.from({ length: rounds }, (_, i) => i).every(
        (i) => a[i] === all[0]! + i * 2 && b![i] === all[0]! + i * 2 + 1,
      )
    );
  };
  let inPair = false;
  return ids.map((id, i) => {
    const mine = at.get(id)!;
    const opens = !inPair && alternated(mine, at.get(ids[i + 1] ?? ''));
    inPair = opens;
    return {
      exercise_id: id,
      sets: mine.length,
      reps: logged(mine.map((k) => main[k]!)).best,
      ...(opens ? { superset_next: true } : {}),
    };
  });
}

export type LastSet = { date: string; reps: number; weight_kg: number | null };
/** Última vez que hizo cada ejercicio, contando hoy y sin entrenos quitados. Con `until`, sin mirar lo posterior a ese día. */
export async function lastSets(ids: string[], until?: string): Promise<Map<string, LastSet>> {
  const sets = (
    (await localDb.table('gym_set').where('exercise_id').anyOf(ids).toArray()) as (SetRow & { workout_id: string })[]
  ).filter(isMain);
  const workouts = new Map(
    (await localDb.table('workout').bulkGet([...new Set(sets.map((s) => s.workout_id))])).flatMap((w) =>
      w && !w.deleted_at && (!until || String(w.local_date) <= until) ? [[String(w.id), w] as const] : [],
    ),
  );
  const keyOf = (id: string) => {
    const w = workouts.get(id)!;
    return `${w.local_date}|${w.started_at ?? ''}|${id}`;
  };
  const out = new Map<string, LastSet>();
  for (const id of ids) {
    const own = sets.filter((s) => s.exercise_id === id && workouts.has(s.workout_id));
    if (!own.length) continue;
    const last = own.map((s) => s.workout_id).reduce((a, b) => (keyOf(b) > keyOf(a) ? b : a));
    const m = logged(own.filter((s) => s.workout_id === last));
    out.set(id, { date: String(workouts.get(last)!.local_date), reps: m.best, weight_kg: m.weight });
  }
  return out;
}

/** Ejercicios por id, incluidos los propios archivados: la rutina puede usarlos todavía. */
async function exercisesById(ids: string[]): Promise<Map<string, CatalogExercise>> {
  const read = async () =>
    new Map(
      (await localDb.exercises.bulkGet(ids)).flatMap((e) =>
        e
          ? [
              [
                String(e.id),
                {
                  id: String(e.id),
                  name: String(e.name),
                  muscle_groups: Array.isArray(e.muscle_groups) ? (e.muscle_groups as string[]) : [],
                  place: (e.place as string | null) ?? null,
                  images: Array.isArray(e.images) ? (e.images as string[]) : [],
                },
              ] as const,
            ]
          : [],
      ),
    );
  const found = await read();
  return ids.every((i) => found.has(i))
    ? found
    : refreshExerciseCatalog(true)
        .then(read)
        .catch(() => found);
}

const goalOf = (v: unknown): Goal =>
  typeof v === 'string' && Object.hasOwn(GOAL_RANGES, v) ? (v as Goal) : 'mantener';

/** Arma la rutina para el reproductor, sin cambiar lo que la persona eligió: no aplica progresión ni sustituye ejercicios. */
async function build(a: {
  template_id: string;
  title: string;
  items: Item[];
  activity: Place;
  /** Rutina propia: las repeticiones son las que escribió la persona. */
  keepReps?: boolean;
}): Promise<SuggestedWorkout> {
  const date = todayLocal();
  const ids = a.items.map((i) => i.exercise_id);
  const [{ readiness, constraints, beginner, plan_dose }, profile, last, byId] = await Promise.all([
    localYesterdayMuscles(date).then((m) => loadLocalContext(date, m)),
    localDb.table('profile').get('profile'),
    lastSets(ids),
    exercisesById(ids),
  ]);
  const goal = goalOf(profile?.goal);
  const gear = a.activity === 'casa' ? resolveGear(cachedTrainingProfile()) : null;
  const gym_exercises = a.items.map((it): SuggestedGymExercise => {
    const cat = byId.get(it.exercise_id);
    const range = rangeFor(goal, it.exercise_id, cat);
    const prev = last.get(it.exercise_id);
    const reps = it.reps ?? prev?.reps ?? range.min;
    const fits =
      prev != null &&
      prev.date >= addDays(date, -WEIGHT_DAYS) &&
      (it.reps == null || !LOAD[it.exercise_id] || prev.reps >= it.reps - REPS_SLACK);
    const last_kg = fits ? prev.weight_kg : null;
    // En casa, el último peso pudo ser uno del gimnasio.
    const avail = gear && last_kg != null ? weightsFor({ id: it.exercise_id, place: cat?.place }, gear) : undefined;
    const snapped = avail?.length ? atMost(last_kg!, avail) : last_kg;
    // Si todo lo que hay pesa más, no se hereda: lo decide la estimación, que revisa si alcanza.
    const heavier = snapped != null && last_kg != null && snapped > last_kg && !sameKg(snapped, last_kg);
    const lighter = snapped != null && last_kg != null && snapped < last_kg && !sameKg(snapped, last_kg);
    return {
      exercise_id: it.exercise_id,
      name: cat?.name ?? it.name ?? 'Ejercicio',
      images: cat?.images ?? [],
      place: cat?.place ?? null,
      sets: it.sets,
      reps:
        lighter && !a.keepReps
          ? homeReps(e1rmWithRir({ reps: prev!.reps, weight_kg: last_kg, rir: null }), snapped, range, avail!)
          : reps,
      rir: Math.max(range.rir, minRirFor(constraints)),
      rest_s: it.rest_s ?? range.rest_s,
      weight_kg: heavier ? null : snapped,
      ...(avail?.length && !heavier ? { exact_weight: true as const } : {}),
      ...(it.superset_next ? { superset_next: true } : {}),
    };
  });
  const starting = await loadStartingContext(date, {
    constraints: withPlanDose(constraints, plan_dose),
    readiness,
    beginner,
  });
  return withStartingWeights(
    {
      kind: 'gym',
      template_id: a.template_id,
      title: a.title,
      focus: 'fuerza',
      activity: a.activity,
      gym_exercises,
      estimated_duration_min: estimateGymMinutes(gym_exercises, 60),
      target_rpe: Math.min(7, constraints.rpe_max),
      rationale_es: '',
    },
    { ...starting, ...(gear ? { gear } : {}) },
    { keepReps: a.keepReps },
  );
}

async function readWorkout(id: string) {
  const w = await localDb.table('workout').get(id);
  if (!w || w.deleted_at) return null;
  const items = deduceExercises(await localDb.table('gym_set').where('workout_id').equals(id).toArray());
  return items.length ? { w, items } : null;
}

const nameFor = (w: Parameters<typeof workoutName>[0]) =>
  workoutName(w) ?? (w.activity === 'casa' ? 'Pesas en casa' : 'Pesas');

/** El mismo entreno otra vez; null si no tiene series de pesas. Repeticiones y peso van en pareja: los de la última vez de cada ejercicio. */
export async function buildRepeat(workoutId: string): Promise<SuggestedWorkout | null> {
  const src = await readWorkout(workoutId);
  return (
    src &&
    build({
      template_id: `repetir:${workoutId}`,
      title: nameFor(src.w),
      activity: src.w.activity === 'casa' ? 'casa' : 'gimnasio',
      items: src.items.map((i) => ({ ...i, reps: null })),
    })
  );
}

/** null si lo guardado no se puede leer. */
export async function buildFromRoutine(r: Routine, activity: Place): Promise<SuggestedWorkout | null> {
  const items = parseRoutineExercises(r.exercises);
  return items && build({ template_id: `rutina:${r.id}`, title: r.name, activity, items, keepReps: true });
}

/** Un ejercicio suelto con dosis y peso iniciales, para agregarlo a una rutina. */
export async function buildExercise(exercise_id: string, activity: Place): Promise<SuggestedGymExercise> {
  const cat = (await exercisesById([exercise_id])).get(exercise_id);
  const profile = await localDb.table('profile').get('profile');
  const range = rangeFor(goalOf(profile?.goal), exercise_id, cat);
  const dose = isTimedExercise({ id: exercise_id, name: cat?.name ?? '' })
    ? TIMED
    : { sets: range.sets, reps: range.min, rest_s: range.rest_s };
  return (await build({ template_id: 'suelto', title: '', activity, items: [{ exercise_id, ...dose }] }))
    .gym_exercises![0]!;
}

/** Lo que se guarda en una rutina propia de un ejercicio ya armado. */
export const toRoutineExercise = (e: SuggestedGymExercise): RoutineExercise => ({
  exercise_id: e.exercise_id,
  name: e.name,
  sets: Math.min(20, Math.max(1, e.sets)),
  reps: Math.min(600, Math.max(1, Math.round(e.reps))),
  rest_s: Math.min(600, Math.max(15, e.rest_s || 60)),
  ...(e.superset_next ? { superset_next: true } : {}),
});

/** Lo hecho en el reproductor como rutina propia. Un ejercicio que se cambió y volvió aparece una vez; uno que salió de la rutina va al final. */
export function routineFromLogged(w: SuggestedWorkout, logged: LoggedEntry[]): RoutineExercise[] {
  const main = logged.filter((l) => !l.block);
  const setsOf = (id: string) => main.filter((l) => l.exercise_id === id).length;
  const list = w.gym_exercises ?? [];
  const kept = list.map(
    (e, i) => setsOf(e.exercise_id) > 0 && list.findIndex((x) => x.exercise_id === e.exercise_id) === i,
  );
  const gone = main.filter(
    (l, i) =>
      !list.some((e) => e.exercise_id === l.exercise_id) &&
      main.findIndex((x) => x.exercise_id === l.exercise_id) === i,
  );
  return [
    ...list.flatMap(({ superset_next, ...e }, i) =>
      kept[i]
        ? [
            toRoutineExercise({
              ...e,
              sets: setsOf(e.exercise_id),
              ...(superset_next && kept[i + 1] ? { superset_next } : {}),
            }),
          ]
        : [],
    ),
    ...gone.map((l) =>
      toRoutineExercise({
        exercise_id: l.exercise_id,
        name: l.name,
        images: [],
        sets: setsOf(l.exercise_id),
        reps: Number(l.reps) || 1,
        rir: 2,
        rest_s: 60,
      }),
    ),
  ];
}

/** Rutina propia a partir de un entreno guardado; null si no tiene series de pesas. */
export async function routineFromWorkout(workoutId: string): Promise<RoutineInput | null> {
  const src = await readWorkout(workoutId);
  if (!src) return null;
  const w = await build({ template_id: '', title: nameFor(src.w), activity: 'gimnasio', items: src.items });
  return { name: w.title, exercises: w.gym_exercises!.map(toRoutineExercise) };
}

export type MissingItem = { index: number; name: string; missing: string[] };
/** Ejercicios de una rutina en casa que no se pueden hacer con el equipo que hay. */
export async function missingToday(w: SuggestedWorkout): Promise<MissingItem[]> {
  if (w.activity !== 'casa') return [];
  const gear = resolveGear(cachedTrainingProfile());
  const list = w.gym_exercises ?? [];
  const byId = await exercisesById(list.map((e) => e.exercise_id));
  const date = todayLocal();
  const { readiness, constraints, beginner, plan_dose } = await loadLocalContext(
    date,
    await localYesterdayMuscles(date),
  );
  const planned = withPlanDose(constraints, plan_dose);
  const starting = await loadStartingContext(date, { constraints: planned, readiness, beginner });
  const profile = await localDb.table('profile').get('profile');
  const kit = { gear, starting, goal: goalOf(profile?.goal), minRir: minRirFor(planned) };
  return list.flatMap((e, index) => {
    const cat = byId.get(e.exercise_id);
    const missing = missingFor({ id: e.exercise_id, place: cat?.place ?? e.place }, gear);
    // Hay con qué, pero hasta lo más ligero es demasiado.
    if (cat && !missing.length && e.weight_kg == null && !canDoAtHome(cat, kit)) missing.push('un peso más ligero');
    return missing.length ? [{ index, name: e.name, missing }] : [];
  });
}

/** Ejercicios de la rutina que hoy no convienen por dolor o cansancio. */
export async function unsafeToday(w: SuggestedWorkout): Promise<{ exercise_id: string; name: string }[]> {
  const date = todayLocal();
  const { readiness, constraints } = await loadLocalContext(date, await localYesterdayMuscles(date));
  const list = w.gym_exercises ?? [];
  const bad = new Set(
    unsafeItems(w, readiness, constraints, [...(await exercisesById(list.map((e) => e.exercise_id))).values()])
      .exercise_ids,
  );
  return list.filter((e) => bad.has(e.exercise_id)).map(({ exercise_id, name }) => ({ exercise_id, name }));
}

/** La rutina sin esos ejercicios; si se va uno de una superserie, el otro queda solo. */
export function withoutExercises(w: SuggestedWorkout, ids: string[]): SuggestedWorkout {
  const list = w.gym_exercises ?? [];
  const gone = (i: number) => list[i] != null && ids.includes(list[i]!.exercise_id);
  const left = list.flatMap((e, i) => {
    if (gone(i)) return [];
    const { superset_next, ...rest } = e;
    return [superset_next && !gone(i + 1) ? e : rest];
  });
  return { ...w, gym_exercises: left, estimated_duration_min: estimateGymMinutes(left, 60) };
}
