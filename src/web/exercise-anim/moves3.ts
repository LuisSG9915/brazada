import { BONES, mix } from './body';
import {
  add,
  armDir,
  armIk,
  cord,
  cos,
  disc,
  dumbbell3,
  hipOf,
  kettlebell3,
  legIk,
  mixVec,
  shadow,
  shoulderOf,
  sin,
  solid,
  trail3,
  unit,
  type Limbs,
  type Muscle3,
  type Piece,
  type Pose3,
  type Vec,
  type View,
} from './body3';
import type { BaseMove } from './moves';

/** Movimiento que se ve de frente o en diagonal. */
export type TurnMove = BaseMove & {
  view: View;
  pose: (s: number) => Pose3;
  muscles: Muscle3[];
  /** Los que trabajan en cada momento, si van por turnos. */
  active?: (s: number) => Muscle3[];
  /** Puntos que no deben moverse: apoyos y codos fijos. */
  anchors: (p: Pose3) => Vec[];
  props?: (p: Pose3, s: number) => Piece[];
  /** Sombra del piso, ya dibujada. */
  ground?: string;
};

export const UP: Vec = [0, 1, 0],
  RIGHT: Vec = [0, 0, 1],
  FRONT: Vec = [1, 0, 0],
  DOWN: Vec = [0, -1, 0];
export const K = { R: 1, L: -1 } as const;
type Side = 'R' | 'L';
export type Arm = { elb: Vec; hand: Vec };
export type Leg = Omit<Limbs, 'elb' | 'hand'>;
export type Frame = Pick<Pose3, 'pelvis' | 'chest' | 'right' | 'top' | 'shoulders'>;

/** Arma la postura a partir del torso y de cómo va cada pierna y cada brazo. */
export function build(
  f: Frame,
  leg: (hip: Vec, k: 1 | -1, side: Side) => Leg,
  arm: (shoulder: Vec, k: 1 | -1, side: Side) => Arm,
): Pose3 {
  const bare = f as Pose3;
  const side = (x: Side): Limbs => ({ ...leg(hipOf(bare, x), K[x], x), ...arm(shoulderOf(bare, x), K[x], x) });
  return { ...f, R: side('R'), L: side('L') };
}
export const upright = (pelvis: Vec, lean = 0): Frame => ({
  pelvis,
  chest: add(pelvis, [sin(lean), cos(lean), 0], BONES.torso),
  right: RIGHT,
  top: [sin(lean * 0.3), cos(lean * 0.3), 0],
});

/* ── De pie ── */

export const STAND = upright([0, 91.4, 0], 1);
export const standLeg = (hip: Vec, k: 1 | -1): Leg => legIk(hip, [0, 7, 11 * k], FRONT, [1, 0, 0.25 * k]);
export const standing = (arm: Parameters<typeof build>[2]) => build(STAND, standLeg, arm);
export const feet = (p: Pose3): Vec[] => [p.R.ank, p.L.ank];
/** Dirección horizontal: 0 = al frente, 90 = hacia la derecha del cuerpo. */
export const level = (deg: number): Vec => [cos(deg), 0, sin(deg)];
export const relaxed = (sh: Vec, k: 1 | -1): Arm => armDir(sh, [0.04, -1, 0.14 * k], [0.22, -1, 0.02 * k]);
export const onHip =
  (p: Frame) =>
  (sh: Vec, k: 1 | -1): Arm =>
    armIk(sh, add(p.pelvis, [3, 9, 15 * k]), [-0.5, 0, k]);
export const post = (x: number, z: number, top: number, view: View): Piece =>
  cord(
    [
      [x, 0, z],
      [x, top, z],
    ],
    view,
    'gear',
    5,
    -4,
  );

/* ── Rotaciones de hombro ── */

const ROTATION: View = { turn: 68, tilt: 26 };
/** Antebrazo a la altura del codo; 0 = al frente, positivo = hacia afuera. */
const rotate =
  (from: number, to: number) =>
  (s: number): Pose3 =>
    standing((sh, k) => (k === 1 ? armDir(sh, [0.06, -1, 0.05], level(mix(from, to, s))) : onHip(STAND)(sh, k)));
export const rotation = (from: number, to: number, anchorZ: number, timeline: BaseMove['timeline']): TurnMove => ({
  box: [-96, -176, 192, 206],
  view: ROTATION,
  pose: rotate(from, to),
  muscles: ['hombro-der'],
  timeline,
  anchors: (p) => [p.R.elb, ...feet(p)],
  ground: shadow(4, 0, 26, 32, ROTATION),
  props: (p) => {
    const a: Vec = [22, p.R.elb[1], anchorZ];
    return [post(a[0], a[2], 132, ROTATION), cord([p.R.hand, a], ROTATION, 'band', 3.2, 4)];
  },
});

/* ── Brazos al frente o abiertos, a la altura del hombro ── */

export const openArms =
  (from: number, to: number, elbow = 0) =>
  (s: number): Pose3 =>
    standing((sh, k) => {
      const deg = mix(from, to, s);
      const flip = (v: Vec): Vec => [v[0], v[1], v[2] * k];
      return armDir(sh, flip(add(level(deg + elbow), DOWN, 0.05)), flip(level(deg - elbow)));
    });
const bandTo =
  (anchor: Vec, view: View) =>
  (p: Pose3): Piece[] => [
    post(anchor[0], anchor[2], 160, view),
    cord([p.R.hand, anchor], view, 'band', 3),
    cord([p.L.hand, anchor], view, 'band', 3),
  ];

/* ── Empujes sobre la cabeza ── */

export const press =
  (start: Vec, end: Vec, frame: Frame, leg: Parameters<typeof build>[1]) =>
  (s: number): Pose3 =>
    build(frame, leg, (sh, k) => {
      const h = mixVec(start, end, s);
      return armIk(sh, [h[0], h[1], h[2] * k], [0.45, -1, 0.5 * k]);
    });
export const PRESS: BaseMove['timeline'] = [
  [0.6, 0, 0, 'Pesas a la altura de los hombros.'],
  [1.4, 0, 1, 'Empuja hasta estirar los brazos.'],
  [0.5, 1, 1, 'Abdomen firme, sin arquear la espalda.'],
  [1.7, 1, 0, 'Baja lento a los hombros.'],
];
export const bandUnderFeet =
  (view: View) =>
  (p: Pose3): Piece[] => [
    cord([p.R.hand, [-3, 1.5, 13]], view, 'band', 2.8, -12),
    cord([p.L.hand, [-3, 1.5, -13]], view, 'band', 2.8, -12),
    cord(
      [
        [-3, 1.5, 13],
        [-3, 1.5, -13],
      ],
      view,
      'band',
      2.8,
      -12,
    ),
  ];
export const SEAT: Frame = { ...upright([0, 53, 0], -6), top: UP };
export const seatLeg = (hip: Vec, k: 1 | -1): Leg => legIk(hip, [44, 7, 15 * k], [1, 1, 0], [1, 0, 0.25 * k]);

/* ── Torso inclinado ── */

/** Brazos que pasan de colgar a abrirse hacia los lados. */
export const fly =
  (frame: Frame, leg: Parameters<typeof build>[1], from: number, to: number) =>
  (s: number): Pose3 => {
    const deg = mix(from, to, s);
    const back: Vec = [-sin(8) * s, 0, 0];
    return build(frame, leg, (sh, k) =>
      armDir(
        sh,
        add([0, -cos(deg), sin(deg) * k], back),
        add([0, -cos(deg + 14 * s - 6), sin(deg + 14 * s - 6) * k], back),
      ),
    );
  };
const INCLINE_UP: Vec = [cos(42), sin(42), 0];
export const INCLINE: Frame = {
  pelvis: [-18, 66, 0],
  chest: add([-18, 66, 0], INCLINE_UP, BONES.torso),
  right: RIGHT,
  top: [cos(58), sin(58), 0],
};
export const inclineLeg = (hip: Vec, k: 1 | -1): Leg => legIk(hip, [-66, 12, 13 * k], [1, -1, 0], [0.75, -0.66, 0]);
export const inclineBench = (view: View): Piece[] => {
  const at = (h: number, w: number): Vec =>
    add(add(add(INCLINE.pelvis, INCLINE_UP, h), [sin(42), -cos(42), 0], 14), RIGHT, w);
  return [
    solid(
      [
        [at(4, 7), 3],
        [at(4, -7), 3],
        [at(46, 7), 3],
        [at(46, -7), 3],
      ],
      view,
      'pad',
      -14,
    ),
    cord([at(26, 0), [18, 1, 0]], view, 'gear', 4.5, -20),
    cord(
      [
        [-6, 1, 0],
        [36, 1, 0],
      ],
      view,
      'gear',
      4.5,
      -20,
    ),
  ];
};
const FLY: BaseMove['timeline'] = [
  [0.6, 0, 0, 'Pecho apoyado y brazos colgando.'],
  [1.4, 0, 1, 'Abre los brazos hacia los lados.'],
  [0.6, 1, 1, 'Junta los omóplatos.'],
  [1.7, 1, 0, 'Baja lento, sin impulso.'],
];

/* ── Acostado de lado ── */

/** Torso de lado, mirando a la cámara y con la cabeza a la derecha; `tilt` es la inclinación hacia la cabeza. */
export const sideways = (chest: Vec, tilt: number, head = tilt): Frame => {
  const up: Vec = [0, sin(tilt), -cos(tilt)];
  return {
    pelvis: add(chest, up, -BONES.torso),
    chest,
    right: [0, cos(tilt), sin(tilt)],
    top: [0, sin(head), -cos(head)],
  };
};
const sidePlank = (s: number): Pose3 => {
  const tilt = mix(43, 17, s),
    lean = mix(18, 0, s);
  const elbow: Vec = [0, 5, 0];
  const shoulder = add(elbow, [0, cos(lean), sin(lean)], BONES.upper);
  const f = sideways(add(shoulder, [0, cos(tilt), sin(tilt)], 17), tilt, mix(34, 17, s));
  return build(
    f,
    (hip, k) => legIk(hip, [0, 10.9 + 4.2 * k, 132.3], FRONT, [1, 0, 0]),
    (sh, k) =>
      k === 1
        ? armIk(sh, add(add(f.pelvis, f.right, 12), [2, 0, -8]), [-0.3, 1, 0])
        : { elb: elbow, hand: add(elbow, unit([0.8, 0, -0.6]), BONES.fore) },
  );
};
const SIDE_LYING = sideways([0, 64, 0], 0);
const externalRotation = (s: number): Pose3 => {
  const deg = mix(-48, 62, s);
  return build(
    SIDE_LYING,
    (hip, k) => legIk(hip, add(hip, [18, -k * 5, 78]), FRONT, [1, 0, 0.1]),
    (sh, k) =>
      k === 1 ? armDir(sh, [0.12, -0.04, 1], [cos(deg), sin(deg), 0.06]) : armIk(sh, [18, 53, -30], [1, 0, 0.2]),
  );
};

/* ── En cuatro puntos ── */

const CRAWL: Frame = { pelvis: [0, 50, 0], chest: [49.2, 58.9, 0], right: RIGHT, top: unit([1, 0.3, 0]) };
const hipCircle = (s: number): Pose3 => {
  const lift = Math.min(1, s),
    round = Math.max(0, s - 1) * 360;
  const open = 74 * lift - 20 * (1 - cos(round));
  const ahead = 30 * sin(round);
  return build(
    CRAWL,
    (hip, k) => {
      const moving = k === 1;
      const thigh: Vec = moving ? [sin(ahead) * cos(open), -cos(ahead) * cos(open), sin(open)] : DOWN;
      const knee = add(hip, unit(thigh), BONES.thigh);
      // La pierna no se estira: la espinilla sigue apuntando hacia atrás.
      return {
        knee,
        ank: add(knee, [-1, 0, 0], BONES.shin),
        toe: moving ? unit([-0.6, -0.8, 0]) : unit([-1, 0.02, 0]),
      };
    },
    (sh) => armDir(sh, DOWN),
  );
};

/* ── Piernas con liga ── */

const walk = (s: number): Pose3 => {
  const go = (from: number) => Math.max(0, Math.min(1, s - from));
  const step = 26;
  const z = { R: -11 + step * (go(0) + go(2)), L: -41 + step * (go(1) + go(3)) };
  const lift = { R: 4 * (sin(180 * go(0)) + sin(180 * go(2))), L: 4 * (sin(180 * go(1)) + sin(180 * go(3))) };
  const f = upright([-15, 72, (z.R + z.L) / 2], 22);
  return build(f, (hip, k, x) => legIk(hip, [0, 7 + lift[x], z[x]], [1, 0, 0.35 * k], [1, 0, 0.12 * k]), onHip(f));
};
const bandSquat = (s: number): Pose3 => {
  const shin = mix(2, 29, s),
    thigh = mix(5, 84, s);
  const pelvis: Vec = [
    BONES.shin * sin(shin) - BONES.thigh * sin(thigh),
    7 + BONES.shin * cos(shin) + BONES.thigh * cos(thigh) - 0.6,
    0,
  ];
  const lean = Math.asin((mix(1, 6, s) - pelvis[0]) / BONES.torso) * (180 / Math.PI);
  return build(
    upright(pelvis, lean),
    (hip, k) => legIk(hip, [0, 7, 15 * k], [1, 0, 0.42 * k], [1, 0, 0.35 * k]),
    (sh, k) => armIk(sh, add(sh, [9, 4, 5 * k]), [0.2, -1, 0.35 * k]),
  );
};
const bandCalf = (s: number): Pose3 => {
  const lift = mix(0, 32, s);
  // Punta fija y talón arriba: el tobillo gira alrededor de la punta.
  const ank: Vec = [17 - 18.4 * cos(22.4 + lift), 18.4 * sin(22.4 + lift), 0];
  const f = upright([ank[0] + 1, ank[1] + 84.4, 0], 1);
  return build(
    f,
    (hip, k) => legIk(hip, [ank[0], ank[1], 10 * k], FRONT, [cos(lift), -sin(lift), 0]),
    (sh, k) => armIk(sh, add(sh, [9, 5, 6 * k]), [0.2, -1, 0.4 * k]),
  );
};

/* ── Balón y kettlebell ── */

/** Cadera y hombros giran juntos; los pies se quedan. */
const turnFrame = (deg: number): Frame => {
  const pelvis: Vec = [0, 88, 0];
  return { pelvis, chest: add(pelvis, UP, BONES.torso), right: [sin(deg), 0, cos(deg)], top: UP };
};
const ballOf = (deg: number): Vec => [40 * cos(deg), 112, -40 * sin(deg)];
const twist = (s: number): Pose3 => {
  const f = turnFrame(58 * s),
    ball = ballOf(58 * s);
  return build(
    f,
    (hip, k) => legIk(hip, [0, 7, 15 * k], [1, 0, 0.2 * k], [1, 0, 0.25 * k]),
    (sh, k) => armIk(sh, add(ball, f.right, 10 * k), add(DOWN, f.right, 0.8 * k)),
  );
};
const BENT: Frame = {
  pelvis: [-24, 58, 0],
  chest: add([-24, 58, 0], [cos(28), sin(28), 0], BONES.torso),
  right: RIGHT,
  top: unit([1, 0.55, 0]),
};
/** Recorrido en ocho: pasa entre las piernas hacia atrás y rodea cada una por fuera. */
const eight = (s: number): Vec => [6 - 15 * sin(720 * s), 39, 39 * sin(360 * s)];
const figureEight = (s: number): Pose3 => {
  const at = eight(s);
  return build(
    BENT,
    (hip, k) => legIk(hip, [0, 7, 27 * k], [1, 0, 0.4 * k], [1, 0, 0.45 * k]),
    (sh, k) => {
      // La mano libre espera entre las piernas para recibir la pesa.
      const holding = Math.max(0, Math.min(1, (at[2] * k + 4) / 12));
      return armIk(sh, mixVec([10, 42, 5 * k], at, holding), [-0.5, 0.2, k]);
    },
  );
};

/* ── Cardio ── */

/** Una vuelta de cuerda por unidad de `s`; pasa bajo los pies en la mitad. */
const airborne = (s: number): number => Math.max(0, cos(360 * ((s % 1) - 0.5) * 1.3));
const ropeJump = (s: number): Pose3 => {
  const up = airborne(s);
  // Cae en la punta con las rodillas un poco dobladas.
  const f = upright([-2, 89 + 10 * up, 0], 3);
  return build(
    f,
    (hip, k) => legIk(hip, [0, 12 + 9 * up, 8 * k], FRONT, unit([1, -0.35 - 0.7 * up, 0.12 * k])),
    (sh, k) => armIk(sh, [17 + 3 * sin(360 * s), f.pelvis[1] + 8 + 3 * cos(360 * s), 37 * k], [-0.8, -0.4, 0.3 * k]),
  );
};
const ropeOf = (p: Pose3, s: number): Vec[] => {
  const turn = 90 - 360 * s,
    reach = p.R.hand[1] - 1.5;
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24,
      out = reach * sin(180 * t) ** 0.55;
    return add(mixVec(p.R.hand, p.L.hand, t), [cos(turn), sin(turn), 0], out);
  });
};
const airBike = (s: number): Pose3 => {
  const up: Vec = [-cos(30), sin(30), 0],
    front: Vec = [sin(30), cos(30), 0];
  const pelvis: Vec = [0, 11, 0],
    twistBy = 36 * s;
  const shoulders: Vec = add([0, 0, cos(twistBy)], front, -sin(twistBy));
  const f: Frame = { pelvis, chest: add(pelvis, up, BONES.torso), right: RIGHT, top: unit([-0.7, 0.72, 0]), shoulders };
  const ear = add(add(f.chest, up, 9), f.top, 9);
  return build(
    f,
    (hip, k) => {
      const bent = (1 + s * k) / 2,
        thigh = mix(17, 112, bent),
        shin = mix(13, -4, bent);
      const knee = add(hip, [cos(thigh), sin(thigh), 0], BONES.thigh);
      return { knee, ank: add(knee, [cos(shin), sin(shin), 0], BONES.shin), toe: [-sin(shin), cos(shin), 0] };
    },
    (sh, k) => armIk(sh, add(ear, shoulders, 10 * k), add(add([0, 0, 0], shoulders, k), [0.75, 0.35, 0], 0.9)),
  );
};

/* ── Encuadres ── */

export const TALL: BaseMove['box'] = [-92, -176, 184, 192];
const OVERHEAD: BaseMove['box'] = [-96, -222, 192, 236];
export const V = (turn: number, tilt: number): View => ({ turn, tilt });
export const views = {
  pull: V(62, 16),
  back: V(-68, 16),
  cross: V(62, 14),
  face: V(42, 12),
  pallof: V(40, 16),
  press: V(64, 8),
  seat: V(52, 10),
  plank: V(90, 12),
  lying: V(74, 14),
  birds: V(58, 14),
  incline: V(52, 12),
  walk: V(84, 8),
  twist: V(68, 20),
  rope: V(64, 8),
  bike: V(24, 24),
  eight: V(72, 22),
  squat: V(64, 10),
  calf: V(48, 10),
  crawl: V(-56, 16),
};
const PULLEY: Vec = [92, 158, 0],
  CABLE: Vec = [14, 128, 88];

export const FIRST_TURNS: Record<string, TurnMove> = {
  ex_rot_externa: rotation(-58, 48, -74, [
    [0.6, 0, 0, 'Codo pegado al costado, en ángulo recto.'],
    [1.4, 0, 1, 'Gira el antebrazo hacia afuera.'],
    [0.5, 1, 1, 'El codo no se despega del cuerpo.'],
    [1.7, 1, 0, 'Regresa lento. A la mitad, cambia de brazo.'],
  ]),
  fx_Internal_Rotation_with_Band: rotation(46, -58, 74, [
    [0.6, 0, 0, 'Codo pegado al costado, en ángulo recto.'],
    [1.4, 0, 1, 'Gira el antebrazo hacia el abdomen.'],
    [0.5, 1, 1, 'El codo no se mueve de su lugar.'],
    [1.7, 1, 0, 'Regresa lento, sin soltar la tensión.'],
  ]),
  fx_Band_Pull_Apart: {
    box: TALL,
    view: views.pull,
    pose: openArms(2, 84),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(4, 0, 26, 32, views.pull),
    timeline: [
      [0.6, 0, 0, 'Liga frente al pecho, brazos estirados.'],
      [1.4, 0, 1, 'Abre los brazos hacia los lados.'],
      [0.6, 1, 1, 'La liga toca el pecho y juntas los omóplatos.'],
      [1.7, 1, 0, 'Regresa lento, sin soltar la tensión.'],
    ],
    // Al abrir, la liga rodea el pecho en lugar de atravesarlo.
    props: (p) => {
      const chest = Math.max(12, p.R.hand[0]),
        y = p.R.hand[1];
      return [cord([p.R.hand, [chest, y, 11], [chest, y, -11], p.L.hand], views.pull, 'band', 3.2, 12)];
    },
  },
  ex_plancha_lateral: {
    box: [-154, -86, 204, 104],
    view: views.plank,
    pose: sidePlank,
    muscles: ['costado'],
    anchors: (p) => [p.L.elb, p.L.hand, p.L.ank],
    hold: true,
    steadyAt: 3,
    ground: shadow(2, 52, 26, 92, views.plank),
    timeline: [
      [0.8, 0, 0, 'Codo debajo del hombro y piernas estiradas.'],
      [1.3, 0, 1, 'Sube la cadera hasta quedar recto.'],
      [3.2, 1, 1, 'Aguanta en línea de cabeza a pies.'],
      [1.3, 1, 0, 'Baja. Al terminar, cambia de lado.'],
    ],
  },
  fx_Monster_Walk: {
    box: [-86, -152, 172, 166],
    view: views.walk,
    pose: walk,
    muscles: ['gluteos'],
    anchors: () => [[0, 0, 0]],
    hold: true,
    ground: shadow(4, 0, 24, 62, views.walk),
    timeline: [
      [0.5, 0, 0, 'Media sentadilla, con la liga tensa.'],
      [0.7, 0, 1, 'Da un paso corto hacia un lado.'],
      [0.7, 1, 2, 'Acerca el otro pie sin aflojar la liga.'],
      [0.7, 2, 3, 'Da otro paso, sin subir la cadera.'],
      [0.7, 3, 4, 'Acerca el otro pie sin aflojar la liga.'],
      [0.5, 4, 4, 'Ahora regresa hacia el otro lado.'],
      [0.7, 4, 3, 'Da un paso corto hacia el otro lado.'],
      [0.7, 3, 2, 'Acerca el otro pie sin aflojar la liga.'],
      [0.7, 2, 1, 'Da otro paso, sin subir la cadera.'],
      [0.7, 1, 0, 'Acerca el otro pie sin aflojar la liga.'],
    ],
    props: (p) => {
      const at = (x: Side, out: number): Vec =>
        add(add(mixVec(hipOf(p, x), p[x].knee, 0.84), [5, 1, 0]), RIGHT, out * K[x]);
      return [cord([at('R', 7), at('R', 0), at('L', 0), at('L', 7)], views.walk, 'band', 4, 14)];
    },
  },
  ex_pajaros: {
    box: [-92, -122, 184, 138],
    view: views.birds,
    pose: fly(
      {
        pelvis: [-20, 53, 0],
        chest: add([-20, 53, 0], [cos(20), sin(20), 0], BONES.torso),
        right: RIGHT,
        top: unit([1, 0.75, 0]),
      },
      (hip, k) => legIk(hip, [20, 7, 10 * k], [1, 1, 0], [1, 0, 0.1 * k]),
      7,
      84,
    ),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(6, 0, 42, 36, views.birds),
    timeline: [
      [0.6, 0, 0, 'Sentado, torso inclinado y brazos colgando.'],
      [1.4, 0, 1, 'Abre los brazos hacia los lados.'],
      [0.6, 1, 1, 'Junta los omóplatos.'],
      [1.7, 1, 0, 'Baja lento, sin mover el torso.'],
    ],
    props: (p) => [
      solid(
        [
          [[-52, 40, 9], 3],
          [[-52, 40, -9], 3],
          [[-14, 40, 9], 3],
          [[-14, 40, -9], 3],
        ],
        views.birds,
        'pad',
        -16,
      ),
      cord(
        [
          [-48, 37, 0],
          [-48, 1, 0],
        ],
        views.birds,
        'gear',
        4.5,
        -20,
      ),
      cord(
        [
          [-20, 37, 0],
          [-20, 1, 0],
        ],
        views.birds,
        'gear',
        4.5,
        -20,
      ),
      dumbbell3(p.R.hand, FRONT, views.birds),
      dumbbell3(p.L.hand, FRONT, views.birds),
    ],
  },
  fx_Reverse_Flyes: {
    box: [-92, -134, 184, 150],
    view: views.incline,
    pose: fly(INCLINE, inclineLeg, 6, 82),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(-6, 0, 58, 34, views.incline),
    timeline: FLY,
    props: (p) => [
      ...inclineBench(views.incline),
      dumbbell3(p.R.hand, FRONT, views.incline),
      dumbbell3(p.L.hand, FRONT, views.incline),
    ],
  },
  fx_Reverse_Flyes_With_External_Rotation: {
    box: [-92, -134, 184, 150],
    view: views.incline,
    pose: fly(INCLINE, inclineLeg, 6, 82),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(-6, 0, 58, 34, views.incline),
    timeline: [
      [0.6, 0, 0, 'Brazos colgando, con las palmas hacia abajo.'],
      [1.5, 0, 1, 'Abre los brazos y gira los pulgares al techo.'],
      [0.6, 1, 1, 'Pulgares arriba y omóplatos juntos.'],
      [1.8, 1, 0, 'Baja lento girando de regreso.'],
    ],
    // La mancuerna gira: de atravesada a apuntar hacia arriba.
    props: (p, s) => [
      ...inclineBench(views.incline),
      ...(['R', 'L'] as const).map((x) =>
        dumbbell3(p[x].hand, unit([0.35 * s, 0.94 * s, (1 - s) * K[x]]), views.incline),
      ),
    ],
  },
  'fx_Back_Flyes_-_With_Bands': {
    box: [-92, -188, 184, 204],
    view: views.back,
    pose: openArms(0, 80),
    muscles: ['hombros', 'espalda'],
    anchors: feet,
    ground: shadow(4, 0, 26, 32, views.back),
    timeline: [
      [0.6, 0, 0, 'Brazos al frente, con la liga tensa.'],
      [1.4, 0, 1, 'Abre los brazos hacia los lados.'],
      [0.6, 1, 1, 'Junta los omóplatos.'],
      [1.7, 1, 0, 'Regresa lento.'],
    ],
    props: bandTo([96, 140, 0], views.back),
  },
  'fx_Cross_Over_-_With_Bands': {
    box: TALL,
    view: views.cross,
    pose: openArms(80, -14, 8),
    muscles: ['pecho'],
    anchors: feet,
    ground: shadow(4, 0, 26, 32, views.cross),
    timeline: [
      [0.6, 0, 0, 'De espaldas al anclaje, brazos abiertos.'],
      [1.4, 0, 1, 'Junta las manos frente al pecho.'],
      [0.6, 1, 1, 'Aprieta el pecho.'],
      [1.7, 1, 0, 'Abre lento, sin soltar la tensión.'],
    ],
    // La liga rodea el brazo por fuera en lugar de atravesar el torso.
    props: (p) => {
      const anchor: Vec = [-84, 140, 0];
      return [
        post(anchor[0], anchor[2], 160, views.cross),
        ...(['R', 'L'] as const).map((x) => {
          const h = p[x].hand,
            u = h[0] / (h[0] - anchor[0]);
          const out = Math.max(26, Math.abs(mix(h[2], anchor[2], u)));
          return cord(
            h[0] > 1 ? [h, [0, mix(h[1], anchor[1], u), out * K[x]], anchor] : [h, anchor],
            views.cross,
            'band',
            3,
          );
        }),
      ];
    },
  },
  ex_face_pull: {
    box: [-84, -182, 184, 198],
    view: views.face,
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(4, 0, 26, 32, views.face),
    pose: (s) =>
      standing((sh, k) => {
        const h = mixVec([54, 152, 4], [15, 156, 25], s);
        return armIk(sh, [h[0], h[1], h[2] * k], [-0.2, mix(-0.3, 0.5, s), k]);
      }),
    timeline: [
      [0.6, 0, 0, 'Brazos al frente, con la cuerda en las manos.'],
      [1.4, 0, 1, 'Jala hacia la frente y separa las manos.'],
      [0.8, 1, 1, 'Codos altos y omóplatos juntos.'],
      [1.7, 1, 0, 'Regresa lento.'],
    ],
    props: (p) => {
      const knot: Vec = [Math.min(PULLEY[0] - 6, p.R.hand[0] + 14), 156, 0];
      return [
        post(PULLEY[0], 0, 176, views.face),
        cord([PULLEY, knot], views.face, 'steel', 1.6, 6),
        cord([p.R.hand, knot, p.L.hand], views.face, 'band', 3, 8),
      ];
    },
  },
  ex_pallof: {
    box: [-96, -176, 192, 206],
    view: views.pallof,
    muscles: ['abdomen'],
    anchors: feet,
    ground: shadow(4, 0, 26, 32, views.pallof),
    pose: (s) => standing((sh, k) => armIk(sh, [mix(17, 51, s), 128, 1.6 * k], [0, -0.7, k])),
    timeline: [
      [0.6, 0, 0, 'De lado a la polea, manos frente al pecho.'],
      [1.4, 0, 1, 'Estira los brazos al frente.'],
      [1, 1, 1, 'No dejes que el cable te gire.'],
      [1.5, 1, 0, 'Regresa lento. Al terminar, cambia de lado.'],
    ],
    props: (p) => [post(CABLE[0], CABLE[2], 152, views.pallof), cord([p.R.hand, CABLE], views.pallof, 'steel', 1.6, 4)],
  },
  ex_press_militar: {
    box: OVERHEAD,
    view: views.press,
    pose: press([15, 137, 25], [3, 195, 24], STAND, standLeg),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(4, 0, 26, 34, views.press),
    timeline: [
      [0.6, 0, 0, 'Barra a la altura de los hombros.'],
      [1.4, 0, 1, 'Empuja hasta estirar los brazos.'],
      [0.5, 1, 1, 'Abdomen y glúteos firmes.'],
      [1.7, 1, 0, 'Baja con control, sin arquear la espalda.'],
    ],
    props: (p) => {
      const [x, y] = p.R.hand;
      return [
        cord(
          [
            [x, y, 64],
            [x, y, -64],
          ],
          views.press,
          'steel',
          3,
          7,
        ),
        disc([x, y, 54], views.press),
        disc([x, y, -54], views.press),
      ];
    },
  },
  fx_Dumbbell_Shoulder_Press: {
    box: [-86, -188, 184, 204],
    view: views.seat,
    pose: press([2, 107, 34], [2, 157, 24], SEAT, seatLeg),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(16, 0, 44, 34, views.seat),
    timeline: PRESS,
    props: (p) => [
      solid(
        [
          [[-14, 42, 9], 3],
          [[-14, 42, -9], 3],
          [[24, 42, 9], 3],
          [[24, 42, -9], 3],
        ],
        views.seat,
        'pad',
        -12,
      ),
      solid(
        [
          [[-16, 48, 9], 3],
          [[-16, 48, -9], 3],
          [[-22, 98, 9], 3],
          [[-22, 98, -9], 3],
        ],
        views.seat,
        'pad',
        -26,
      ),
      cord(
        [
          [2, 39, 0],
          [2, 1, 0],
        ],
        views.seat,
        'gear',
        5,
        -24,
      ),
      cord(
        [
          [-18, 1, 0],
          [24, 1, 0],
        ],
        views.seat,
        'gear',
        5,
        -24,
      ),
      dumbbell3(p.R.hand, RIGHT, views.seat),
      dumbbell3(p.L.hand, RIGHT, views.seat),
    ],
  },
  'fx_Shoulder_Press_-_With_Bands': {
    box: OVERHEAD,
    view: views.press,
    pose: press([5, 146, 30], [3, 195, 19], STAND, standLeg),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(4, 0, 26, 34, views.press),
    timeline: [
      [0.6, 0, 0, 'Pisa la liga, manos junto a los hombros.'],
      [1.4, 0, 1, 'Empuja hasta estirar los brazos.'],
      [0.5, 1, 1, 'Abdomen firme, sin arquear la espalda.'],
      [1.7, 1, 0, 'Baja lento a los hombros.'],
    ],
    props: bandUnderFeet(views.press),
  },
  'fx_Two-Arm_Kettlebell_Military_Press': {
    box: OVERHEAD,
    view: views.press,
    pose: press([7, 143, 27], [2, 195, 19], STAND, standLeg),
    muscles: ['hombros'],
    anchors: feet,
    ground: shadow(4, 0, 26, 34, views.press),
    timeline: PRESS,
    props: (p) => (['R', 'L'] as const).map((x) => kettlebell3(p[x].hand, [-8, -9, 11 * K[x]], views.press)),
  },
  'fx_Squats_-_With_Bands': {
    box: TALL,
    view: views.squat,
    pose: bandSquat,
    muscles: ['piernas'],
    anchors: feet,
    ground: shadow(4, 0, 32, 36, views.squat),
    timeline: [
      [0.6, 0, 0, 'Pisa la liga y lleva las manos a los hombros.'],
      [1.8, 0, 1, 'Baja la cadera, con las rodillas hacia afuera.'],
      [0.6, 1, 1, 'Pecho arriba y talones apoyados.'],
      [1.4, 1, 0, 'Sube empujando el piso con los talones.'],
    ],
    props: (p) => [
      cord([p.R.hand, [0, 1.5, 17]], views.squat, 'band', 2.8, 6),
      cord([p.L.hand, [0, 1.5, -17]], views.squat, 'band', 2.8, -14),
    ],
  },
  'fx_Calf_Raises_-_With_Bands': {
    box: [-92, -188, 184, 204],
    view: views.calf,
    pose: bandCalf,
    muscles: ['pantorrillas'],
    ground: shadow(6, 0, 26, 32, views.calf),
    // La punta del pie: el tobillo gira a su alrededor.
    anchors: (p) => [add(add(p.R.ank, p.R.toe, 17), unit([p.R.toe[1], -p.R.toe[0], 0]), 7)],
    timeline: [
      [0.6, 0, 0, 'Pisa la liga con las puntas de los pies.'],
      [1.2, 0, 1, 'Sube los talones lo más alto que puedas.'],
      [1, 1, 1, 'Aguanta un segundo arriba.'],
      [1.6, 1, 0, 'Baja lento.'],
    ],
    props: (p) => [
      cord([p.R.hand, [12, 1.5, 12]], views.calf, 'band', 2.8, 6),
      cord([p.L.hand, [12, 1.5, -12]], views.calf, 'band', 2.8, -14),
    ],
  },
  fx_External_Rotation: {
    box: [-150, -122, 214, 138],
    view: views.lying,
    pose: externalRotation,
    muscles: ['hombro-der'],
    anchors: (p) => [p.R.elb, p.pelvis, p.R.ank],
    ground: shadow(0, 40, 28, 90, views.lying),
    timeline: [
      [0.6, 0, 0, 'De lado, codo en ángulo recto sobre el costado.'],
      [1.4, 0, 1, 'Gira el antebrazo hacia el techo.'],
      [0.6, 1, 1, 'El codo sigue pegado al cuerpo.'],
      [1.7, 1, 0, 'Baja lento. Al terminar, cambia de lado.'],
    ],
    props: (p) => [
      solid(
        [
          [[-12, 34, -34], 3],
          [[14, 34, -34], 3],
          [[-12, 34, 128], 3],
          [[14, 34, 128], 3],
        ],
        views.lying,
        'pad',
        -60,
      ),
      cord(
        [
          [0, 31, -22],
          [0, 1, -22],
        ],
        views.lying,
        'gear',
        5,
        -70,
      ),
      cord(
        [
          [0, 31, 116],
          [0, 1, 116],
        ],
        views.lying,
        'gear',
        5,
        -70,
      ),
      dumbbell3(p.R.hand, RIGHT, views.lying),
    ],
  },
  fx_Medicine_Ball_Full_Twist: {
    box: TALL,
    view: views.twist,
    pose: twist,
    muscles: ['abdomen'],
    anchors: feet,
    ground: shadow(4, 0, 28, 36, views.twist),
    hold: true,
    timeline: [
      [0.5, 0, 0, 'De pie, con el balón frente al abdomen.'],
      [1.2, 0, 1, 'Gira cadera y hombros hacia un lado.'],
      [0.4, 1, 1, 'Pásale el balón a tu compañero.'],
      [1.8, 1, -1, 'Recíbelo por el otro lado.'],
      [0.4, -1, -1, 'Sin compañero, gira de lado a lado.'],
      [1.2, -1, 0, 'Regresa al centro.'],
    ],
    props: (_, s) => [solid([[ballOf(58 * s), 12]], views.twist, 'ball', 4)],
  },
  fx_Kettlebell_Figure_8: {
    box: [-92, -128, 184, 150],
    view: views.eight,
    pose: figureEight,
    muscles: ['piernas'],
    anchors: feet,
    ground: shadow(4, 0, 40, 54, views.eight),
    hold: true,
    timeline: [
      [2, 0, 0.5, 'Pasa la pesa entre las piernas y rodea una.'],
      [2, 0.5, 1, 'Cambia de mano y rodea la otra.'],
      [2, 0, 0.5, 'Espalda recta y mirada al frente.'],
      [2, 0.5, 1, 'Dibuja un ocho, sin subir el torso.'],
    ],
    props: (_, s) => [
      kettlebell3(eight(s), [0, -13, 0], views.eight),
      trail3(
        Array.from({ length: 41 }, (_v, i) => add(eight(i / 40), DOWN, 13)),
        views.eight,
      ),
    ],
  },
  fx_Rope_Jumping: {
    box: [-100, -208, 200, 226],
    view: views.rope,
    pose: ropeJump,
    muscles: ['pantorrillas'],
    anchors: () => [[0, 0, 0]],
    ground: shadow(4, 0, 26, 32, views.rope),
    hold: true,
    steady: true,
    timeline: [
      [0.7, 0, 1, 'Codos pegados y giro con las muñecas.'],
      [0.7, 0, 1, 'Codos pegados y giro con las muñecas.'],
      [0.7, 0, 1, 'Codos pegados y giro con las muñecas.'],
      [0.7, 0, 1, 'Saltos bajos: cae en la punta de los pies.'],
      [0.7, 0, 1, 'Saltos bajos: cae en la punta de los pies.'],
      [0.7, 0, 1, 'Saltos bajos: cae en la punta de los pies.'],
    ],
    props: (p, s) => [cord(ropeOf(p, s), views.rope, 'band', 2.6)],
  },
  fx_Air_Bike: {
    box: [-104, -98, 208, 122],
    view: views.bike,
    pose: airBike,
    muscles: ['abdomen'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(-4, 0, 84, 30, views.bike),
    hold: true,
    timeline: [
      [0.4, 0, 0, 'Hombros despegados y rodillas arriba.'],
      [0.8, 0, 1, 'Acerca un codo a la rodilla contraria.'],
      [0.4, 1, 1, 'La otra pierna se estira.'],
      [1.3, 1, -1, 'Cambia de lado con ritmo lento.'],
      [0.4, -1, -1, 'No jales el cuello.'],
      [1.3, -1, 1, 'Cambia de lado con ritmo lento.'],
      [0.4, 1, 1, 'La otra pierna se estira.'],
      [0.8, 1, 0, 'Regresa al centro.'],
    ],
  },
  fx_Hip_Circles_prone: {
    box: [-84, -106, 184, 126],
    view: views.crawl,
    pose: hipCircle,
    muscles: ['gluteo-der'],
    anchors: (p) => [p.pelvis, p.chest, p.L.knee, p.R.hand],
    ground: shadow(14, 0, 66, 34, views.crawl),
    hold: true,
    timeline: [
      [0.6, 0, 0, 'En cuatro puntos, con la espalda recta.'],
      [1, 0, 1, 'Levanta la rodilla hacia el lado.'],
      [2.4, 1, 2, 'Dibuja un círculo grande con la rodilla.'],
      [2.4, 2, 3, 'La espalda no se mueve.'],
      [1, 1, 0, 'Baja. A la mitad, cambia de pierna.'],
    ],
    props: () => [
      trail3(
        Array.from({ length: 25 }, (_, i) => hipCircle(1 + i / 24).R.knee),
        views.crawl,
      ),
    ],
  },
};
