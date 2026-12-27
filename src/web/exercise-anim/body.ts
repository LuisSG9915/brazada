/** Maniquí de perfil para las animaciones de ejercicios. Medidas en cm; x hacia la derecha, y hacia arriba, piso en y = 0.
 *  Los ángulos van en grados: 0 = derecha, 90 = arriba. De pie, el cuerpo mira a la derecha. */
export type Point = [number, number];
/** `foot` es la dirección de la planta: -90 = apoyada en el piso. */
export type Side = { knee: Point; ank: Point; foot: number; elb: Point; hand: Point };
/** `arch`: cuánto se redondea la espalda, en cm.
 *  `armRoot`: de dónde salen los brazos cuando los hombros suben o bajan respecto al torso. */
export type Pose = { hip: Point; sh: Point; head: number; near: Side; far: Side; armRoot?: Point; arch?: number };

export const BONES = { shin: 42, thigh: 43, torso: 50, upper: 29, fore: 27 } as const;
export const ARM = BONES.upper + BONES.fore;

const RAD = Math.PI / 180;
export const mix = (a: number, b: number, s: number): number => a + (b - a) * s;
export const mixPoint = (a: Point, b: Point, s: number): Point => [mix(a[0], b[0], s), mix(a[1], b[1], s)];
export const move = (p: Point, deg: number, len: number): Point => [
  p[0] + len * Math.cos(deg * RAD),
  p[1] + len * Math.sin(deg * RAD),
];
export const angle = (a: Point, b: Point): number => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;
export const distance = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Articulación intermedia para que dos huesos lleguen de `a` a `b`; `side` dice hacia qué lado se dobla. */
export function joint(a: Point, b: Point, l1: number, l2: number, side: 1 | -1): Point {
  const d = Math.min(l1 + l2, Math.max(Math.abs(l1 - l2), distance(a, b)));
  const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  return move(a, angle(a, b) + (side * Math.acos(Math.max(-1, Math.min(1, cos)))) / RAD, l1);
}
/** Pierna de cadera a tobillo: la rodilla se dobla hacia el frente del cuerpo. */
export const legTo = (hip: Point, ank: Point, foot = -90) => ({
  knee: joint(hip, ank, BONES.thigh, BONES.shin, 1),
  ank,
  foot,
});
/** Brazo de hombro a mano: el codo se dobla como en la realidad. `out` = codo que baja por fuera del plano. */
export const armTo = (sh: Point, hand: Point, out = false) => ({
  elb: joint(sh, hand, BONES.upper, BONES.fore, out ? 1 : -1),
  hand,
});
export const legAt = (hip: Point, thigh: number, shin: number, foot = shin) => {
  const knee = move(hip, thigh, BONES.thigh);
  return { knee, ank: move(knee, shin, BONES.shin), foot };
};
export const armAt = (sh: Point, upper: number, fore = upper) => {
  const elb = move(sh, upper, BONES.upper);
  return { elb, hand: move(elb, fore, BONES.fore) };
};

/* ── Dibujo ── */

const n = (v: number) => v.toFixed(1);
export const at = (p: Point): string => `${n(p[0])} ${n(-p[1])}`;
const tone = (name: string, far: boolean) => `var(--anim-${name}${far ? '-far' : ''})`;

/** Miembro grueso que se afina de `a` a `b`. */
export function limb(a: Point, b: Point, ra: number, rb: number, fill: string, extra = ''): string {
  const d = angle(a, b);
  const o = Math.acos(Math.max(-1, Math.min(1, (ra - rb) / Math.max(0.1, distance(a, b))))) / RAD;
  return `<path ${extra} fill="${fill}" d="M${at(move(a, d + o, ra))}A${ra} ${ra} 0 1 0 ${at(move(a, d - o, ra))}L${at(move(b, d - o, rb))}A${rb} ${rb} 0 ${o > 90 ? 1 : 0} 0 ${at(move(b, d + o, rb))}Z"/>`;
}

function foot(ank: Point, d: number, far: boolean): string {
  const q = (forward: number, down: number) => at(move(move(ank, d, down), d + 90, forward));
  return `<path fill="${tone('shoe', far)}" d="M${q(-6, -3)}Q${q(-9, 2)} ${q(-8, 7)}L${q(17, 7)}Q${q(19, 3)} ${q(11, 0)}L${q(5, -4)}Z"/>`;
}

const shift = (p: Point, far: boolean): Point => (far ? [p[0] + 4, p[1] + 2] : p);

export function drawLeg(pose: Pose, far: boolean): string {
  const l = far ? pose.far : pose.near;
  const hip = shift(pose.hip, far),
    knee = shift(l.knee, far),
    ank = shift(l.ank, far);
  return (
    limb(knee, ank, 6.4, 4, tone('skin', far)) +
    foot(ank, l.foot, far) +
    limb(move(hip, angle(hip, knee), 20), knee, 8.2, 6.6, tone('skin', far)) +
    limb(hip, move(hip, angle(hip, knee), 27), 10, 8.4, tone('short', far))
  );
}

export function drawArm(pose: Pose, far: boolean): string {
  const l = far ? pose.far : pose.near;
  const sh = shift(pose.armRoot ?? pose.sh, far),
    elb = shift(l.elb, far),
    hand = shift(l.hand, far);
  return (
    limb(elb, hand, 4, 2.9, tone('skin', far)) +
    `<circle cx="${n(hand[0])}" cy="${n(-hand[1])}" r="4" fill="${tone('skin', far)}"/>` +
    limb(sh, elb, 5.4, 4.2, tone('skin', far)) +
    limb(sh, move(sh, angle(sh, elb), 13), 6.4, 5.8, tone('shirt', far))
  );
}

export function drawTrunk({ hip, sh, head, arch = 0 }: Pose): string {
  const d = angle(hip, sh);
  /** Punto de la espalda a `h` cm de la cadera; con `arch` se curva hacia atrás. */
  const spine = (h: number): Point =>
    move(move(hip, d, h), d + 90, arch * Math.sin((Math.PI * Math.max(0, h)) / BONES.torso));
  const neck = move(sh, d + head * 0.4, 9);
  const c = move(neck, d + head, 10);
  const front = d + head - 90;
  const eye = move(move(c, front, 6.5), front + 90, 2);
  const nose = move(c, front, 8.9);
  const face = `transform="translate(${at(c)}) rotate(${n(90 - d - head)})"`;
  const shirt = tone('shirt', false);
  return (
    limb(sh, neck, 5, 4.6, tone('skin', true)) +
    `<ellipse rx="9.4" ry="11" fill="${tone('skin', false)}" ${face}/>` +
    `<path fill="var(--anim-hair)" ${face} d="M6 -8.6A9.6 11.3 0 0 0 -9.6 0Q-9.4 4 -7.4 6.6Q-5.4 3 -4.6 -2.4Q0 -4.6 6 -8.6Z"/>` +
    `<circle cx="${n(nose[0])}" cy="${n(-nose[1])}" r="2" fill="${tone('skin', false)}"/><circle cx="${n(eye[0])}" cy="${n(-eye[1])}" r="1.1" fill="#2d2a26"/>` +
    limb(spine(2), spine(arch ? 14 : 24), 10.4, arch ? 9.6 : 9, shirt) +
    (arch ? limb(spine(13), spine(26), 9.8, 9.6, shirt) : '') +
    limb(spine(arch ? 25 : 22), spine(40), arch ? 9.6 : 9, 11, shirt) +
    limb(spine(40), sh, 11, 7.2, shirt) +
    limb(move(hip, d, -1), move(hip, d, 5), 10.2, 10, tone('short', false))
  );
}

/* ── Músculo que trabaja ── */

export type Muscle =
  | 'cuadriceps'
  | 'femoral'
  | 'gluteo'
  | 'pantorrilla'
  | 'pecho'
  | 'espalda'
  | 'lumbar'
  | 'abdomen'
  | 'triceps'
  | 'biceps'
  | 'antebrazo'
  | 'cuello'
  | 'hombro';

/** Franja sobre un segmento, del lado `side` (1 = izquierda del sentido a→b), entre las fracciones `from` y `to`. */
function strip(
  a: Point,
  b: Point,
  side: 1 | -1,
  from: number,
  to: number,
  offset: number,
  r: number,
  power: number,
): string {
  const d = angle(a, b),
    l = distance(a, b);
  const q = (u: number) => move(move(a, d, l * u), d + side * 90, offset);
  return limb(q(from), q(to), r, r * 0.8, 'var(--anim-muscle)', `opacity="${n(0.3 + 0.65 * power)}"`);
}

export function drawMuscle(pose: Pose, muscle: Muscle, power: number, side: 'near' | 'far' = 'near'): string {
  const { hip, sh, arch = 0 } = pose;
  const l = pose[side];
  switch (muscle) {
    case 'cuadriceps':
      return strip(hip, l.knee, 1, 0.32, 0.82, 3.2, 3.8, power);
    case 'femoral':
      return strip(hip, l.knee, -1, 0.24, 0.84, 3.4, 3.8, power);
    case 'pantorrilla':
      return strip(l.knee, l.ank, -1, 0.14, 0.52, 2.6, 3.4, power);
    case 'triceps':
      return strip(sh, l.elb, -1, 0.35, 0.85, 1.8, 2.8, power);
    case 'antebrazo':
      return strip(l.elb, l.hand, 1, 0.12, 0.62, 0.6, 2.7, power);
    case 'hombro':
      return strip(pose.armRoot ?? sh, l.elb, -1, 0, 0.3, 0.6, 4.4, power);
    case 'cuello': {
      const d = angle(hip, sh);
      return limb(
        move(move(sh, d, 1), d + 90, 1.5),
        move(move(sh, d + pose.head * 0.4, 10), d + pose.head + 90, 2.5),
        3,
        2.6,
        'var(--anim-muscle)',
        `opacity="${n(0.3 + 0.65 * power)}"`,
      );
    }
    case 'biceps':
      return strip(sh, l.elb, 1, 0.35, 0.85, 1.8, 2.8, power);
    case 'abdomen':
      return strip(hip, sh, -1, 0.2, 0.62, 5.4 - arch, 3.6, power);
    case 'pecho':
      return strip(hip, sh, -1, 0.7, 0.92, 5.6, 4.6, power);
    case 'espalda':
      return strip(hip, sh, 1, 0.34, 0.9, 5.8 + arch * 0.8, 4.4, power);
    case 'lumbar':
      return strip(hip, sh, 1, 0.1, 0.42, 5.2 + arch * 0.6, 3.6, power);
    case 'gluteo': {
      const back = angle(hip, sh) + 90;
      const under = ((angle(hip, l.knee) - 90 - back + 540) % 360) - 180;
      const d = back + under / 2;
      return limb(
        move(hip, d - 18, 5.4),
        move(hip, d + 24, 5.6),
        4.6,
        4.2,
        'var(--anim-muscle)',
        `opacity="${n(0.3 + 0.65 * power)}"`,
      );
    }
  }
}
