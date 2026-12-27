import { drawArm, drawLeg, drawMuscle, drawTrunk, type Muscle } from './body';
import { drawScene } from './body3';
import { FIRST_MOVES, type Move as SideMove } from './moves';
import { CABLE_SIDE, CABLE_TURN } from './cables';
import { DUMBBELL_SIDE, DUMBBELL_TURN } from './dumbbells';
import { GYM_SIDE, GYM_TURN } from './gym';
import { HOME_SIDE, HOME_TURN } from './home';
import { MORE_MOVES } from './moves-more';
import { FIRST_TURNS, type TurnMove } from './moves3';
import { SIDE_STRETCHES, TURN_STRETCHES } from './stretches';

export type Move = SideMove | TurnMove;
export const SIDE_MOVES: Record<string, SideMove> = {
  ...FIRST_MOVES,
  ...MORE_MOVES,
  ...SIDE_STRETCHES,
  ...DUMBBELL_SIDE,
  ...HOME_SIDE,
  ...GYM_SIDE,
  ...CABLE_SIDE,
};
export const TURN_MOVES: Record<string, TurnMove> = {
  ...FIRST_TURNS,
  ...TURN_STRETCHES,
  ...DUMBBELL_TURN,
  ...HOME_TURN,
  ...GYM_TURN,
  ...CABLE_TURN,
};
export const MOVES: Record<string, Move> = { ...SIDE_MOVES, ...TURN_MOVES };

/** Animación del ejercicio, o undefined si solo tiene fotos. */
export const animationOf = (id: string): Move | undefined => (Object.hasOwn(MOVES, id) ? MOVES[id] : undefined);

export const totalSeconds = (m: Move): number => m.timeline.reduce((t, k) => t + k[0], 0);

const ease = (x: number) => x * x * (3 - 2 * x);

/** Avance del movimiento y texto de la fase en el segundo `t`; el tiempo da la vuelta al terminar. */
export function sample(m: Move, t: number): { s: number; text: string } {
  const total = totalSeconds(m);
  let left = ((t % total) + total) % total;
  for (const [seconds, from, to, text] of m.timeline) {
    if (left < seconds) return { s: from + (to - from) * (m.steady ? left / seconds : ease(left / seconds)), text };
    left -= seconds;
  }
  const first = m.timeline[0]!;
  return { s: first[1], text: first[3] };
}

function drawSide(m: SideMove, s: number, power: number): string {
  const p = m.pose(s);
  const side = m.working?.(s) ?? 'near';
  // Cada músculo va justo encima de la parte que lo lleva, para que nada lo tape.
  const muscles = (wanted: (k: Muscle) => boolean) =>
    m.muscles
      .filter(wanted)
      .map((k) => drawMuscle(p, k, power, side))
      .join('');
  const ofFarLeg = (k: Muscle) => side === 'far' && (k === 'cuadriceps' || k === 'femoral');
  const ofArm = (k: Muscle) => k === 'triceps' || k === 'biceps' || k === 'hombro' || k === 'antebrazo';
  return (
    (m.behind?.(p, s) ?? '') +
    drawArm(p, true) +
    drawLeg(p, true) +
    muscles(ofFarLeg) +
    drawTrunk(p) +
    drawLeg(p, false) +
    muscles((k) => !ofFarLeg(k) && !ofArm(k)) +
    (m.front?.(p, s) ?? '') +
    drawArm(p, false) +
    muscles(ofArm) +
    (m.top?.(p, s) ?? '')
  );
}

/** Contenido del SVG en el segundo `t`. */
export function frame(m: Move, t: number): { svg: string; text: string } {
  const { s, text } = sample(m, t);
  const power = m.hold ? 1 : Math.min(1, Math.abs(s));
  if (!('view' in m)) return { svg: drawSide(m, s, power), text };
  const p = m.pose(s);
  return { svg: drawScene(p, m.active?.(s) ?? m.muscles, power, m.view, m.props?.(p, s), m.ground), text };
}
