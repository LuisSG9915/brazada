import { animationOf, totalSeconds, type Move } from './index';

/**
 * Fases donde termina cada repetición, cuando un ciclo de la animación trae más de una (alternos, saltos seguidos).
 * No se puede deducir del avance: el thruster pasa por -1 y es una sola repetición; el swing no, y son dos.
 */
const REP_ENDS: Record<string, number[]> = {};
const each = (ends: number[], ...ids: string[]) => {
  for (const id of ids) REP_ENDS[id] = ends;
};
each(
  [3, 6],
  'fx_Alternating_Renegade_Row',
  'fx_Alternate_Hammer_Curl',
  'fx_Dumbbell_Alternate_Bicep_Curl',
  'fx_Alternate_Incline_Dumbbell_Curl',
  'fx_Cross_Body_Hammer_Curl',
  'fx_Alternating_Deltoid_Raise',
  'ex_kettlebell_swing',
  'fx_Spider_Crawl',
  'fx_Cross-Body_Crunch',
);
each([4, 9], 'ex_zancadas', 'fx_Dumbbell_Lunges', 'fx_Dumbbell_Rear_Lunge', 'fx_Barbell_Lunge');
each([3, 7], 'ex_bird_dog', 'fx_Dead_Bug');
each([2, 5], 'fx_Russian_Twist', 'fx_Alternate_Heel_Touchers', 'fx_Isometric_Wipers', 'fx_Medicine_Ball_Full_Twist');
each([2, 6], 'fx_Pushups_Close_and_Wide_Hand_Positions');
each([5, 10], 'fx_Push_Up_to_Side_Plank');
each([1, 2, 3, 5], 'fx_Wind_Sprints');
each([1, 3], 'fx_Lateral_Bound', 'fx_Kettlebell_Figure_8');
each([2, 4, 7], 'fx_Air_Bike');
each([2, 4, 7, 9], 'fx_Monster_Walk');
each([0, 1, 2, 3], 'fx_Scissor_Kick', 'fx_Fast_Skipping');
each([0, 1, 2, 3, 4, 5], 'fx_Flutter_Kicks', 'fx_Mountain_Climbers', 'fx_Rope_Jumping');
export const MULTI_REP_IDS = Object.keys(REP_ENDS);

/** De un solo lado aunque su animación no diga cuándo cambiar. */
const ONE_SIDED = new Set(['ex_sentadilla_bulgara', 'ex_remo_mancuerna', 'fx_Kettlebell_One-Legged_Deadlift']);
/** El swing alterna la mano entre series, no dentro de la serie. */
const SAME_SET = new Set(['ex_kettlebell_swing']);

/** `after`: se hacen todas de un lado y luego del otro. `half`: se cambia a la mitad de la cuenta. */
export type Sides = 'after' | 'half' | null;

export type Rhythm = {
  move: Move | null;
  /** Segundos de un ciclo de la animación. */
  cycle: number;
  /** Segundo del ciclo en que termina cada repetición. */
  ends: number[];
  sides: Sides;
};

/** Ritmo de los ejercicios que solo tienen fotos. */
const PLAIN_CYCLE = 4;

export function rhythmOf(id: string): Rhythm {
  const move = animationOf(id) ?? null;
  if (!move) return { move, cycle: PLAIN_CYCLE, ends: [PLAIN_CYCLE], sides: ONE_SIDED.has(id) ? 'after' : null };
  const cycle = totalSeconds(move);
  let at = 0;
  const until = move.timeline.map((p) => (at += p[0]));
  const ends = (REP_ENDS[id] ?? [move.timeline.length - 1]).map((i) => until[i]!);
  const text = move.timeline.map((p) => p[3]).join(' ');
  const change = 'cambia de (pierna|brazo|lado|mano|pie\\b)';
  const sides: Sides = SAME_SET.has(id)
    ? null
    : ONE_SIDED.has(id) || new RegExp(`(Al terminar|Luego),? ${change}`).test(text)
      ? 'after'
      : new RegExp(`A la mitad, ${change}`).test(text)
        ? 'half'
        : null;
  return { move, cycle, ends, sides };
}

/** En el segundo `t`: repeticiones completas y avance (0–1) de la que va en curso. */
export function repAt(r: Rhythm, t: number): { done: number; part: number } {
  const loops = Math.floor(t / r.cycle + 1e-9);
  const within = Math.max(0, t - loops * r.cycle);
  const passed = r.ends.filter((e) => within >= e - 1e-6).length;
  // Tras la última marca del ciclo no queda nada: la siguiente empieza al dar la vuelta.
  const from = passed ? r.ends[passed - 1]! : 0;
  const to = r.ends[passed] ?? r.cycle;
  return {
    done: loops * r.ends.length + passed,
    part: to > from ? Math.min(1, Math.max(0, within - from) / (to - from)) : 0,
  };
}

/** Segundos que dura, en promedio, una repetición. */
export const secondsPerRep = (r: Rhythm): number => r.cycle / r.ends.length;
