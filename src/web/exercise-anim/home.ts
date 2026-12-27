import {
  BONES,
  angle,
  armAt,
  armTo,
  distance,
  joint,
  legAt,
  legTo,
  mix,
  mixPoint,
  move,
  type Point,
  type Pose,
  type Side,
} from './body';
import {
  add,
  armDir,
  armIk,
  cos,
  cross,
  hipOf,
  mixVec,
  shadow,
  shoulderOf,
  sin,
  solid,
  unit,
  type Piece,
  type Pose3,
  type Vec,
} from './body3';
import {
  KNEE_HIP,
  KNEE_SH,
  STANDING,
  TOES,
  bench,
  block,
  both,
  feet,
  floor,
  kneeling,
  legs,
  line,
  mat,
  onToes,
  type Move,
} from './moves';
import { CRANK, cycling, grip, reps, rig, round } from './moves-more';
import {
  FRONT,
  RIGHT,
  STAND,
  UP,
  V,
  build,
  feet as feet3,
  sideways,
  standing,
  upright,
  views,
  type Frame,
  type TurnMove,
} from './moves3';
import {
  LAID,
  LIE_HIP,
  LIE_SH,
  LYING,
  SUPINE,
  arm3,
  armNear,
  bentLeg,
  held,
  leg3,
  legBy,
  legNear,
  lieMat,
  loop,
  lowLeg,
  stand,
} from './stretches';

/** Ejercicios sin equipo: piso, lagartijas, saltos y correr. */

type Timeline = Move['timeline'];
type LegOf = ReturnType<typeof legAt>;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/* ── Boca arriba, con la cabeza a la izquierda ── */

/** Mano junto a la cabeza, con el torso en dirección `d`. */
const byEar = (sh: Point, d: number): Point => move(move(sh, d, 14), d - 90, 6);
/** Sube los hombros `up` grados con la espalda redondeada y la cadera fija. */
const curlUp = (
  up: number,
  near: LegOf,
  far: LegOf = near,
  arm?: (sh: Point, d: number) => { elb: Point; hand: Point },
): Pose => {
  const d = 180 - up,
    sh = move(LIE_HIP, d, BONES.torso),
    a = arm ? arm(sh, d) : armTo(sh, byEar(sh, d));
  return {
    hip: LIE_HIP,
    sh,
    head: -Math.min(16, up * 0.5),
    arch: Math.min(6, up * 0.24),
    near: { ...near, ...a },
    far: { ...far, ...a },
  };
};
/** Despega la cadera `tail` grados con los hombros fijos; brazos a los lados. */
const tailUp = (tail: number, thigh: number, shin: number): Pose => {
  const hip = move(LIE_SH, tail, BONES.torso);
  return {
    hip,
    sh: LIE_SH,
    head: -tail,
    arch: tail * 0.15,
    ...both({ ...legAt(hip, thigh, shin), ...armAt(LIE_SH, -5) }),
  };
};
const lieFixed = (p: Pose): Point[] => [p.hip, p.near.ank];
const hipOnly = (p: Pose): Point[] => [p.hip];
const shOnly = (p: Pose): Point[] => [p.sh];
const onMat = { behind: lieMat };
/** Pasa por varias posturas numeradas 0, 1, 2… */
const through =
  (values: number[]) =>
  (s: number): number => {
    const i = Math.min(values.length - 2, Math.max(0, Math.floor(s)));
    return mix(values[i]!, values[i + 1]!, s - i);
  };
const bottoms = { thigh: through([6, 122, 90, 96]), shin: through([6, 0, 88, 94]), tail: through([0, 4, 4, 17]) };

/* ── En banco ── */

const benchLegs = (thigh: number, shin: number): Pose => {
  const hip: Point = [0, 54],
    sh: Point = [-50, 54];
  return { hip, sh, head: 0, ...both({ ...legAt(hip, thigh, shin), ...armNear(sh, [1, 46]) }) };
};
const longBench = () => floor(-86, 94) + bench(-78, 43, 86);
const prone = (torso: number, near: number, far = near, arm?: (sh: Point) => { elb: Point; hand: Point }): Pose => {
  const hip: Point = [0, 55],
    sh = move(hip, torso, BONES.torso);
  const a = arm ? arm(sh) : armTo(sh, move(move(sh, torso + 180, 6), torso - 90, 13));
  return {
    hip,
    sh,
    head: 6,
    near: { ...legAt(hip, near, near, near - 90), ...a },
    far: { ...legAt(hip, far, far, far - 90), ...a },
  };
};
const tuckSit = (s: number): Pose => {
  const hip: Point = [0, 54],
    sh = move(hip, mix(120, 102, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(-6, -12, s),
    ...both({ ...legAt(hip, mix(-16, 58, s), mix(-18, -52, s)), ...armNear(sh, [-15, 48]) }),
  };
};
const dips = (s: number): Pose => {
  const sh: Point = [mix(5, 2, s), mix(100, 85, s)],
    hip = move(sh, mix(-76, -74, s), BONES.torso);
  return { hip, sh, head: 4, ...both({ ...legTo(hip, [68, 7]), ...armTo(sh, [-3, 46]) }) };
};

/* ── Lagartijas ── */

const BODY = BONES.shin + BONES.thigh + BONES.torso;
/** Lagartija con las manos a `hands` cm de altura, los pies a `soles` y las manos a `wide` cm del centro. */
function pushFrame(hands: number, soles: number, wide = 17) {
  const reach = Math.sqrt(55.7 ** 2 - (wide - 17) ** 2),
    lean = hands > 0 ? 1 : 0.06;
  let up = 0;
  for (let i = 0; i < 80; i++) up += (hands + 3.4 - (TOES[1] + soles + BODY * sin(up) - reach * cos(lean * up))) * 0.2;
  const toe: Point = [TOES[0], TOES[1] + soles];
  const top = move(toe, up, BODY),
    hand: Point = [top[0] + reach * sin(lean * up), hands + 3.4];
  return { toe, hand, up, down: angle(toe, hand) + (soles > 0 ? 6.4 : 5.4) };
}
const push2 = (hands: number, soles: number) => {
  const f = pushFrame(hands, soles);
  return (s: number): Pose => {
    const d = mix(f.up, f.down, s),
      hip = move(f.toe, d, 85),
      sh = move(hip, d, BONES.torso);
    return {
      hip,
      sh,
      head: 6,
      ...both({ knee: move(f.toe, d, BONES.shin), ank: f.toe, foot: 180, ...armNear(sh, f.hand) }),
    };
  };
};
const flat2 = push2(0, 0),
  flatFrame = pushFrame(0, 0);
const plyo = (s: number): Pose => {
  if (s <= 1) return flat2(s);
  const air = s - 1,
    d = mix(flatFrame.down, flatFrame.up + 7, air),
    hip = move(TOES, d, 85),
    sh = move(hip, d, BONES.torso);
  const hand = mixPoint(flatFrame.hand, [sh[0] + 6, Math.max(3.4, sh[1] - 51)], air);
  return { hip, sh, head: 6, ...both({ knee: move(TOES, d, BONES.shin), ank: TOES, foot: 180, ...armNear(sh, hand) }) };
};
/** Arranca y termina sin tirón, para que la rodilla no salte al dejar de estar recta. */
const soft = (v: number) => {
  const u = clamp(v);
  return u * u * (3 - 2 * u);
};
const climber = (s: number): Pose => {
  // La cadera va un poco arriba para que la rodilla pase sin rozar el piso.
  const sh: Point = [133.6, 58.6],
    hip = joint(TOES, sh, 84.98, BONES.torso, 1);
  const p: Pose = { hip, sh, head: 6, ...both({ ...legTo(hip, TOES, 180), ...armNear(sh, flatFrame.hand) }) },
    drive = (u: number): LegOf => {
      const ank = mixPoint(TOES, [92, 18], u);
      return legTo(p.hip, [ank[0], ank[1] + 11 * Math.sin(Math.PI * u)], mix(180, 196, u));
    };
  return { ...p, near: { ...p.near, ...drive(soft(s)) }, far: { ...p.far, ...drive(soft(-s)) } };
};
const pike = (s: number): Pose => {
  const elb: Point = [140, 5],
    sh = move(elb, mix(91, 128, s), BONES.upper),
    hip = joint(TOES, sh, 84.98, BONES.torso, 1);
  return { hip, sh, head: mix(6, -10, s), ...both({ ...legTo(hip, TOES, 180), elb, hand: move(elb, -1, BONES.fore) }) };
};
/** De cabeza, de espaldas a la pared: los talones se deslizan por ella. */
const handstand = (s: number): Pose => {
  const sh: Point = [mix(-1, 1, s), mix(56, 36, s)],
    hip = move(sh, mix(86, 88, s), BONES.torso);
  const ank: Point = [14, hip[1] + Math.sqrt(84.9 ** 2 - (14 - hip[0]) ** 2)];
  return { hip, sh, head: 0, ...both({ ...legTo(hip, ank, 90), ...armNear(sh, [-9, 3.4]) }) };
};

/** Lagartija vista en diagonal. `side` desplaza el peso, `spin` gira el cuerpo sobre un brazo. */
const push3 = (
  s: number,
  wide: number,
  o: {
    hands?: number;
    close?: boolean;
    side?: number;
    leg?: (hip: Vec, k: 1 | -1, straight: ReturnType<typeof leg3>) => ReturnType<typeof leg3>;
  } = {},
): Pose3 => {
  const f = pushFrame(o.hands ?? 0, 0, wide),
    d = mix(f.up, f.down, s),
    u: Vec = [cos(d), sin(d), 0],
    z = o.side ?? 0;
  const chest: Vec = add([f.toe[0], f.toe[1], z], u, BODY),
    pelvis = add(chest, unit(add(u, RIGHT, z / BODY)), -BONES.torso);
  const up = unit(add(chest, pelvis, -1)),
    right = unit(cross(cross(up, RIGHT), up));
  const frame: Frame = { pelvis, chest, right, top: unit(add(up, [0, 0.12, 0])) };
  return build(
    frame,
    (hip, k) => {
      const straight = leg3(hip, [f.toe[0], f.toe[1], 8 * k], [0, -1, 0], [0, -1, 0]);
      return o.leg?.(hip, k, straight) ?? straight;
    },
    (sh, k) => arm3(sh, [f.hand[0], f.hand[1], wide * k], o.close ? [-1, 0.2, 0.12 * k] : [-0.45, 0.2, k]),
  );
};
const handsFixed = (p: Pose3): Vec[] => [p.R.hand, p.L.hand];
const WIDE = 42,
  CLOSE = 9;
/** De 0 a 1 baja con las manos abiertas; de 0 a -1 las junta; de -1 a -2 baja con las manos juntas. */
const alternatePush = (s: number): Pose3 =>
  s >= 0 ? push3(s, WIDE) : s >= -1 ? push3(0, mix(WIDE, CLOSE, -s)) : push3(-s - 1, CLOSE, { close: true });
const wipers = (s: number): Pose3 => push3(0.1 + 0.68 * Math.abs(s), 34, { side: 15 * s });
const spider = (s: number): Pose3 =>
  push3(0, 20, {
    leg: (hip, k, straight) => {
      const u = Math.max(0, s * k);
      if (u === 0) return straight;
      const ank = add(mixVec(straight.ank, [76, 20, 37 * k], u), UP, 3 * sin(180 * u));
      return leg3(hip, ank, [0.5 * u, -1 + 0.55 * u, k * u], unit([0.1 * u, -1, 0]));
    },
  });
/** De 0 a 1 es la lagartija; de 0 a ±2 (en valor negativo) gira y sube un brazo. */
const turnUp = (s: number): Pose3 => {
  if (s >= 0 && s <= 1) return push3(s, 19);
  const k = s < 0 ? 1 : -1,
    u = s < 0 ? -s : s - 2;
  const base = push3(0, 19),
    f = pushFrame(0, 0, 19),
    roll = 82 * u;
  const axis: Vec = [cos(f.up), sin(f.up), 0],
    over: Vec = [-sin(f.up), cos(f.up), 0];
  const right = add([0, 0, cos(roll)], over, sin(roll) * k);
  const low = shoulderOf(base, k === 1 ? 'L' : 'R');
  const lowTo = mixVec(low, [f.hand[0], 3.4 + 55.6, -19 * k], u);
  const chest = add(lowTo, right, 17 * k),
    feetAt = mixVec([f.toe[0], f.toe[1], 0], [f.toe[0] + 1, 15, -12 * k], u);
  const up = u === 0 ? axis : unit(add(chest, feetAt, -1)),
    r = unit(add(right, up, -(right[0] * up[0] + right[1] * up[1] + right[2] * up[2])));
  const frame: Frame = { pelvis: add(chest, up, -BONES.torso), chest, right: r, top: up };
  return build(
    frame,
    (hip, j) => leg3(hip, add(feetAt, r, 8 * j), unit([0, -1, 0.01]), unit(mixVec([0, -1, 0], [0.1, -0.5, k], u))),
    (sh, j) => {
      if (j === -k) return arm3(sh, [f.hand[0], 3.4, -19 * k], [-0.45, 0.2, -k]);
      // El brazo pasa de apuntar al piso a apuntar hacia fuera, que al girar queda hacia el techo.
      const straight = unit(add([f.hand[0], 3.4, 19 * k], shoulderOf(base, j === 1 ? 'R' : 'L'), -1));
      return armDir(
        sh,
        unit(add(add([0, 0, 0], u === 0 ? straight : unit(cross(up, r)), cos(90 * u)), r, k * sin(90 * u))),
      );
    },
  );
};
const edge = (x: number, top: number, view: TurnMove['view']): Piece =>
  solid(
    [
      [[x, top - 3, 50], 3],
      [[x, top - 3, -50], 3],
      [[x + 16, top - 3, 50], 3],
      [[x + 16, top - 3, -50], 3],
      [[x + 16, 3, 50], 3],
      [[x + 16, 3, -50], 3],
      [[x, 3, 50], 3],
      [[x, 3, -50], 3],
    ],
    view,
    'gear',
    -60,
  );

/* ── Boca arriba, en diagonal ── */

/** Hombros arriba `up` grados, girados `turn` e inclinados `side` hacia un lado. */
const lift3 = (up: number, turn = 0, side = 0): Frame => {
  const u = unit([-cos(up) * cos(side), sin(up), sin(side)]),
    front = unit(cross(u, RIGHT)),
    right = unit(cross(front, u));
  return {
    pelvis: SUPINE.pelvis,
    chest: add(SUPINE.pelvis, u, BONES.torso),
    right,
    top: unit(add(u, front, 0.35 + up / 60)),
    shoulders: add(add([0, 0, 0], right, cos(turn)), front, -sin(turn)),
  };
};
const onEars = (f: Frame) => (sh: Vec, k: 1 | -1) => {
  const u = unit(add(f.chest, f.pelvis, -1)),
    s = f.shoulders!;
  return armIk(sh, add(add(add(f.chest, u, 9), f.top, 9), s, 10 * k), add(add([0, 0, 0], s, k), [0.55, 0.3, 0], 0.9));
};
const planted = (z: number) => (hip: Vec, k: 1 | -1) => legIkUp(hip, [36, 7, z * k]);
const legIkUp = (hip: Vec, ank: Vec, pole: Vec = [0.2, 1, 0], toe: Vec = [1, 0, 0]) => leg3(hip, ank, pole, toe);
const crossCrunch = (s: number): Pose3 => {
  const f = lift3(8 + 20 * Math.abs(s), 34 * s);
  return build(
    f,
    (hip, k) => {
      const u = Math.max(0, s * k);
      return legIkUp(
        hip,
        mixVec([36, 7, 11 * k], [34, 30, 7 * k], u),
        [mix(0.2, -0.6, u), 1, 0],
        unit([1, 0.3 * u, 0]),
      );
    },
    onEars(f),
  );
};
const elbowKnee = (s: number): Pose3 => {
  const f = lift3(5 + 24 * s, 34 * s),
    left = legIkUp([0, 11, -9], [34, 7, -9]);
  return build(
    f,
    (hip, k) => (k === -1 ? left : leg3(hip, add(left.knee, [3, 7, 5]), [-0.5, 0.8, 1], [0.1, 0.5, -0.9])),
    onEars(f),
  );
};
const frog = (s: number): Pose3 => {
  const f = lift3(4 + 23 * s);
  return build(f, (hip, k) => leg3(hip, [38, 8, 5 * k], [0.1, 0.35, k], unit([0.75, 0.5, 0.1 * k])), onEars(f));
};
const heels = (s: number): Pose3 => {
  const f = lift3(20, 0, 19 * s);
  return build(f, planted(20), (sh, k) =>
    arm3(sh, [mix(4, 27, clamp(s * k)), mix(12, 7, clamp(s * k)), 31 * k], [-0.3, 0.2, k]),
  );
};
const russian = (s: number): Pose3 => {
  const lean = 36,
    u: Vec = [-sin(lean), cos(lean), 0],
    front: Vec = [cos(lean), sin(lean), 0],
    t = 52 * s;
  const shoulders = add([0, 0, cos(t)], front, -sin(t)),
    out = add(add([0, 0, 0], front, cos(t)), RIGHT, sin(t));
  const f: Frame = {
    pelvis: [0, 11, 0],
    chest: add([0, 11, 0], u, BONES.torso),
    right: RIGHT,
    top: unit([-0.25, 1, 0]),
    shoulders,
  };
  const at = add(add(f.chest, out, 44), u, -22);
  return build(
    f,
    (hip, k) => legIkUp(hip, [47, 7, 9 * k]),
    (sh, k) => armIk(sh, add(at, shoulders, 3.5 * k), add([0, -1, 0], shoulders, 0.8 * k)),
  );
};
const obliqueUp = (s: number): Pose3 => {
  const tilt = mix(4, 25, s),
    low = LAID.pelvis,
    u: Vec = [0, sin(tilt), -cos(tilt)];
  const f = sideways(add(low, u, BONES.torso), tilt, tilt + mix(10, 16, s));
  return build(
    f,
    (hip) => legBy(hip, [0.62, 0, 0.78], [-0.45, 0, 0.89], [0.8, 0, 0.6]),
    (sh, k) => {
      if (k === -1) return arm3(sh, [40, 6, -34], [0.5, 0.6, -0.5]);
      return armIk(sh, add(add(f.chest, u, 17), f.right, 9), add(add([0, 0, 0], f.right, 1), u, -0.35));
    },
  );
};

/* ── De pie y colgado ── */

export const legBack = (s: number): Pose => {
  const { hip, ...far } = legs(1, 2),
    sh = move(hip, mix(90, 86, s), BONES.torso);
  const a = mix(-90, -118, s);
  return {
    hip,
    sh,
    head: 0,
    near: { ...legAt(hip, a, a - 2 * s, a - 6 * s), ...armTo(sh, [36, 104]) },
    far: { ...far, ...armTo(sh, [36, 104]) },
  };
};
const kneeHang = (s: number): Pose => {
  const sh: Point = [-3, 150.2],
    hip = move(sh, -91, BONES.torso),
    arm = armTo(sh, [0, 206]);
  const leg = (u: number) => legAt(hip, mix(-90, 22, u), mix(-96, -84, u), mix(-110, -92, u));
  return { hip, sh, head: 2, near: { ...leg(clamp(s)), ...arm }, far: { ...leg(clamp(-s)), ...arm } };
};
const squeeze = (s: number): Pose3 => standing((sh, k) => armIk(sh, [24, 128, mix(13, 1.6, s) * k], [-0.1, -0.35, k]));

const nordic = (s: number): Pose => {
  const knee: Point = [0, 10],
    a = mix(90, 31, s),
    hip = move(knee, a, BONES.thigh),
    sh = move(hip, a, BONES.torso);
  const ready = move(move(sh, a + 180, 12), a - 90, 22),
    low: Point = [sh[0] + 14, Math.max(3.4, sh[1] - 50)];
  return {
    hip,
    sh,
    head: 0,
    ...both({ knee, ank: [-BONES.shin, 10], foot: 90, ...armNear(sh, mixPoint(ready, low, s ** 2)) }),
  };
};
const rollout = (s: number): Pose => {
  const knee: Point = [0, 7],
    hip = move(knee, mix(90, 46, s), BONES.thigh);
  const sh = s === 0 ? KNEE_SH : move(hip, mix(angle(KNEE_HIP, KNEE_SH), -7, s), BONES.torso);
  const hand: Point = [sh[0] + Math.sqrt(55.7 ** 2 - (sh[1] - 9) ** 2), 9];
  return {
    hip,
    sh,
    head: mix(4, 8, s),
    arch: mix(3, 1, s),
    ...both({ knee, ank: kneeling.ank, foot: kneeling.foot, ...armTo(sh, hand) }),
  };
};

/* ── Saltos: posturas clave de perfil ── */

export type Key = {
  hip: Point;
  lean: number;
  a: [Point, number];
  b?: [Point, number];
  arm: [number, number];
  arm2?: [number, number];
  head?: number;
};
/** Curva suave por los valores clave, sin pasarse de ninguno: lo que está apoyado no se mueve. */
const flow = (v: number[], s: number): number => {
  const i = Math.min(v.length - 2, Math.max(0, Math.floor(s))),
    u = s - i;
  const slope = (k: number) => {
    const a = k > 0 ? v[k]! - v[k - 1]! : 0,
      b = k < v.length - 1 ? v[k + 1]! - v[k]! : 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const p = v[i]!,
    q = v[i + 1]!;
  return (
    p * (1 + 2 * u) * (1 - u) ** 2 +
    slope(i) * u * (1 - u) ** 2 +
    q * u * u * (3 - 2 * u) +
    slope(i + 1) * u * u * (u - 1)
  );
};
/** Pasa por las posturas clave; `s` es el número de postura. */
export const keyed =
  (keys: Key[]) =>
  (s: number): Pose => {
    const at = (f: (k: Key) => number) => flow(keys.map(f), s);
    const hip: Point = [at((k) => k.hip[0]), at((k) => k.hip[1])],
      sh = move(
        hip,
        at((k) => k.lean),
        BONES.torso,
      );
    const leg = (f: (k: Key) => [Point, number]) =>
      legNear(
        hip,
        [at((k) => f(k)[0][0]), at((k) => f(k)[0][1])],
        at((k) => f(k)[1]),
      );
    const arm = (f: (k: Key) => [number, number]) =>
      armAt(
        sh,
        at((k) => f(k)[0]),
        at((k) => f(k)[1]),
      );
    return {
      hip,
      sh,
      head: at((k) => k.head ?? 0),
      near: { ...leg((k) => k.a), ...arm((k) => k.arm) },
      far: { ...leg((k) => k.b ?? k.a), ...arm((k) => k.arm2 ?? k.arm) },
    };
  };
const G: [Point, number] = [[0, 7], -90];
const tip = (() => {
  const t = onToes([17, 0], 32);
  return [t.ank, t.foot] as [Point, number];
})();
const up = (y: number, x = 0, foot = -122): [Point, number] => [[x, y], foot];
const shifted = (f: [Point, number], x: number): [Point, number] => [[f[0][0] + x, f[0][1]], f[1]];
const REST: Key = { hip: [0, 91], lean: 89, a: G, arm: [-92, -86] };
const DEEP: Key = { hip: [-22, 52], lean: 60, a: G, arm: [-150, -128], head: 16 };
const DIP: Key = { hip: [-14, 70], lean: 66, a: G, arm: [-146, -120], head: 12 };
const SOFT: Key = { hip: [-13, 71], lean: 68, a: G, arm: [-40, -10], head: 10 };
const PUSH: Key = { hip: [2, 101], lean: 88, a: tip, arm: [-20, 20] };
const squatJump = keyed([
  REST,
  DEEP,
  PUSH,
  { hip: [2, 122], lean: 89, a: up(38), arm: [40, 60] },
  { ...PUSH, arm: [-20, 6] },
  SOFT,
  REST,
]);
const CHEST: [number, number] = [-52, 34];
const tuckJump = keyed([
  { ...REST, arm: CHEST },
  { ...DIP, arm: CHEST },
  { ...PUSH, arm: CHEST },
  { hip: [0, 122], lean: 84, a: up(82, 8, -104), arm: CHEST },
  { ...PUSH, arm: CHEST },
  { ...SOFT, arm: CHEST },
  { ...REST, arm: CHEST },
]);
const buttKick = keyed([
  REST,
  { ...DIP, arm: [-120, -80] },
  { ...PUSH, arm: [-50, 0] },
  { hip: [2, 122], lean: 86, a: up(104, -34, -224), arm: [-30, 20] },
  { ...PUSH, arm: [-50, 0] },
  SOFT,
  REST,
]);
const JF: [Point, number] = [[36, 7], -90];
const back = (lift: number, x = -38): [Point, number] => {
  const t = onToes([x, 0], lift);
  return [t.ank, t.foot];
};
const SPLIT: Key = { hip: [-2, 70], lean: 86, a: JF, b: back(44), arm: [-112, -30], arm2: [-60, 10] };
const splitJump = keyed([
  SPLIT,
  { ...SPLIT, hip: [-1, 56], a: JF, b: back(56), arm: [-130, -60], arm2: [-95, -40] },
  { ...SPLIT, hip: [0, 82], lean: 88, a: JF, b: back(62), arm: [-40, 30], arm2: [-40, 30] },
  { ...SPLIT, hip: [0, 104], lean: 88, a: [[30, 32], -112], b: [[-42, 38], -156], arm: [-10, 50], arm2: [-10, 50] },
  { ...SPLIT, hip: [0, 80], a: JF, b: back(60), arm: [-50, 20], arm2: [-40, 20] },
  { ...SPLIT, hip: [-1, 60], b: back(54) },
  SPLIT,
]);
const JUMP = 84,
  moved = (k: Key, x: number): Key => ({
    ...k,
    hip: [k.hip[0] + x, k.hip[1]],
    a: shifted(k.a, x),
    ...(k.b ? { b: shifted(k.b, x) } : {}),
  });
const longJump = keyed([
  REST,
  DIP,
  { ...PUSH, hip: [14, 98], lean: 74, arm: [10, 34] },
  { hip: [44, 108], lean: 72, a: up(42, 44, -96), arm: [30, 44] },
  { hip: [70, 84], lean: 66, a: up(20, 88, -78), arm: [-10, 10], head: 8 },
  moved({ ...SOFT, hip: [-18, 62] }, JUMP),
  moved(REST, JUMP),
  { ...moved(REST, JUMP / 2), hip: [JUMP / 2, 87], a: [[JUMP / 2 - 24, 7], -90], b: [[JUMP / 2 + 22, 7], -90] },
  REST,
]);
const CAJON = 42,
  onBox = (k: Key): Key => ({ ...moved(k, 58), hip: [k.hip[0] + 58, k.hip[1] + CAJON], a: [[58, 7 + CAJON], -90] });
const boxJump = keyed([
  REST,
  DIP,
  { ...PUSH, hip: [6, 101], lean: 82, arm: [10, 40] },
  { hip: [30, 128], lean: 76, a: up(68, 30, -100), arm: [20, 44] },
  onBox({ ...SOFT, hip: [-16, 62] }),
  onBox(REST),
  { hip: [36, 84], lean: 78, a: [[58, 7 + CAJON], -90], b: [[8, 14], -104], arm: [-92, -80], head: 10 },
  { hip: [18, 86], lean: 84, a: [[34, 58], -96], b: G, arm: [-92, -80], head: 6 },
  REST,
]);
const STEP = 32;
const kneeUp = keyed([
  { hip: [-5, 82], lean: 74, a: [[20, 7 + STEP], -90], b: [[-14, 7], -90], arm: [-92, -80], arm2: [-92, -70], head: 6 },
  {
    hip: [8, 98],
    lean: 78,
    a: [[20, 7 + STEP], -90],
    b: [[-20, 26], -116],
    arm: [-110, -50],
    arm2: [-90, -30],
    head: 4,
  },
  {
    hip: [18, STEP + 91],
    lean: 89,
    a: [[20, 7 + STEP], -90],
    b: [[34, STEP + 53], -96],
    arm: [-62, 24],
    arm2: [-120, -44],
  },
]);

/** Las manos van al piso en la misma marca y los pies saltan atrás y de regreso. */
const BURPEE = 100,
  FLOOR_HAND: Point = [134, 3.4];
const burpeeKeys = keyed([
  moved(REST, BURPEE),
  { hip: [82, 40], lean: 24, a: [[BURPEE, 7], -90], arm: [-86, -70], head: 14 },
  { hip: [85, 55], lean: 6, a: [[54, 21], -150], arm: [-92, -90], head: 10 },
  { hip: move(TOES, flatFrame.up, 85), lean: flatFrame.up, a: [TOES, -180], arm: [-92, -90], head: 6 },
  { hip: [85, 55], lean: 6, a: [[54, 21], -150], arm: [-92, -90], head: 10 },
  { hip: [82, 40], lean: 24, a: [[BURPEE, 7], -90], arm: [-86, -70], head: 14 },
  moved({ ...PUSH, arm: [30, 50] }, BURPEE),
  moved({ hip: [2, 118], lean: 89, a: up(34), arm: [78, 84] }, BURPEE),
  moved({ ...PUSH, arm: [30, 50] }, BURPEE),
  moved(SOFT, BURPEE),
  moved(REST, BURPEE),
]);
const burpee = (s: number): Pose => {
  const p = burpeeKeys(s);
  if (s <= 0 || s >= 6) return p;
  // Entra al apoyo al agacharse y lo suelta al subir.
  const on = s < 1 ? s : s > 5 ? 6 - s : 1,
    w = on * on * (3 - 2 * on);
  const arm = armNear(p.sh, mixPoint(p.near.hand, FLOOR_HAND, w));
  return { ...p, near: { ...p.near, ...arm }, far: { ...p.far, ...arm } };
};

/* ── Correr y caminar ── */

export type Gait = {
  stride: number;
  stance: number;
  hip: number;
  lean: number;
  lift: number;
  bounce: number;
  swing: number;
  elbow: number;
};
export const WALK: Gait = { stride: 25, stance: 0.6, hip: 87.4, lean: 87, lift: 9, bounce: 1, swing: 22, elbow: 14 };
export const RUN: Gait = { stride: 27, stance: 0.38, hip: 85.5, lean: 80, lift: 34, bounce: 4, swing: 40, elbow: 84 };
/** Un ciclo completo por unidad de `s`, sin avanzar: el piso es el que se mueve. */
export const gait =
  (g: Gait, base = 0) =>
  (s: number): Pose => {
    const hip: Point = [0, g.hip + base - g.bounce * cos(720 * s + 40)],
      sh = move(hip, g.lean, BONES.torso);
    const leg = (turn: number): LegOf => {
      const p = (((s + turn) % 1) + 1) % 1;
      if (p < g.stance) {
        const u = p / g.stance,
          off = clamp((u - 0.6) / 0.4) ** 2;
        return legNear(hip, [mix(g.stride, -g.stride, u), base + 7 + 9 * off], -90 - 34 * off + 10 * clamp(1 - u * 6));
      }
      const u = (p - g.stance) / (1 - g.stance),
        smooth = u * u * (3 - 2 * u);
      return legNear(
        hip,
        [mix(-g.stride, g.stride, smooth), base + mix(16, 7, u) + g.lift * sin(180 * u) * (1 - 0.35 * u)],
        mix(-124, -80, smooth) - (g.lift > 20 ? 34 * sin(180 * u) * (1 - u) : 0),
      );
    };
    const arm = (turn: number) => {
      const a = -90 - g.swing * cos(360 * (s + turn));
      return armAt(sh, a, a + g.elbow);
    };
    return { hip, sh, head: 4, near: { ...leg(0), ...arm(0) }, far: { ...leg(0.5), ...arm(0.5) } };
  };
/** Marcas del piso que pasan hacia atrás al ritmo del paso. */
export const passing = (g: Gait, s: number, y = -1): string => {
  const cycle = (2 * g.stride) / g.stance,
    gap = cycle / 3,
    from = -((((s % 1) + 1) % 1) * cycle) % gap;
  return Array.from({ length: Math.ceil(150 / gap) + 1 }, (_, i) => from + i * gap - 66)
    .filter((x) => x > -66 && x < 62)
    .map((x) =>
      line(
        [
          [x, y - 5],
          [x + 8, y - 5],
        ],
        'floor',
        2.4,
      ),
    )
    .join('');
};
const skipping = (s: number): Pose => {
  const a = Math.max(0, sin(360 * s)),
    b = Math.max(0, -sin(360 * s)),
    hop = 9 * Math.abs(sin(360 * s)) ** 1.5;
  const hip: Point = [0, 89 + hop],
    sh = move(hip, 86, BONES.torso);
  const leg = (u: number, other: number) =>
    legNear(hip, [mix(0, 20, u) - 5 * other, 9 + 40 * u + hop], mix(-94, -100, u) - 22 * other);
  const arm = (u: number, other: number) => {
    const d = -90 - 38 * u + 40 * other;
    return armAt(sh, d, d + 84);
  };
  return { hip, sh, head: 2, near: { ...leg(a, b), ...arm(a, b) }, far: { ...leg(b, a), ...arm(b, a) } };
};
export const still = (): Point[] => [[0, 0]];

/* ── Saltos de frente ── */

const star = (s: number): Pose3 => {
  // 0 agachado, 1 en el aire con todo abierto, 2 de regreso con las piernas juntas.
  const open = s <= 1 ? s : 2 - s,
    air = sin(90 * open) ** 1.2;
  const pelvis: Vec = [mix(-14, 0, open), mix(70, 116, air), 0],
    f = upright(pelvis, mix(24, 1, open));
  return build(
    f,
    (hip, k) =>
      leg3(
        hip,
        [0, 7 + 29 * air, mix(10, 46, open ** 1.5) * k],
        [1, 0, 0.4 * k],
        unit([1, -0.7 * open, 0.4 * k * open]),
      ),
    (sh, k) =>
      armDir(
        sh,
        unit([0.2 * (1 - open), -cos(mix(10, 128, open)), sin(mix(10, 128, open)) * k]),
        unit([0.7 * (1 - open), -cos(mix(24, 134, open)), sin(mix(24, 134, open)) * k * mix(0.3, 1, open)]),
      ),
  );
};
const bound = (s: number): Pose3 => {
  const air = 1 - s * s,
    f = upright([-12, 68 + 17 * air, 30 * s], 28 - 10 * air);
  const tilted: Frame = f;
  return build(
    tilted,
    (hip, k) => {
      const on = clamp((1 + s * k) / 2);
      return leg3(
        hip,
        add(mixVec([-24, 22, -6 * k + 4 * s], [0, 7, 36 * k], on), UP, 13 * air),
        [1, 0, 0.2 * k],
        unit([1, -0.6 * (1 - on) - 0.3 * air, 0.1 * k]),
      );
    },
    (sh, k) => {
      const d = mix(34, -34, (1 + s * k) / 2);
      return armDir(sh, [sin(d), -cos(d), 0.3 * k], [sin(d + 70), -cos(d + 70), 0.1 * k]);
    },
  );
};

/* ── Bicicleta al aire libre ── */

const wheel = (x: number, s: number): string => {
  const c: Point = [x, 31];
  return (
    round(c, 30, 'floor', 'fill-opacity=".12" stroke="var(--anim-gear)" stroke-width="4"') +
    [0, 60, 120].map((d) => line([move(c, d - 360 * s, 28), move(c, d + 180 - 360 * s, 28)], 'gear', 1)).join('')
  );
};
const pedalOf = (ank: Point): Point => [ank[0] + 6, ank[1] - 8];

/* ── Fichas ── */

const PUSH_BOX: Move['box'] = [-14, -96, 200, 108];
const pushReps = (
  start: string,
  go = 'Baja el pecho casi hasta el piso.',
  hold = 'Cuerpo recto y abdomen firme.',
  end = 'Empuja sin dejar caer la cadera.',
) => reps(start, go, hold, end, [0.6, 1.6, 0.4, 1.2]);
const crunchReps = (start: string, go: string, hold = 'La espalda baja se queda en el piso.', end = 'Baja lento.') =>
  reps(start, go, hold, end, [0.6, 1.1, 0.5, 1.4]);
const JUMPBOX: Move['box'] = [-84, -204, 170, 212];
const jump = (
  pose: Move['pose'],
  times: [number, number, string][],
  muscles: Move['muscles'],
  extra: Partial<Move> = {},
): Move => ({
  box: JUMPBOX,
  pose,
  muscles,
  hold: true,
  steady: true,
  anchors: still,
  timeline: times.map(([sec, to, text], i) => [sec, i === 0 ? to : times[i - 1]![1], to, text]),
  behind: () => floor(-70, 72),
  ...extra,
});

export const HOME_SIDE: Record<string, Move> = {
  ex_crunch: {
    box: LYING,
    pose: (s) => curlUp(26 * s, bentLeg),
    muscles: ['abdomen'],
    anchors: lieFixed,
    ...onMat,
    timeline: crunchReps(
      'Boca arriba, manos junto a la cabeza.',
      'Despega los hombros apretando el abdomen.',
      'No jales el cuello.',
      'Baja lento, espalda baja en el piso.',
    ),
  },
  fx_Tuck_Crunch: {
    box: LYING,
    pose: (s) => curlUp(25 * s, legAt(LIE_HIP, 90, 4), legAt(LIE_HIP, 90, -4)),
    muscles: ['abdomen'],
    anchors: lieFixed,
    ...onMat,
    timeline: crunchReps(
      'Tobillos cruzados y muslos hacia el techo.',
      'Despega los hombros del piso.',
      'Las piernas no se mueven.',
    ),
  },
  'fx_Crunch_-_Hands_Overhead': {
    box: [-128, -100, 230, 112],
    pose: (s) => curlUp(25 * s, bentLeg, bentLeg, (sh, d) => armAt(sh, d - 3, d - 1)),
    muscles: ['abdomen'],
    anchors: lieFixed,
    behind: () => mat(-122, 94),
    timeline: crunchReps(
      'Brazos estirados detrás de la cabeza.',
      'Despega los hombros del piso.',
      'Brazos en línea con la cabeza.',
    ),
  },
  'fx_Sit-Up': {
    box: LYING,
    pose: (s) => curlUp(72 * s, bentLeg),
    muscles: ['abdomen'],
    anchors: lieFixed,
    ...onMat,
    timeline: reps(
      'Boca arriba, pies fijos en el piso.',
      'Sube el torso hacia las rodillas.',
      'No jales el cuello.',
      'Baja lento, vértebra por vértebra.',
      [0.6, 1.4, 0.4, 2],
    ),
  },
  'fx_3_4_Sit-Up': {
    box: LYING,
    pose: (s) => curlUp(72 * s, bentLeg),
    muscles: ['abdomen'],
    anchors: lieFixed,
    ...onMat,
    timeline: [
      [0.4, 0.25, 0.25, 'Pies fijos y hombros despegados.'],
      [1.2, 0.25, 1, 'Sube el torso hacia las rodillas.'],
      [0.4, 1, 1, 'No jales el cuello.'],
      [1.5, 1, 0.25, 'Baja solo tres cuartas partes.'],
    ],
  },
  'fx_Jackknife_Sit-Up': {
    box: [-128, -112, 230, 124],
    muscles: ['abdomen'],
    anchors: hipOnly,
    behind: () => mat(-122, 100),
    pose: (s) =>
      curlUp(54 * s, legAt(LIE_HIP, mix(-2, 54, s), mix(-2, 53, s)), undefined, (sh) =>
        armAt(sh, mix(178, 28, s), mix(178, 28, s)),
      ),
    timeline: reps(
      'Brazos atrás y piernas rectas.',
      'Sube brazos y piernas a la vez.',
      'Acerca las manos a los pies.',
      'Baja lento. Si cuesta, dobla las rodillas.',
      [0.6, 1.7, 0.4, 1.9],
    ),
  },
  fx_Cocoons: {
    box: [-128, -104, 230, 116],
    muscles: ['abdomen'],
    anchors: hipOnly,
    behind: () => mat(-122, 100),
    pose: (s) =>
      curlUp(4 + 36 * s, legAt(LIE_HIP, mix(4, 112, s), mix(4, -8, s)), undefined, (sh) =>
        armAt(sh, mix(176, 34, s), mix(176, 34, s)),
      ),
    timeline: reps(
      'Piernas estiradas y brazos atrás.',
      'Lleva las rodillas al pecho y sube los brazos.',
      'Hombros despegados del piso.',
      'Regresa lento a la posición estirada.',
      [0.6, 1.4, 0.4, 1.8],
    ),
  },
  fx_Reverse_Crunch: {
    box: LYING,
    pose: (s) => tailUp(20 * s, mix(90, 134, s), mix(0, 34, s)),
    muscles: ['abdomen'],
    anchors: shOnly,
    ...onMat,
    timeline: crunchReps(
      'Piernas levantadas y brazos a los lados.',
      'Lleva las rodillas hacia el pecho.',
      'La cadera se despega del piso.',
      'Baja lento, sin impulso.',
    ),
  },
  'fx_Bent-Knee_Hip_Raise': {
    box: LYING,
    pose: (s) => tailUp(18 * s, mix(56, 128, s), mix(-46, 8, s)),
    muscles: ['abdomen'],
    anchors: shOnly,
    ...onMat,
    timeline: crunchReps(
      'Rodillas dobladas y pies en el aire.',
      'Lleva las rodillas hacia ti.',
      'La cadera se despega del piso.',
      'Baja lento, sin tocar con los pies.',
    ),
  },
  fx_Bottoms_Up: {
    box: [-86, -138, 200, 150],
    pose: (s) => tailUp(bottoms.tail(s), bottoms.thigh(s), bottoms.shin(s)),
    muscles: ['abdomen'],
    anchors: shOnly,
    hold: true,
    behind: () => mat(-80, 106),
    timeline: [
      [0.5, 0, 0, 'Piernas estiradas y brazos a los lados.'],
      [1.2, 0, 1, 'Lleva las rodillas al pecho.'],
      [1, 1, 2, 'Estira las piernas hacia el techo.'],
      [0.8, 2, 3, 'Despega la cadera con el abdomen.'],
      [0.8, 3, 2, 'Baja la cadera lento.'],
      [1, 2, 1, 'Dobla las rodillas.'],
      [1.2, 1, 0, 'Estira las piernas para volver.'],
    ],
  },
  'fx_Leg_Pull-In': {
    box: LYING,
    pose: (s) => curlUp(0, legAt(LIE_HIP, mix(8, 116, s), mix(7, 0, s)), undefined, (sh) => armAt(sh, -5)),
    muscles: ['abdomen'],
    anchors: hipOnly,
    ...onMat,
    timeline: reps(
      'Piernas estiradas, sin tocar el piso.',
      'Lleva las rodillas hacia el pecho.',
      'La espalda baja no se despega.',
      'Estira las piernas lento.',
    ),
  },
  fx_Scissor_Kick: {
    box: LYING,
    pose: (s) =>
      curlUp(0, legAt(LIE_HIP, 24 + 15 * s, 23 + 15 * s), legAt(LIE_HIP, 24 - 15 * s, 23 - 15 * s), (sh) =>
        armAt(sh, -5),
      ),
    muscles: ['abdomen'],
    anchors: hipOnly,
    hold: true,
    ...onMat,
    timeline: [
      [0.8, -1, 1, 'Sube una pierna mientras baja la otra.'],
      [0.8, 1, -1, 'Sube una pierna mientras baja la otra.'],
      [0.8, -1, 1, 'La espalda baja sigue en el piso.'],
      [0.8, 1, -1, 'Si se despega, sube más las piernas.'],
    ],
  },
  'fx_Flat_Bench_Leg_Pull-In': {
    box: [-92, -124, 188, 134],
    pose: (s) => benchLegs(mix(2, 116, s), mix(1, 0, s)),
    muscles: ['abdomen'],
    anchors: (p) => [p.hip, p.near.hand],
    behind: longBench,
    timeline: reps(
      'Piernas estiradas fuera del banco.',
      'Lleva las rodillas hacia el pecho.',
      'Sujétate de los lados.',
      'Estira lento, sin arquear la espalda.',
    ),
  },
  fx_Flat_Bench_Lying_Leg_Raise: {
    box: [-92, -152, 188, 162],
    pose: (s) => benchLegs(mix(2, 86, s), mix(0, 82, s)),
    muscles: ['abdomen'],
    anchors: (p) => [p.hip, p.near.hand],
    behind: longBench,
    timeline: reps(
      'Piernas estiradas fuera del banco.',
      'Súbelas casi rectas hacia el techo.',
      'Sujétate de los lados.',
      'Baja lento, sin arquear la espalda.',
      [0.6, 1.5, 0.4, 1.9],
    ),
  },
  fx_Seated_Leg_Tucks: {
    box: [-84, -132, 184, 142],
    pose: tuckSit,
    muscles: ['abdomen'],
    anchors: (p) => [p.hip],
    behind: () => floor(-70, 92) + bench(-72, 43, 80),
    timeline: reps(
      'En la orilla del banco, torso atrás.',
      'Acerca las rodillas y el pecho.',
      'Sujétate de los lados.',
      'Estira las piernas sin tocar el piso.',
    ),
  },
  fx_Hyperextensions_With_No_Hyperextension_Bench: {
    box: [-100, -86, 188, 96],
    pose: (s) => prone(mix(-38, 1, s), 180),
    muscles: ['lumbar', 'gluteo'],
    anchors: lieFixed,
    behind: () => floor(-92, 78) + bench(-92, 44, 94),
    top: () =>
      line(
        [
          [-66, 67],
          [-66, 45],
        ],
        'band',
        6,
      ),
    timeline: [
      [0.5, 1, 1, 'Cadera en la orilla y piernas sujetas.'],
      [1.8, 1, 0, 'Baja el torso con la espalda recta.'],
      [0.4, 0, 0, 'Usa solo el rango que controles.'],
      [1.5, 0, 1, 'Sube hasta quedar en línea.'],
    ],
  },
  fx_Flutter_Kicks: {
    box: [-104, -92, 188, 102],
    pose: (s) => prone(0, 180 - 9 * s, 180 + 9 * s, (sh) => armNear(sh, [68, 40])),
    muscles: ['gluteo', 'femoral'],
    anchors: (p) => [p.hip, p.sh],
    hold: true,
    working: (s) => (s > 0 ? 'near' : 'far'),
    behind: () => floor(-94, 76) + bench(-8, 44, 78),
    timeline: [
      [0.5, -1, 1, 'Cadera en la orilla, piernas estiradas.'],
      [0.5, 1, -1, 'Cadera en la orilla, piernas estiradas.'],
      [0.5, -1, 1, 'Sube una pierna mientras baja la otra.'],
      [0.5, 1, -1, 'Sube una pierna mientras baja la otra.'],
      [0.5, -1, 1, 'Movimientos cortos y glúteos firmes.'],
      [0.5, 1, -1, 'Movimientos cortos y glúteos firmes.'],
    ],
  },
  fx_Bench_Dips: {
    box: [-62, -134, 160, 144],
    pose: dips,
    muscles: ['triceps'],
    anchors: (p) => [p.near.hand, p.near.ank],
    behind: () => floor(-54, 90) + bench(-52, 43, 54),
    timeline: reps(
      'Manos en la orilla y cadera al frente.',
      'Baja doblando los codos hacia atrás.',
      'Hasta el ángulo recto.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.5, 0.4, 1.2],
    ),
  },
  'fx_Incline_Push-Up': {
    box: [-14, -130, 214, 142],
    pose: push2(44, 0),
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.near.hand, p.near.ank],
    behind: () => floor(-8, 194) + bench(140, 43, 50),
    timeline: pushReps(
      'Manos en un apoyo firme, cuerpo recto.',
      'Baja el pecho hacia la orilla.',
      'Más alto el apoyo, más fácil.',
    ),
  },
  'fx_Push-Ups_With_Feet_Elevated': {
    box: [-46, -92, 226, 104],
    pose: push2(0, 32),
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.near.hand, p.near.ank],
    behind: () => floor(-40, 172) + bench(-38, 31, 54),
    timeline: pushReps('Pies en un banco y manos en el piso.'),
  },
  'fx_Plyo_Push-up': {
    box: PUSH_BOX,
    pose: plyo,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.near.ank],
    hold: true,
    behind: () => floor(-8, 180),
    timeline: [
      [0.5, 0, 0, 'Cuerpo recto de cabeza a talones.'],
      [1.3, 0, 1, 'Baja el pecho casi hasta el piso.'],
      [0.55, 1, 2, 'Empuja con fuerza y despega las manos.'],
      [0.5, 2, 1, 'Cae con los codos un poco doblados.'],
      [1, 1, 0, 'Estira los brazos y repite.'],
    ],
  },
  fx_Mountain_Climbers: {
    box: PUSH_BOX,
    pose: climber,
    muscles: ['abdomen'],
    anchors: (p) => [p.near.hand, p.hip],
    hold: true,
    behind: () => floor(-8, 180),
    timeline: [
      [0.9, 1, -1, 'Lleva una rodilla hacia el pecho.'],
      [0.9, -1, 1, 'Cambia de pierna rápido.'],
      [0.9, 1, -1, 'Como si corrieras en el piso.'],
      [0.9, -1, 1, 'Como si corrieras en el piso.'],
      [0.9, 1, -1, 'Cadera baja y abdomen firme.'],
      [0.9, -1, 1, 'Cadera baja y abdomen firme.'],
    ],
  },
  'fx_Butt-Ups': {
    box: [-14, -88, 200, 98],
    pose: pike,
    muscles: ['abdomen'],
    anchors: (p) => [p.near.elb, p.near.ank],
    behind: () => mat(-6, 178),
    timeline: reps(
      'Antebrazos y puntas de pies, cuerpo recto.',
      'Sube la cadera hacia el techo.',
      'Aprieta el abdomen.',
      'Baja lento hasta quedar recto.',
    ),
  },
  'fx_Handstand_Push-Ups': {
    box: [-72, -206, 144, 214],
    pose: handstand,
    muscles: ['hombro', 'triceps'],
    anchors: (p) => [p.near.hand],
    behind: () =>
      floor(-60, 60) +
      line(
        [
          [25, 0],
          [25, 200],
        ],
        'gear',
        5,
      ),
    timeline: reps(
      'Parada de manos, talones en la pared.',
      'Baja lento hacia el piso.',
      'La cabeza casi toca. Solo si ya la dominas.',
      'Empuja hasta estirar los brazos.',
      [0.7, 1.8, 0.4, 1.4],
    ),
  },
  fx_Natural_Glute_Ham_Raise: {
    box: [-70, -138, 196, 148],
    pose: nordic,
    muscles: ['femoral'],
    anchors: (p) => [p.near.knee, p.near.ank],
    behind: () => floor(-62, 116) + mat(-56, 24),
    top: () =>
      line(
        [
          [-32, 20],
          [-32, 2],
        ],
        'band',
        6,
      ),
    timeline: reps(
      'De rodillas, con los tobillos sujetos.',
      'Baja recto lo más lento que puedas.',
      'Usa las manos si hace falta.',
      'Regresa con la fuerza de las piernas.',
      [0.7, 2.6, 0.4, 1.9],
    ),
  },
  ex_rueda: {
    box: [-62, -88, 216, 100],
    pose: rollout,
    muscles: ['abdomen'],
    anchors: (p) => [p.near.knee, p.near.ank],
    behind: () => mat(-54, 146),
    top: (p) => round(p.near.hand, 9, 'gear', 'fill-opacity=".85"') + round(p.near.hand, 3, 'steel'),
    timeline: reps(
      'De rodillas, rueda bajo los hombros.',
      'Rueda al frente con el abdomen firme.',
      'No arquees la espalda baja.',
      'Regresa jalando con el abdomen.',
      [0.6, 1.9, 0.4, 1.6],
    ),
  },
  fx_Leg_Lift: {
    box: STANDING,
    pose: legBack,
    muscles: ['gluteo'],
    anchors: (p) => [p.far.ank],
    behind: () =>
      floor(-66, 70) +
      line(
        [
          [42, 100],
          [42, 46],
        ],
        'gear',
        4.5,
      ) +
      line(
        [
          [42, 46],
          [42, 0],
        ],
        'gear',
        4.5,
      ) +
      line(
        [
          [66, 46],
          [66, 0],
        ],
        'gear',
        4.5,
      ) +
      line(
        [
          [42, 46],
          [68, 46],
        ],
        'pad',
        6,
      ),
    timeline: reps(
      'De pie, apoyado en una silla firme.',
      'Lleva una pierna hacia atrás.',
      'Aprieta el glúteo, sin arquear la espalda.',
      'Baja lento. Al terminar, cambia de pierna.',
    ),
  },
  fx_Wind_Sprints: {
    box: [-84, -224, 168, 232],
    pose: kneeHang,
    muscles: ['abdomen'],
    anchors: (p) => [p.near.hand, p.hip],
    hold: true,
    behind: () => rig,
    top: grip,
    timeline: [
      [0.5, 0, 0, 'Cuélgate con los brazos estirados.'],
      [0.8, 0, 1, 'Sube una rodilla lo más que puedas.'],
      [1.5, 1, -1, 'Bájala mientras sube la otra.'],
      [1.5, -1, 1, 'Sin balancear el cuerpo.'],
      [1.5, 1, -1, 'Sigue alternando.'],
      [0.8, -1, 0, 'Baja con control.'],
    ],
  },
  'fx_Step-up_with_Knee_Raise': {
    box: [-72, -214, 154, 222],
    pose: kneeUp,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: (p) => [p.near.ank],
    hold: true,
    steady: true,
    behind: () => floor(-60, 74) + block(2, STEP, 50, STEP),
    timeline: [
      [0.6, 0, 0, 'Apoya todo un pie en el escalón.'],
      [0.8, 0, 1, 'Sube empujando con ese pie.'],
      [0.8, 1, 2, 'Lleva la otra rodilla hacia arriba.'],
      [0.4, 2, 2, 'Torso recto.'],
      [0.9, 2, 1, 'Baja con control por el mismo camino.'],
      [0.9, 1, 0, 'Al terminar, cambia de pierna.'],
    ],
  },
  fx_Freehand_Jump_Squat: jump(
    squatJump,
    [
      [0.5, 0, 'Pies al ancho de los hombros.'],
      [1.1, 1, 'Baja con el pecho arriba.'],
      [0.55, 2, 'Salta lo más alto que puedas.'],
      [0.55, 3, 'Salta lo más alto que puedas.'],
      [0.55, 4, 'Cae suave.'],
      [0.55, 5, 'Cae con las rodillas dobladas.'],
      [0.8, 6, 'Sube y repite.'],
    ],
    ['cuadriceps', 'gluteo'],
    { box: [-84, -230, 170, 238] },
  ),
  fx_Knee_Tuck_Jump: jump(
    tuckJump,
    [
      [0.5, 0, 'Manos al frente, a la altura del pecho.'],
      [0.7, 1, 'Baja un poco.'],
      [0.5, 2, 'Salta con las rodillas hacia las manos.'],
      [0.55, 3, 'Salta con las rodillas hacia las manos.'],
      [0.55, 4, 'Estira las piernas para caer.'],
      [0.55, 5, 'Cae con las rodillas dobladas.'],
      [0.7, 6, 'Sube y repite.'],
    ],
    ['cuadriceps', 'abdomen'],
  ),
  fx_Double_Leg_Butt_Kick: jump(
    buttKick,
    [
      [0.5, 0, 'De pie, con el cuerpo suelto.'],
      [0.7, 1, 'Dobla un poco las rodillas.'],
      [0.5, 2, 'Salta y lleva los talones al glúteo.'],
      [0.55, 3, 'Salta y lleva los talones al glúteo.'],
      [0.55, 4, 'Estira las piernas para caer.'],
      [0.55, 5, 'Cae con las rodillas dobladas.'],
      [0.7, 6, 'Sube y repite.'],
    ],
    ['femoral', 'cuadriceps'],
  ),
  fx_Split_Jump: jump(
    splitJump,
    [
      [0.5, 0, 'Un pie adelante y otro atrás.'],
      [0.7, 1, 'Baja un poco.'],
      [0.5, 2, 'Salta impulsándote con los brazos.'],
      [0.55, 3, 'Salta impulsándote con los brazos.'],
      [0.55, 4, 'Cae en la misma posición.'],
      [0.55, 5, 'Cae con las rodillas dobladas.'],
      [0.6, 6, 'A la mitad, cambia de pierna.'],
    ],
    ['cuadriceps', 'gluteo'],
  ),
  fx_Standing_Long_Jump: jump(
    longJump,
    [
      [0.5, 0, 'Pies al ancho de la cadera.'],
      [0.8, 1, 'Dobla las rodillas, brazos atrás.'],
      [0.55, 2, 'Salta hacia delante con los brazos.'],
      [0.55, 3, 'Salta hacia delante con los brazos.'],
      [0.5, 4, 'Lleva los pies al frente.'],
      [0.55, 5, 'Cae con las rodillas dobladas.'],
      [0.8, 6, 'Levántate con control.'],
      [0.8, 7, 'Regresa caminando.'],
      [0.8, 8, 'Regresa caminando.'],
    ],
    ['cuadriceps', 'gluteo'],
    { box: [-74, -196, 226, 204], behind: () => floor(-62, 140) },
  ),
  ex_salto_cajon: jump(
    boxJump,
    [
      [0.5, 0, 'Párate frente a un cajón firme.'],
      [0.8, 1, 'Dobla las rodillas, brazos atrás.'],
      [0.5, 2, 'Salta hacia el cajón.'],
      [0.55, 3, 'Salta hacia el cajón.'],
      [0.55, 4, 'Cae suave con todo el pie.'],
      [0.8, 5, 'Ponte de pie arriba.'],
      [1, 6, 'Baja caminando, no saltando.'],
      [0.8, 7, 'Baja caminando, no saltando.'],
      [0.8, 8, 'Baja caminando, no saltando.'],
    ],
    ['cuadriceps', 'gluteo'],
    { box: [-70, -212, 186, 220], behind: () => floor(-60, 108) + block(40, CAJON, 56, CAJON) },
  ),
  ex_burpees: jump(
    burpee,
    [
      [0.4, 0, 'De pie, pies al ancho de los hombros.'],
      [0.9, 1, 'Agáchate y apoya las manos.'],
      [0.45, 2, 'Lleva los pies atrás.'],
      [0.45, 3, 'Lleva los pies atrás.'],
      [0.5, 3, 'Cuerpo recto, como en plancha.'],
      [0.45, 4, 'Regresa los pies a las manos.'],
      [0.45, 5, 'Regresa los pies a las manos.'],
      [0.8, 6, 'Levántate y salta.'],
      [0.55, 7, 'Salta con los brazos arriba.'],
      [0.5, 8, 'Cae suave.'],
      [0.4, 9, 'Cae con las rodillas dobladas.'],
      [0.7, 10, 'Respira y repite.'],
    ],
    ['cuadriceps', 'pecho', 'abdomen'],
    { box: [-16, -234, 196, 242], behind: () => floor(-8, 170) },
  ),
  fx_Fast_Skipping: {
    box: JUMPBOX,
    pose: skipping,
    muscles: ['pantorrilla', 'cuadriceps'],
    anchors: still,
    behind: () => floor(-66, 66),
    ...loop(0.9, [
      'Avanza con pasos saltados.',
      'Alterna las piernas, rápido.',
      'Cae en la punta de los pies.',
      'Mueve los brazos al ritmo.',
    ]),
  },
  fx_Trail_Running_Walking: {
    box: JUMPBOX,
    pose: gait(RUN),
    muscles: ['cuadriceps', 'pantorrilla'],
    anchors: still,
    behind: (_, s) => floor(-66, 66) + passing(RUN, s),
    ...loop(0.95, [
      'Pasos cortos y ligeros.',
      'Pasos cortos y ligeros.',
      'Mira unos metros adelante.',
      'Mira unos metros adelante.',
      'Baja el ritmo en las subidas.',
      'Empieza y termina caminando.',
    ]),
  },
  fx_Bicycling: {
    box: [-86, -184, 208, 194],
    pose: cycling,
    muscles: ['cuadriceps'],
    anchors: (p) => [p.hip, p.near.hand],
    ...loop(1.2, [
      'Pedal abajo: la rodilla queda casi estirada.',
      'Pedal abajo: la rodilla queda casi estirada.',
      'Empieza suave unos minutos.',
      'Usa casco y una marcha fluida.',
    ]),
    behind: (p, s) => {
      const top: Point = [54, 100],
        rear: Point = [-34, 31],
        seat: Point = [-14, 90];
      return (
        floor(-78, 116) +
        wheel(-34, s) +
        wheel(84, s) +
        line([rear, CRANK, top, seat, rear], 'gear', 4) +
        line([seat, CRANK], 'gear', 4) +
        line([top, [84, 31]], 'gear', 4) +
        line([top, [52, 112], [60, 115]], 'gear', 4) +
        line(
          [
            [-24, 92],
            [-4, 92],
          ],
          'pad',
          7,
        ) +
        line([CRANK, pedalOf(p.far.ank)], 'steel', 4)
      );
    },
    front: (p) => line([CRANK, pedalOf(p.near.ank)], 'steel', 4) + round(CRANK, 6, 'steel'),
    top: (p) => {
      const d = angle(p.hip, p.sh) + 14,
        c = move(move(p.sh, d - 8, 9), d, 13);
      return `<path d="M${move(c, d - 82, 10.5)
        .map((q, i) => (i ? -q : q).toFixed(1))
        .join(' ')}A10.5 10.5 0 0 0 ${move(c, d + 98, 10.5)
        .map((q, i) => (i ? -q : q).toFixed(1))
        .join(' ')}Z" fill="var(--anim-ball)"/>`;
    },
  },
};

const g3 = { push: V(48, 20), floor: V(24, 26), star: V(80, 8), side: V(80, 10) };
const PUSH3: TurnMove['box'] = [-44, -76, 192, 134],
  HIGH3: TurnMove['box'] = [-44, -112, 200, 158];
const pushTurn = (pose: TurnMove['pose'], start: string, o: Partial<TurnMove> = {}): TurnMove => ({
  box: PUSH3,
  view: g3.push,
  pose,
  muscles: ['pecho', 'triceps-der', 'triceps-izq'],
  anchors: handsFixed,
  ground: shadow(76, 0, 92, 40, g3.push),
  timeline: pushReps(start),
  ...o,
});
const LIE3: TurnMove['box'] = [-104, -98, 208, 130];
const lieTurn = (pose: TurnMove['pose'], timeline: Timeline, o: Partial<TurnMove> = {}): TurnMove => ({
  box: LIE3,
  view: g3.floor,
  pose,
  muscles: ['abdomen'],
  anchors: (p) => [p.pelvis],
  ground: shadow(-4, 0, 80, 34, g3.floor),
  timeline,
  ...o,
});
const lateralTimes = (start: string, go: string, hold: string, other: string, a = 1): Timeline => [
  [0.5, 0, 0, start],
  [a, 0, 1, go],
  [0.4, 1, 1, hold],
  [a * 1.7, 1, -1, other],
  [0.4, -1, -1, hold],
  [a, -1, 0, 'Regresa al centro.'],
];

export const HOME_TURN: Record<string, TurnMove> = {
  'fx_Push-Up_Wide': pushTurn((s) => push3(s, WIDE), 'Manos más abiertas que los hombros.'),
  'fx_Push-Ups_-_Close_Triceps_Position': pushTurn(
    (s) => push3(s, CLOSE, { close: true }),
    'Manos más juntas que los hombros.',
    {
      muscles: ['triceps-der', 'triceps-izq', 'pecho'],
      timeline: pushReps(
        'Manos más juntas que los hombros.',
        'Baja con los codos pegados al cuerpo.',
        'Si cuesta, apoya las rodillas.',
      ),
    },
  ),
  fx_Pushups_Close_and_Wide_Hand_Positions: pushTurn(alternatePush, 'Manos abiertas.', {
    anchors: (p) => [p.R.ank],
    hold: true,
    timeline: [
      [0.5, 0, 0, 'Manos más abiertas que los hombros.'],
      [1.4, 0, 1, 'Baja con las manos abiertas.'],
      [1.1, 1, 0, 'Empuja con el cuerpo recto.'],
      [0.9, 0, -1, 'Junta las manos.'],
      [1.4, -1, -2, 'Baja con los codos pegados.'],
      [1.1, -2, -1, 'Empuja con el cuerpo recto.'],
      [0.9, -1, 0, 'Abre las manos y sigue alternando.'],
    ],
  }),
  'fx_Incline_Push-Up_Close-Grip': pushTurn((s) => push3(s, CLOSE, { hands: 44, close: true }), 'Manos juntas.', {
    box: HIGH3,
    muscles: ['triceps-der', 'triceps-izq', 'pecho'],
    timeline: pushReps('Manos juntas en un apoyo firme.', 'Baja con los codos pegados al cuerpo.'),
    props: () => [edge(pushFrame(44, 0, CLOSE).hand[0] - 5, 44, g3.push)],
  }),
  'fx_Incline_Push-Up_Wide': pushTurn((s) => push3(s, WIDE, { hands: 44 }), 'Manos abiertas.', {
    box: HIGH3,
    timeline: pushReps('Manos bien abiertas en un apoyo firme.', 'Baja el pecho casi hasta el apoyo.'),
    props: () => [edge(pushFrame(44, 0, WIDE).hand[0] - 5, 44, g3.push)],
  }),
  fx_Push_Up_to_Side_Plank: pushTurn(turnUp, 'Lagartija con el cuerpo recto.', {
    box: [-50, -134, 200, 192],
    anchors: () => [[0, 0, 0]],
    hold: true,
    timeline: [
      [0.4, 0, 0, 'Cuerpo recto de cabeza a talones.'],
      [1.2, 0, 1, 'Haz una lagartija.'],
      [1, 1, 0, 'Empuja hasta estirar los brazos.'],
      [2.2, 0, -1, 'Gira y lleva un brazo hacia el techo.'],
      [0.5, -1, -1, 'Cuerpo recto y cadera arriba.'],
      [2, -1, 0, 'Regresa la mano al piso.'],
      [1.2, 0, 1, 'Haz otra lagartija.'],
      [1, 1, 0, 'Empuja hasta estirar los brazos.'],
      [2.2, 2, 3, 'Gira hacia el otro lado.'],
      [0.5, 3, 3, 'Cuerpo recto y cadera arriba.'],
      [2, 3, 2, 'Regresa la mano al piso.'],
    ],
  }),
  fx_Isometric_Wipers: pushTurn(wipers, 'Manos abiertas.', {
    hold: true,
    timeline: lateralTimes(
      'Manos un poco más abiertas que los hombros.',
      'Lleva el peso a un lado y baja el pecho.',
      'Cuerpo recto.',
      'Pasa al otro lado.',
      1.2,
    ),
  }),
  fx_Spider_Crawl: pushTurn(spider, 'Cuerpo recto.', {
    muscles: ['abdomen', 'costado'],
    hold: true,
    timeline: [
      [0.5, 0, 0, 'Posición de lagartija, cuerpo recto.'],
      [1.1, 0, 1, 'Lleva la rodilla por fuera, hacia el codo.'],
      [0.4, 1, 1, 'Sin levantar la cadera.'],
      [1.1, 1, 0, 'Regresa el pie.'],
      [1.1, 0, -1, 'Ahora la otra pierna.'],
      [0.4, -1, -1, 'Sin levantar la cadera.'],
      [1.1, -1, 0, 'Regresa el pie.'],
    ],
  }),
  fx_Russian_Twist: lieTurn(
    russian,
    lateralTimes(
      'Torso inclinado atrás, espalda recta.',
      'Gira el torso hacia un lado.',
      'Mueve los hombros, no solo los brazos.',
      'Gira hacia el otro lado.',
    ),
    { box: [-84, -118, 188, 146], view: V(56, 18), hold: true, ground: shadow(12, 0, 56, 34, V(56, 18)) },
  ),
  'fx_Oblique_Crunches_-_On_The_Floor': {
    box: [-150, -98, 224, 128],
    view: views.plank,
    pose: obliqueUp,
    muscles: ['flanco-der'],
    anchors: (p) => [p.pelvis],
    ground: shadow(8, 26, 34, 92, views.plank),
    timeline: crunchReps(
      'De lado, con la mano detrás de la cabeza.',
      'Sube el hombro hacia la cadera.',
      'Aprieta el costado.',
      'Baja lento. Al terminar, cambia de lado.',
    ),
  },
  fx_Elbow_to_Knee: lieTurn(
    elbowKnee,
    crunchReps(
      'Cruza un tobillo sobre la otra rodilla.',
      'Acerca el codo a la rodilla cruzada.',
      'No jales el cuello.',
      'Baja lento. Al terminar, cambia de lado.',
    ),
  ),
  'fx_Frog_Sit-Ups': lieTurn(
    frog,
    crunchReps(
      'Junta las plantas, rodillas hacia los lados.',
      'Sube los hombros con el abdomen.',
      'No jales el cuello.',
    ),
  ),
  'fx_Cross-Body_Crunch': lieTurn(crossCrunch, [
    [0.5, 0, 0, 'Rodillas dobladas, manos en la cabeza.'],
    [1.1, 0, 1, 'Acerca un codo a la rodilla contraria.'],
    [0.4, 1, 1, 'No jales el cuello.'],
    [1.2, 1, 0, 'Baja lento.'],
    [1.1, 0, -1, 'Ahora hacia el otro lado.'],
    [0.4, -1, -1, 'No jales el cuello.'],
    [1.2, -1, 0, 'Baja lento.'],
  ]),
  fx_Alternate_Heel_Touchers: lieTurn(
    heels,
    lateralTimes(
      'Despega los hombros del piso.',
      'Inclínate para tocar el talón.',
      'Los hombros no bajan.',
      'Cambia al otro lado.',
    ),
    {
      muscles: ['costado', 'abdomen'],
      hold: true,
      view: V(20, 38),
      box: [-104, -106, 208, 146],
      ground: shadow(-4, 0, 80, 40, V(20, 38)),
    },
  ),
  fx_Star_Jump: {
    box: [-104, -246, 208, 258],
    view: g3.star,
    pose: star,
    muscles: ['piernas', 'hombros'],
    anchors: () => [[0, 0, 0]],
    ground: shadow(4, 0, 30, 44, g3.star),
    hold: true,
    timeline: [
      [0.6, 0, 0, 'Rodillas dobladas y brazos al cuerpo.'],
      [0.75, 0, 1, 'Salta abriendo brazos y piernas.'],
      [0.75, 1, 2, 'Junta las piernas antes de caer.'],
      [0.6, 2, 2, 'Aterriza con las rodillas dobladas.'],
    ],
  },
  fx_Lateral_Bound: {
    box: [-104, -180, 208, 196],
    view: g3.side,
    pose: bound,
    muscles: ['piernas', 'gluteos'],
    anchors: () => [[0, 0, 0]],
    ground: shadow(0, 0, 30, 62, g3.side),
    hold: true,
    timeline: [
      [0.5, -1, -1, 'Peso en una pierna, rodilla doblada.'],
      [0.8, -1, 1, 'Empuja y salta hacia el otro lado.'],
      [0.5, 1, 1, 'Cae con la rodilla doblada.'],
      [0.8, 1, -1, 'Regresa saltando al lado contrario.'],
    ],
  },
  fx_Isometric_Chest_Squeezes: {
    box: [-58, -190, 116, 104],
    closeUp: true,
    view: V(66, 14),
    pose: squeeze,
    muscles: ['pecho'],
    anchors: feet3,
    ground: stand(V(66, 14)),
    ...held(
      'Codos doblados, manos frente al pecho.',
      'Junta las palmas y empuja.',
      'Sube la fuerza poco a poco, respirando.',
      'Relaja y repite.',
    ),
  },
};
