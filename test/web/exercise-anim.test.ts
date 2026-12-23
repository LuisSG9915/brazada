import { describe, expect, it } from 'vitest';
import { howTo } from '../../src/shared/exercise-howto';
import { BONES, angle, type Point, type Pose } from '../../src/web/exercise-anim/body';
import { MOVES, animationOf, frame, sample, totalSeconds } from '../../src/web/exercise-anim';

const FIRST_BATCH = [
  'fx_Bodyweight_Squat', 'ex_sentadilla', 'ex_sentadilla_goblet', 'fx_Dumbbell_Squat', 'ex_zancadas', 'ex_peso_muerto_rumano',
  'fx_Stiff-Legged_Dumbbell_Deadlift', 'ex_hip_thrust', 'fx_Butt_Lift_Bridge', 'fx_Single_Leg_Glute_Bridge', 'fx_Hip_Lift_with_Band',
  'fx_Glute_Kickback', 'ex_pantorrilla', 'ex_lagartijas', 'ex_press_banca', 'ex_ext_triceps', 'ex_remo_barra', 'ex_remo_mancuerna',
  'ex_jalon_pecho', 'ex_dominadas', 'ex_plancha', 'ex_bird_dog', 'fx_Dead_Bug', 'ex_superman',
];
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const turn = (d: number) => ((d + 540) % 360) - 180;
/** Cuadros de todo el bucle, cada 50 ms. */
const poses = (id: string): Pose[] => {
  const m = MOVES[id]!;
  return Array.from({ length: Math.ceil(totalSeconds(m) / 0.05) }, (_, i) => m.pose(sample(m, i * 0.05).s));
};

it('la primera tanda tiene 24 animaciones de ejercicios del catálogo', () => {
  expect(Object.keys(MOVES).sort()).toEqual([...FIRST_BATCH].sort());
  for (const id of FIRST_BATCH) expect(howTo(id), id).toBeDefined();
  expect(animationOf('ex_desconocido')).toBeUndefined();
  expect(animationOf('constructor')).toBeUndefined();
});

describe.each(FIRST_BATCH)('%s', (id) => {
  it('los huesos no cambian de largo', () => {
    for (const p of poses(id)) {
      expect(dist(p.hip, p.sh)).toBeCloseTo(BONES.torso, 1);
      for (const l of [p.near, p.far]) {
        expect(dist(p.hip, l.knee)).toBeCloseTo(BONES.thigh, 1);
        expect(dist(l.knee, l.ank)).toBeCloseTo(BONES.shin, 1);
        expect(dist(p.sh, l.elb)).toBeCloseTo(BONES.upper, 1);
        expect(dist(l.elb, l.hand)).toBeCloseTo(BONES.fore, 1);
      }
    }
  });

  it('rodillas y codos no se doblan al revés', () => {
    for (const p of poses(id)) {
      for (const l of [p.near, p.far]) {
        expect(turn(angle(p.hip, l.knee) - angle(l.knee, l.ank))).toBeGreaterThan(-2);
        // Con la barra en la espalda el codo baja por fuera del plano dibujado.
        if (id !== 'ex_sentadilla') expect(turn(angle(l.elb, l.hand) - angle(p.sh, l.elb))).toBeGreaterThan(-2);
      }
    }
  });

  it('nada atraviesa el piso y los apoyos no se mueven', () => {
    const m = MOVES[id]!;
    const first = m.anchors(m.pose(sample(m, 0).s));
    expect(first.length).toBeGreaterThan(0);
    for (const p of poses(id)) {
      for (const l of [p.near, p.far]) for (const q of [l.knee, l.ank, l.elb, l.hand]) expect(q[1]).toBeGreaterThan(1.5);
      m.anchors(p).forEach((q, i) => expect(dist(q, first[i]!), `apoyo ${i}`).toBeLessThan(0.3));
    }
  });

  it('el movimiento es continuo y el bucle cierra', () => {
    const all = poses(id);
    all.forEach((p, i) => {
      const next = all[(i + 1) % all.length]!;
      for (const [a, b] of [[p.hip, next.hip], [p.near.hand, next.near.hand], [p.near.knee, next.near.knee], [p.far.ank, next.far.ank]] as const) {
        expect(dist(a, b)).toBeLessThan(9);
      }
    });
  });

  it('dibuja números válidos dentro del cuadro y un texto por fase', () => {
    const m = MOVES[id]!;
    const [x, y, w, h] = m.box;
    for (const t of [0, 0.25, 0.5, 0.75]) expect(frame(m, t * totalSeconds(m)).svg).not.toMatch(/NaN|undefined|Infinity/);
    for (const p of poses(id)) {
      for (const l of [p.near, p.far]) for (const q of [l.ank, l.hand, l.knee, p.sh]) {
        expect(q[0]).toBeGreaterThan(x + 4); expect(q[0]).toBeLessThan(x + w - 4);
        expect(-q[1]).toBeGreaterThan(y + 4); expect(-q[1]).toBeLessThan(y + h);
      }
    }
    for (const k of m.timeline) expect(k[3]).toMatch(/^\p{Lu}.{8,70}\.$/u);
  });
});

it('el músculo resaltado no queda tapado por el brazo', () => {
  const m = MOVES.ex_ext_triceps!;
  const svg = frame(m, 2).svg;
  expect(svg.lastIndexOf('--anim-muscle')).toBeGreaterThan(svg.lastIndexOf('--anim-shirt)'));
});

it('las zancadas alternan la pierna de adelante', () => {
  const m = MOVES.ex_zancadas!;
  const right = m.pose(1), left = m.pose(-1);
  expect(right.near.ank[0]).toBeGreaterThan(right.far.ank[0]);
  expect(left.far.ank[0]).toBeGreaterThan(left.near.ank[0]);
  expect(m.timeline.some((k) => k[2] === -1)).toBe(true);
});
