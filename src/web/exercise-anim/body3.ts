import { BONES, limb, mix, type Point } from './body';

/** Maniquí en tres dimensiones, para movimientos que de perfil no se entienden.
 *  x = hacia donde mira el cuerpo, y = arriba, z = lado derecho del cuerpo. En cm, piso en y = 0. */
export type Vec = [number, number, number];
export type Limbs = { knee: Vec; ank: Vec; toe: Vec; elb: Vec; hand: Vec };
/** `right` es el lado derecho del cuerpo; `top` la dirección de la cabeza; `toe` la dirección de la punta del pie. */
/** `shoulders`: lado derecho a la altura de los hombros, cuando el torso gira respecto a la cadera. */
export type Pose3 = { pelvis: Vec; chest: Vec; right: Vec; top: Vec; shoulders?: Vec; R: Limbs; L: Limbs };
/** `turn`: 0 = de perfil mirando a la derecha, 90 = de frente. `tilt`: grados de altura de la cámara. */
export type View = { turn: number; tilt: number };
export type Piece = { depth: number; svg: string };

const HIP = 9,
  SHOULDER = 17;
const RAD = Math.PI / 180;
export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: Vec, b: Vec): Vec => add(a, b, -1);
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const size = (a: Vec): number => Math.hypot(...a);
export const unit = (a: Vec): Vec => add([0, 0, 0], a, 1 / (size(a) || 1));
export const mixVec = (a: Vec, b: Vec, s: number): Vec => [mix(a[0], b[0], s), mix(a[1], b[1], s), mix(a[2], b[2], s)];
export const sin = (d: number): number => Math.sin(d * RAD);
export const cos = (d: number): number => Math.cos(d * RAD);

const sideOf = (p: Pose3, side: 'R' | 'L') => (side === 'R' ? 1 : -1);
export const hipOf = (p: Pose3, side: 'R' | 'L'): Vec => add(p.pelvis, p.right, HIP * sideOf(p, side));
export const shoulderOf = (p: Pose3, side: 'R' | 'L'): Vec =>
  add(p.chest, p.shoulders ?? p.right, SHOULDER * sideOf(p, side));
export const upOf = (p: Pose3): Vec => unit(sub(p.chest, p.pelvis));
/** Hacia dónde mira el pecho. */
export const frontOf = (p: Pose3): Vec => unit(cross(upOf(p), p.right));

/** Articulación intermedia entre `a` y `b`, doblada hacia `pole`. */
function bend(a: Vec, b: Vec, l1: number, l2: number, pole: Vec): Vec {
  const axis = unit(sub(b, a));
  const d = Math.min(l1 + l2, Math.max(Math.abs(l1 - l2) + 0.01, size(sub(b, a))));
  const along = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const out = unit(add(pole, axis, -dot(pole, axis)));
  return add(add(a, axis, along), out, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
}
export const armIk = (shoulder: Vec, hand: Vec, pole: Vec) => ({
  elb: bend(shoulder, hand, BONES.upper, BONES.fore, pole),
  hand,
});
export const legIk = (hip: Vec, ank: Vec, pole: Vec, toe: Vec) => ({
  knee: bend(hip, ank, BONES.thigh, BONES.shin, pole),
  ank,
  toe,
});
export const armDir = (shoulder: Vec, upper: Vec, fore: Vec = upper) => {
  const elb = add(shoulder, unit(upper), BONES.upper);
  return { elb, hand: add(elb, unit(fore), BONES.fore) };
};

/** Pasa un punto a la pantalla (x a la derecha, y arriba) y a su cercanía con quien mira. */
export function project(v: Vec, { turn, tilt }: View): { at: Point; depth: number } {
  const near = v[0] * sin(turn) + v[2] * cos(turn);
  return {
    at: [v[0] * cos(turn) - v[2] * sin(turn), v[1] * cos(tilt) - near * sin(tilt)],
    depth: near * cos(tilt) + v[1] * sin(tilt),
  };
}

/* ── Dibujo ── */

type Ball = [Vec, number];
const n = (v: number) => v.toFixed(1);
const tone = (name: string, far = false) => `var(--anim-${name}${far ? '-far' : ''})`;

/** Silueta que envuelve varias esferas: torso, pies y equipo. */
export function hull(balls: Ball[], view: View, fill: string, extra = ''): string {
  const ps: Point[] = [];
  for (const [c, r] of balls) {
    const { at } = project(c, view);
    for (let i = 0; i < 14; i++)
      ps.push([at[0] + r * Math.cos((i * Math.PI) / 7), at[1] + r * Math.sin((i * Math.PI) / 7)]);
  }
  ps.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2]!,
          b = out[out.length - 1]!;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  const edge = [...half(ps), ...half(ps.reverse())];
  return `<path ${extra} fill="${fill}" d="M${edge.map((p) => `${n(p[0])} ${n(-p[1])}`).join('L')}Z"/>`;
}

const tube = (a: Vec, b: Vec, ra: number, rb: number, view: View, fill: string, extra = '') =>
  limb(project(a, view).at, project(b, view).at, ra, rb, fill, extra);
export const depthOf = (vs: Vec[], view: View): number =>
  vs.reduce((t, v) => t + project(v, view).depth, 0) / vs.length;

/** Línea de equipo (liga, cable, barra) que pasa por varios puntos. */
export function cord(points: Vec[], view: View, color: string, width: number, bias = 0): Piece {
  return {
    depth: depthOf(points, view) + bias,
    svg: `<path fill="none" stroke="${tone(color)}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="M${points
      .map((p) => {
        const { at } = project(p, view);
        return `${n(at[0])} ${n(-at[1])}`;
      })
      .join('L')}"/>`,
  };
}
/** Cuerpo sólido de equipo formado por esferas. */
export const solid = (balls: Ball[], view: View, color: string, bias = 0): Piece => ({
  depth:
    depthOf(
      balls.map((b) => b[0]),
      view,
    ) + bias,
  svg: hull(balls, view, tone(color)),
});
/** Disco de pesas: transparente para no tapar el cuerpo. */
export function disc(center: Vec, view: View, r = 22): Piece {
  const rim: Ball[] = Array.from({ length: 24 }, (_, i) => [add(center, [r * cos(i * 15), r * sin(i * 15), 0]), 1]);
  return {
    depth: project(center, view).depth,
    svg: hull(rim, view, tone('steel'), `fill-opacity=".22" stroke="${tone('steel')}" stroke-width="1.8"`),
  };
}
export function dumbbell3(center: Vec, along: Vec, view: View): Piece {
  const u = unit(along);
  const head = (k: number) =>
    hull(
      [
        [add(center, u, 8 * k), 5.6],
        [add(center, u, 13 * k), 5.6],
      ],
      view,
      tone('steel'),
    );
  return {
    depth: project(center, view).depth + 6,
    svg: tube(add(center, u, -9), add(center, u, 9), 1.9, 1.9, view, tone('steel')) + head(-1) + head(1),
  };
}
export function kettlebell3(hand: Vec, out: Vec, view: View): Piece {
  const ball = add(hand, out);
  return {
    depth: project(ball, view).depth,
    svg: tube(hand, ball, 2.2, 3, view, tone('steel')) + hull([[ball, 9]], view, tone('steel')),
  };
}
/** Sombra en el piso, que da la referencia de altura. */
export function shadow(x: number, z: number, rx: number, rz: number, view: View): string {
  const rim: Ball[] = Array.from({ length: 24 }, (_, i) => [[x + rx * cos(i * 15), 0, z + rz * sin(i * 15)], 0.8]);
  return hull(rim, view, tone('floor'), 'opacity=".6"');
}

/** Recorrido de un punto, en línea de puntos y por encima de todo. */
export const trail3 = (points: Vec[], view: View): Piece => {
  const c = cord(points, view, 'muscle', 1.5);
  return { depth: 999, svg: c.svg.replace('<path ', '<path stroke-dasharray="1 4" ') };
};

/** Un brazo pegado al cuerpo va delante del torso si está del lado de quien mira. */
function armDepth(p: Pose3, side: 'R' | 'L', view: View): { depth: number; far: boolean } {
  const sh = shoulderOf(p, side);
  const own = depthOf([sh, p[side].elb], view);
  const far = project(sh, view).depth - project(p.chest, view).depth < -9;
  return { far, depth: far ? own : Math.max(own, depthOf([p.pelvis, p.chest], view)) + 2.5 };
}

type Zone =
  | 'hombro'
  | 'gluteo'
  | 'flanco'
  | 'triceps'
  | 'femoral'
  | 'cuadriceps'
  | 'aductor'
  | 'pantorrilla'
  | 'antebrazo'
  | 'biceps';
/** Zonas de los dos lados, o de uno solo con `-der` o `-izq`. */
export type Muscle3 =
  | 'hombros'
  | 'pecho'
  | 'espalda'
  | 'abdomen'
  | 'costado'
  | 'piernas'
  | 'pantorrillas'
  | 'gluteos'
  | 'antebrazos'
  | 'cuello'
  | `${Zone}-der`
  | `${Zone}-izq`;

/** Parte de atrás de la pierna: lo contrario de hacia donde apunta el pie, perpendicular al muslo. */
function legBack(hip: Vec, l: Limbs): Vec {
  const thigh = unit(sub(l.knee, hip)),
    shin = unit(sub(l.ank, l.knee));
  const bendTo = sub(shin, thigh);
  const v = size(bendTo) > 0.25 ? bendTo : unit(add([0, 0, 0], l.toe, -1));
  return unit(add(v, thigh, -dot(v, thigh)));
}

function muscles(p: Pose3, names: Muscle3[], power: number, view: View): Piece[] {
  const up = upOf(p),
    front = frontOf(p);
  const extra = `opacity="${n(0.3 + 0.65 * power)}"`;
  const facing = project(front, view).depth - project([0, 0, 0], view).depth;
  const out: Piece[] = [];
  const spot = (a: Vec, b: Vec, r: number, bias: number, host: Vec[]) =>
    out.push({ depth: depthOf(host, view) + bias, svg: tube(a, b, r, r * 0.85, view, tone('muscle'), extra) });
  for (const name of names) {
    for (const side of ['R', 'L'] as const) {
      if ((name.endsWith('-der') && side === 'L') || (name.endsWith('-izq') && side === 'R')) continue;
      const l = p[side],
        k = side === 'R' ? 1 : -1;
      const sh = shoulderOf(p, side),
        hip = hipOf(p, side);
      const toElbow = unit(sub(l.elb, sh));
      if (name.startsWith('hombro'))
        out.push({
          depth: armDepth(p, side, view).depth + 0.5,
          svg: tube(add(sh, toElbow, -1), add(sh, toElbow, 9), 4.8, 4.1, view, tone('muscle'), extra),
        });
      else if (name.startsWith('gluteo'))
        spot(add(add(hip, p.right, 6.5 * k), front, -4), add(add(add(hip, up, 7), p.right, 5 * k), front, -3), 4.8, 3, [
          hip,
          l.knee,
        ]);
      else if (name.startsWith('triceps'))
        spot(add(mixVec(sh, l.elb, 0.35), front, -1.5), add(mixVec(sh, l.elb, 0.85), front, -1.5), 3, 6, [sh, l.elb]);
      else if (name.startsWith('biceps'))
        spot(add(mixVec(sh, l.elb, 0.35), front, 1.5), add(mixVec(sh, l.elb, 0.85), front, 1.5), 3, 6, [sh, l.elb]);
      else if (name.startsWith('antebrazo'))
        spot(mixVec(l.elb, l.hand, 0.12), mixVec(l.elb, l.hand, 0.6), 2.9, 4, [l.elb, l.hand]);
      else if (name.startsWith('flanco'))
        spot(add(add(p.pelvis, p.right, 9 * k), up, 12), add(add(p.pelvis, p.right, 11.5 * k), up, 34), 4.2, 2, [
          p.pelvis,
          p.chest,
        ]);
      else if (name.startsWith('femoral'))
        spot(
          add(mixVec(hip, l.knee, 0.3), legBack(hip, l), 3.4),
          add(mixVec(hip, l.knee, 0.8), legBack(hip, l), 3),
          3.8,
          3,
          [hip, l.knee],
        );
      else if (name.startsWith('cuadriceps'))
        spot(
          add(mixVec(hip, l.knee, 0.3), legBack(hip, l), -3.4),
          add(mixVec(hip, l.knee, 0.8), legBack(hip, l), -3),
          3.8,
          3,
          [hip, l.knee],
        );
      else if (name.startsWith('aductor'))
        spot(add(mixVec(hip, l.knee, 0.18), p.right, -4 * k), add(mixVec(hip, l.knee, 0.66), p.right, -3 * k), 3.8, 3, [
          hip,
          l.knee,
        ]);
      else if (name === 'pantorrilla-der' || name === 'pantorrilla-izq')
        spot(
          add(mixVec(l.knee, l.ank, 0.14), legBack(hip, l), 2),
          add(mixVec(l.knee, l.ank, 0.5), legBack(hip, l), 2),
          3.6,
          2,
          [l.knee, l.ank],
        );
      else if (name === 'piernas') spot(mixVec(hip, l.knee, 0.3), mixVec(hip, l.knee, 0.8), 4.4, 2.6, [hip, l.knee]);
      else if (name === 'pantorrillas')
        spot(add(mixVec(l.knee, l.ank, 0.14), front, -2), add(mixVec(l.knee, l.ank, 0.5), front, -2), 3.6, 2, [
          l.knee,
          l.ank,
        ]);
      else if (name === 'pecho' && facing > 0.1) {
        const c = add(add(p.pelvis, up, 38), front, 6);
        spot(add(c, p.right, 3 * k), add(add(c, p.right, 11 * k), up, 3), 4.6, 1.5, [p.pelvis, p.chest]);
      } else if (name === 'espalda' && facing < -0.1) {
        const c = add(add(p.pelvis, up, 41), front, -7);
        spot(add(c, p.right, 3.5 * k), add(add(c, p.right, 12 * k), up, 4), 4.4, 1.5, [p.pelvis, p.chest]);
      } else if (name === 'abdomen' && facing > 0.1) {
        const c = add(add(p.pelvis, front, 6), p.right, 3.6 * k);
        spot(add(c, up, 10), add(c, up, 27), 3.4, 1.5, [p.pelvis, p.chest]);
      }
    }
    if (name === 'cuello') {
      const n0 = add(p.chest, up, 3),
        side3 = p.shoulders ?? p.right;
      spot(add(n0, side3, -5), add(add(p.chest, up, 9), side3, -4), 3, 30, [p.pelvis, p.chest]);
    }
    if (name === 'costado') {
      // En plancha lateral trabaja el lado de abajo.
      const c = add(p.pelvis, p.right, -9);
      spot(add(c, up, 8), add(c, up, 28), 4, 1.5, [p.pelvis, p.chest]);
    }
  }
  return out;
}

function head(p: Pose3, view: View): Piece {
  const up = upOf(p),
    top = unit(p.top);
  const right = p.shoulders ?? p.right;
  const face = unit(cross(top, right));
  const neck = add(p.chest, up, 9);
  const c = add(neck, top, 10);
  const seen = project(face, view).depth - project([0, 0, 0], view).depth;
  const oval = (o: Vec, r: number, fill: string) =>
    hull(
      [
        [add(o, top, 1.8), r],
        [add(o, top, -1.8), r * 0.94],
      ],
      view,
      fill,
    );
  const skin = oval(add(c, face, 1.2), 8.8, tone('skin'));
  const hair = oval(add(add(c, face, -1.6), top, 2.4), 9.2, tone('hair'));
  let svg =
    tube(add(p.chest, up, -2), neck, 5, 4.6, view, tone('skin', true)) + (seen >= -0.2 ? hair + skin : skin + hair);
  if (seen > -0.2) {
    const nose = project(add(c, face, 9.6), view).at;
    svg += `<circle cx="${n(nose[0])}" cy="${n(-nose[1])}" r="1.9" fill="${tone(seen > 0.5 ? 'skin-far' : 'skin')}"/>`;
    for (const k of [1, -1]) {
      const eye = add(add(add(c, face, 7.6), right, 3.4 * k), top, 1.8);
      const q = project(eye, view);
      if (q.depth > project(c, view).depth + 0.5)
        svg += `<circle cx="${n(q.at[0])}" cy="${n(-q.at[1])}" r="1.1" fill="#2d2a26"/>`;
    }
  }
  return { depth: project(c, view).depth, svg };
}

function trunk(p: Pose3, view: View): Piece {
  const up = upOf(p);
  const pair = (h: number, w: number, r: number): Ball[] => {
    const right = h > 30 ? (p.shoulders ?? p.right) : p.right;
    return [1, -1].map((k): Ball => [add(add(p.pelvis, up, h), right, w * k), r]);
  };
  return {
    depth: depthOf([p.pelvis, p.chest], view),
    svg:
      hull([...pair(48, 14, 6.4), ...pair(38, 8, 9.6), ...pair(20, 5.5, 8.6)], view, tone('shirt')) +
      hull([...pair(24, 5.5, 8.6), ...pair(5, 6.5, 9)], view, tone('shirt')) +
      hull([...pair(6, 6.6, 9.2), ...pair(-1, 7, 9.2)], view, tone('short')),
  };
}

function limbs(p: Pose3, side: 'R' | 'L', view: View): Piece[] {
  const l = p[side],
    hip = hipOf(p, side),
    sh = shoulderOf(p, side);
  const farLeg = project(hip, view).depth - project(p.pelvis, view).depth < -5;
  const { far: farArm, depth: upperDepth } = armDepth(p, side, view);
  // La planta queda perpendicular a la espinilla, hacia donde apunta el pie.
  const toe = unit(l.toe);
  const shin = unit(sub(l.ank, l.knee));
  const down = unit(add(shin, toe, -dot(shin, toe)));
  const thigh = sub(l.knee, hip),
    arm = sub(l.elb, sh);
  return [
    { depth: depthOf([l.knee, l.ank], view) - 1, svg: tube(l.knee, l.ank, 6.2, 4, view, tone('skin', farLeg)) },
    {
      depth: project(add(l.ank, toe, 5), view).depth,
      svg: hull(
        [
          [l.ank, 3.6],
          [add(add(l.ank, down, 3.8), toe, -4), 3.2],
          [add(add(l.ank, down, 4.4), toe, 13), 2.6],
        ],
        view,
        tone('shoe', farLeg),
      ),
    },
    {
      depth: depthOf([hip, l.knee], view),
      svg:
        tube(add(hip, thigh, 0.45), l.knee, 8.2, 6.4, view, tone('skin', farLeg)) +
        tube(hip, add(hip, thigh, 0.62), 9.4, 8.4, view, tone('short', farLeg)),
    },
    {
      depth: upperDepth,
      svg:
        tube(sh, l.elb, 5.4, 4.2, view, tone('skin', farArm)) +
        tube(sh, add(sh, arm, 0.45), 6.4, 5.8, view, tone('shirt', farArm)),
    },
    {
      depth: depthOf([l.elb, l.hand], view) + 3,
      svg: tube(l.elb, l.hand, 4, 2.9, view, tone('skin', farArm)) + hull([[l.hand, 3.9]], view, tone('skin', farArm)),
    },
  ];
}

/** Dibuja el cuerpo y el equipo de atrás hacia delante. */
export function drawScene(
  p: Pose3,
  names: Muscle3[],
  power: number,
  view: View,
  props: Piece[] = [],
  ground = '',
): string {
  const pieces = [
    trunk(p, view),
    head(p, view),
    ...limbs(p, 'R', view),
    ...limbs(p, 'L', view),
    ...muscles(p, names, power, view),
    ...props,
  ];
  return (
    ground +
    pieces
      .sort((a, b) => a.depth - b.depth)
      .map((x) => x.svg)
      .join('')
  );
}
