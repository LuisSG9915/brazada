import { drawArm, drawLeg, drawMuscle, drawTrunk, type Muscle } from './body';
import { MOVES, type Move } from './moves';

export { MOVES, type Move };

/** Animación del ejercicio, o undefined si solo tiene fotos. */
export const animationOf = (id: string): Move | undefined => (Object.hasOwn(MOVES, id) ? MOVES[id] : undefined);

export const totalSeconds = (m: Move): number => m.timeline.reduce((t, k) => t + k[0], 0);

const ease = (x: number) => x * x * (3 - 2 * x);

/** Avance del movimiento y texto de la fase en el segundo `t`; el tiempo da la vuelta al terminar. */
export function sample(m: Move, t: number): { s: number; text: string } {
  const total = totalSeconds(m);
  let left = ((t % total) + total) % total;
  for (const [seconds, from, to, text] of m.timeline) {
    if (left < seconds) return { s: from + (to - from) * ease(left / seconds), text };
    left -= seconds;
  }
  const first = m.timeline[0]!;
  return { s: first[1], text: first[3] };
}

/** Contenido del SVG en el segundo `t`. */
export function frame(m: Move, t: number): { svg: string; text: string } {
  const { s, text } = sample(m, t);
  const p = m.pose(s);
  const power = Math.abs(s);
  const side = m.working?.(s) ?? 'near';
  // Cada músculo va justo encima de la parte que lo lleva, para que nada lo tape.
  const muscles = (wanted: (k: Muscle) => boolean) => m.muscles.filter(wanted).map((k) => drawMuscle(p, k, m.hold ? 1 : power, side)).join('');
  const ofFarLeg = (k: Muscle) => side === 'far' && (k === 'cuadriceps' || k === 'femoral');
  const ofArm = (k: Muscle) => k === 'triceps';
  const svg = (m.behind?.(p, s) ?? '') + drawArm(p, true) + drawLeg(p, true) + muscles(ofFarLeg) + drawTrunk(p) + drawLeg(p, false)
    + muscles((k) => !ofFarLeg(k) && !ofArm(k)) + (m.front?.(p, s) ?? '') + drawArm(p, false) + muscles(ofArm) + (m.top?.(p, s) ?? '');
  return { svg, text };
}
