import { foldMuscle } from '../shared/progression';
import { LOAD } from '../shared/starting-weight';
import type { SuggestedGymExercise, SuggestedWorkout } from '../shared/workout-templates';
import type { PlayerStep } from './rutina-player';

/** Superserie: dos ejercicios seguidos que se alternan, con un solo descanso por vuelta. */
export type Pos = { exIdx: number; setIdx: number };

/** Segundos para pasar de un ejercicio al otro. */
const CHANGE_S = 15;
const PLAIN_REST_S = 60;

/** Índice del primero de la pareja a la que pertenece `i`, o null si va solo. */
export function pairAt(steps: PlayerStep[], i: number): number | null {
  const starts = (k: number) =>
    Boolean(steps[k]?.superset_next && steps[k + 1] && !steps[k]!.block && !steps[k + 1]!.block);
  // De izquierda a derecha: el segundo de una pareja no puede abrir otra.
  let k = 0;
  while (k <= i) {
    if (!starts(k)) {
      k++;
      continue;
    }
    if (i <= k + 1) return k;
    k += 2;
  }
  return null;
}

export function nextPos(steps: PlayerStep[], { exIdx, setIdx }: Pos): Pos | null {
  const cur = steps[exIdx];
  if (!cur) return null;
  const a = pairAt(steps, exIdx);
  const after = (i: number): Pos | null => (i < steps.length ? { exIdx: i, setIdx: 0 } : null);
  if (a == null) return setIdx + 1 < cur.sets ? { exIdx, setIdx: setIdx + 1 } : after(exIdx + 1);
  if (exIdx === a && setIdx < steps[a + 1]!.sets) return { exIdx: a + 1, setIdx };
  if (setIdx + 1 < steps[a]!.sets) return { exIdx: a, setIdx: setIdx + 1 };
  if (setIdx + 1 < steps[a + 1]!.sets) return { exIdx: a + 1, setIdx: setIdx + 1 };
  return after(a + 2);
}

/** Series anteriores a `at`, en el orden en que se hacen. */
export function doneBefore(steps: PlayerStep[], at: Pos): number {
  let n = 0;
  for (
    let p: Pos | null = { exIdx: 0, setIdx: 0 };
    p && (p.exIdx !== at.exIdx || p.setIdx !== at.setIdx);
    p = nextPos(steps, p)
  )
    n++;
  return n;
}

/** ¿Lo que sigue es el otro ejercicio de la misma vuelta? */
export function isChange(steps: PlayerStep[], at: Pos): boolean {
  const next = nextPos(steps, at);
  return pairAt(steps, at.exIdx) === at.exIdx && next?.exIdx === at.exIdx + 1 && next.setIdx === at.setIdx;
}

export function restAfter(steps: PlayerStep[], at: Pos): number {
  if (isChange(steps, at)) return CHANGE_S;
  const own = (s?: PlayerStep) => (s && s.rest_s > 0 ? s.rest_s : PLAIN_REST_S);
  const a = pairAt(steps, at.exIdx);
  return a == null ? own(steps[at.exIdx]) : Math.max(own(steps[a]), own(steps[a + 1]));
}

const HEAVY_LEGS = new Set(['rodilla', 'cadera']);
const heavyLegs = (s: PlayerStep) => HEAVY_LEGS.has(LOAD[s.exercise_id]?.family ?? '');

/**
 * ¿Conviene alternar `i` con el siguiente? Solo si uno descansa mientras trabaja el otro: el músculo principal
 * de cada uno no aparece en el otro, y no son dos compuestos de pierna. Sin saber los músculos, no.
 */
export function canPair(steps: PlayerStep[], i: number, muscles: Map<string, string[]>): boolean {
  const [a, b] = [steps[i], steps[i + 1]];
  if (!a || !b || a.block || b.block || pairAt(steps, i) != null || pairAt(steps, i + 1) != null) return false;
  const of = (s: PlayerStep) => (muscles.get(s.exercise_id) ?? []).map(foldMuscle);
  const [ma, mb] = [of(a), of(b)];
  if (!ma[0] || !mb[0]) return false;
  return !mb.includes(ma[0]) && !ma.includes(mb[0]) && !(heavyLegs(a) && heavyLegs(b));
}

/** `idx` es la posición dentro de las pesas, sin contar el calentamiento. */
export function linkPair(w: SuggestedWorkout, idx: number, on: boolean): SuggestedWorkout {
  return {
    ...w,
    gym_exercises: (w.gym_exercises ?? []).map((e, i) => {
      if (i !== idx) return e;
      const { superset_next: _, ...rest } = e;
      return on ? { ...rest, superset_next: true } : rest;
    }),
  };
}

/**
 * Salta uno de la pareja: se queda con las series hechas (o sale de la rutina si no hizo ninguna) y el otro sigue.
 * `exIdx` y `to` cuentan todos los pasos; `warmups` son los que van antes de las pesas.
 */
export function skipInPair(
  w: SuggestedWorkout,
  exIdx: number,
  warmups: number,
  done: number,
): { workout: SuggestedWorkout; to: Pos | null } {
  const list = w.gym_exercises ?? [];
  const idx = exIdx - warmups;
  const a = pairAt(list, idx);
  if (a == null) return { workout: w, to: null };
  const first = idx === a;
  const other = first ? a + 1 : a;
  const setIdx = first ? done : done + 1;
  const total = list.length + (w.cardio_block ? 1 : 0);
  let to = setIdx < list[other]!.sets ? { exIdx: other, setIdx } : a + 2 < total ? { exIdx: a + 2, setIdx: 0 } : null;
  let next = list.map((e, i) => (i === idx ? { ...e, sets: done } : e));
  if (done === 0) {
    next = (linkPair({ ...w, gym_exercises: next }, a, false).gym_exercises ?? []).filter((_, i) => i !== idx);
    if (to && to.exIdx > idx) to = { ...to, exIdx: to.exIdx - 1 };
  }
  return { workout: { ...w, gym_exercises: next }, to: to && { ...to, exIdx: to.exIdx + warmups } };
}

/**
 * Una serie más de `idx` (posición dentro de las pesas). En pareja es una vuelta: suma a los dos;
 * si uno se cortó antes, solo al otro, para no revivir el que se saltó. `added` = a cuáles.
 */
export function addSet(
  w: SuggestedWorkout,
  idx: number,
): { workout: SuggestedWorkout; added: { exercise_id: string; name: string }[] } {
  const list = w.gym_exercises ?? [];
  const a = pairAt(list, idx);
  const both =
    a == null
      ? [idx]
      : list[a]!.sets === list[a + 1]!.sets
        ? [a, a + 1]
        : [list[a]!.sets > list[a + 1]!.sets ? a : a + 1];
  return {
    workout: { ...w, gym_exercises: list.map((e, i) => (both.includes(i) ? { ...e, sets: e.sets + 1 } : e)) },
    added: both.flatMap((i) => (list[i] ? [{ exercise_id: list[i]!.exercise_id, name: list[i]!.name }] : [])),
  };
}

/** Un ejercicio más al final de las pesas, antes del cardio. */
export function appendExercise(w: SuggestedWorkout, ex: SuggestedGymExercise): SuggestedWorkout {
  const list = w.gym_exercises ?? [];
  return { ...w, gym_exercises: [...(linkPair(w, list.length - 1, false).gym_exercises ?? []), ex] };
}
