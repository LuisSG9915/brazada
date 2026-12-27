import { BONES, angle, armAt, armTo, legTo, mix, mixPoint, move, type Point, type Pose } from './body';
import {
  add,
  armDir,
  armIk,
  cord,
  cos,
  disc,
  kettlebell3,
  shadow,
  sin,
  solid,
  unit,
  type Piece,
  type Pose3,
  type Vec,
} from './body3';
import { DUMBBELL_SIDE, frontRaise, raised, shrug, standCurl, trapMark } from './dumbbells';
import {
  WIDEBOX,
  armOnPad,
  asCable,
  chair,
  column,
  floorPull,
  g,
  inclinePad,
  pushFrom,
  reaching,
  seat3,
  stride3,
  sweep,
  twin,
} from './gym';
import { keyed, legBack } from './home';
import {
  FIRST_MOVES,
  STANDING,
  TOES,
  backBar,
  both,
  deadlift,
  feet,
  floor,
  hinge,
  line,
  lunge,
  mat,
  plate,
  pulldown,
  pushdown,
  squat,
  squatWith,
  type Move,
} from './moves';
import { MORE_MOVES, inclinePress, kettle, overheadTriceps, reps, round, seatedRow } from './moves-more';
import {
  RIGHT,
  SEAT,
  STAND,
  TALL,
  UP,
  V,
  bandUnderFeet,
  build,
  feet as feet3,
  onHip,
  press,
  rotation,
  seatLeg,
  standLeg,
  standing,
  views,
  type Frame,
  type TurnMove,
} from './moves3';
import { arm3, armNear, leg3 } from './stretches';

/** Poleas, barra, kettlebell y ligas. */

/* ── Poleas, de perfil ── */

const cable = (from: Point, to: Point) => line([from, to], 'steel', 1.5);
/** Columna con la polea a la altura `y`, del lado de quien jala. */
const tower = (x: number, y: number) =>
  column(x, Math.max(y + 10, 120)) +
  line(
    [
      [x, y],
      [x - 9 * Math.sign(x), y],
    ],
    'gear',
    5,
  ) +
  round([x - 9 * Math.sign(x), y], 5, 'steel');
const wheelAt = (x: number, y: number): Point => [x - 9 * Math.sign(x), y];
const grab = (p: Pose) => round(p.near.hand, 3.4, 'steel');
/** La mano libre descansa en la cintura. */
const oneHand =
  (pose: (s: number) => Pose) =>
  (s: number): Pose => {
    const p = pose(s);
    return { ...p, far: { ...p.far, ...armTo(p.sh, [p.hip[0] + 6, p.hip[1] + 8]) } };
  };
const onThigh =
  (pose: (s: number) => Pose, at: Point) =>
  (s: number): Pose => {
    const p = pose(s);
    return { ...p, far: { ...p.far, ...armNear(p.sh, at) } };
  };

const KNEES = (() => {
  const knee: Point = [0, 7];
  return { hip: move(knee, 108, BONES.thigh), leg: { knee, ank: [-BONES.shin, 7] as Point, foot: 90 } };
})();
const cableCrunch = (s: number): Pose => {
  const d = mix(80, 14, s),
    sh = move(KNEES.hip, d, BONES.torso);
  return {
    hip: KNEES.hip,
    sh,
    head: mix(-6, -20, s),
    arch: 1 + 6 * s,
    ...both({ ...KNEES.leg, ...armTo(sh, move(move(sh, d - 8 * s, 14), d - 90, 14)) }),
  };
};
const kneelRow = (s: number): Pose => {
  const sh = move(KNEES.hip, mix(80, 88, s), BONES.torso);
  return {
    hip: KNEES.hip,
    sh,
    head: 6,
    ...both({ ...KNEES.leg, ...armNear(sh, mixPoint([sh[0] + 40, sh[1] + 38], [sh[0] + 17, sh[1] - 10], s)) }),
  };
};
const pullThrough = (s: number): Pose => {
  const p = hinge(62, 34)(s);
  return {
    ...p,
    ...{
      near: { ...p.near, ...armNear(p.sh, mixPoint([9, 87], [-15, 58], s)) },
      far: { ...p.far, ...armNear(p.sh, mixPoint([9, 87], [-15, 58], s)) },
    },
  };
};
const curlTimes = (start: string, end = 'Baja lento.') =>
  reps(start, 'Sube sin mover los codos.', 'Aprieta el bíceps.', end, [0.6, 1.2, 0.4, 1.6]);
const pushTimes = (start: string, hold = 'Los codos no se mueven.', end = 'Sube lento.') =>
  reps(start, 'Estira los brazos hacia abajo.', hold, end, [0.6, 1.2, 0.6, 1.5]);
const lowCurl: Partial<Move> & Pick<Move, 'behind'> = {
  behind: (p) => floor(-60, 74) + tower(64, 14) + cable(wheelAt(64, 14), p.near.hand),
};
const PULLBOX: Move['box'] = [-72, -196, 160, 204];

/* ── Barra ── */

const barTriceps = (() => {
  const top = move(TOES, 57, BONES.shin + BONES.thigh + BONES.torso),
    bar = move(top, -12, 55.6);
  return {
    bar,
    pose: (s: number): Pose => {
      const d = mix(57, 45, s),
        hip = move(TOES, d, BONES.shin + BONES.thigh),
        sh = move(hip, d, BONES.torso);
      return {
        hip,
        sh,
        head: mix(0, -8, s),
        ...both({ knee: move(TOES, d, BONES.shin), ank: TOES, foot: d - 180 + 20, ...armNear(sh, bar) }),
      };
    },
  };
})();
const barLunge = (s: number): Pose => {
  const p = lunge(s),
    a = armTo(p.sh, backBar(p), true);
  return { ...p, near: { ...p.near, ...a }, far: { ...p.far, ...a } };
};
const barShrug = (s: number): Pose => {
  const p = shrug(s),
    a = armAt(p.armRoot!, -81);
  return { ...p, near: { ...p.near, ...a }, far: { ...p.far, ...a } };
};
const frontSquat = squatWith(9, (b) => armAt(b.sh, -4, 163));

/* ── Kettlebell ── */

/** La pesa sigue la dirección del brazo. */
const swung = (p: Pose) => {
  const h = p.near.hand;
  return `<g transform="rotate(${(-90 - angle(p.sh, h)).toFixed(1)} ${h[0].toFixed(1)} ${(-h[1]).toFixed(1)})">${kettle(h)}</g>`;
};
const swing = (s: number): Pose => {
  const hip = mixPoint([-27, 77], [1, 91], s),
    sh = move(hip, mix(36, 90, s), BONES.torso);
  const leg = legTo(hip, [0, 7]),
    a = mix(-117, -8, s),
    b = mix(-120, -70, s);
  return {
    hip,
    sh,
    head: mix(18, 0, s),
    near: { ...leg, ...armAt(sh, a - 1, a + 2) },
    far: { ...leg, ...armAt(sh, b, b + 14) },
  };
};
const getUpKeys = keyed([
  { hip: [0, 11], lean: 180, a: [[36, 7], -90], b: [[84, 10], -4], arm: [90, 90], arm2: [-5, -5], head: 0 },
  { hip: [0, 11], lean: 108, a: [[36, 7], -90], b: [[84, 10], -4], arm: [90, 90], arm2: [-101, -93], head: 16 },
  { hip: [15, 34], lean: 74, a: [[36, 7], -90], b: [[34, 7], -90], arm: [89, 90], arm2: [-100, -84], head: 26 },
  { hip: [13, 52], lean: 64, a: [[36, 7], -90], b: [[36, 7], -90], arm: [88, 90], arm2: [-70, -30], head: 26 },
  { hip: [37, 91], lean: 90, a: [[36, 7], -90], b: [[36, 7], -90], arm: [89, 90], arm2: [-92, -84], head: 18 },
]);
/** Mientras se sienta, la mano libre va apoyada en el piso. */
const getUp = (s: number): Pose => {
  const p = getUpKeys(s);
  return s < 1
    ? { ...p, far: { ...p.far, ...armNear(p.sh, [mix(5.8, -19.6, s) + 9 * sin(180 * s), mix(6, 3.6, s)]) } }
    : p;
};
const thruster = (s: number): Pose => {
  const down = Math.max(0, s),
    up = Math.max(0, -s);
  return squatWith(8, (b) => armNear(b.sh, mixPoint([b.sh[0] + 15, b.sh[1] + 4], [b.sh[0] + 3, b.sh[1] + 55.6], up)))(
    down,
  );
};

const pull = FIRST_MOVES.ex_jalon_pecho!,
  push = FIRST_MOVES.ex_ext_triceps!,
  row = MORE_MOVES.ex_remo_sentado!,
  bent = FIRST_MOVES.ex_remo_barra!,
  flat = FIRST_MOVES.ex_press_banca!;
/** Cuerda en lugar de barra: dos puntas que cuelgan de las manos. */
const rope = (p: Pose, from: Point) => {
  const d = angle(from, p.near.hand);
  return line([move(p.near.hand, d, 9), move(p.near.hand, d + 180, 6)], 'band', 4);
};

export const CABLE_SIDE: Record<string, Move> = {
  fx_Cable_Chest_Press: {
    box: [-92, -152, 184, 162],
    pose: pushFrom(95, [31, 84], [51, 95]),
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.hip, p.near.ank],
    behind: () => chair() + tower(-82, 98),
    top: (p) => cable(wheelAt(-82, 98), p.near.hand) + grab(p),
    timeline: reps(
      'De espaldas a las poleas, agarres al pecho.',
      'Empuja al frente hasta estirar.',
      'La espalda no se despega.',
      'Regresa hasta el ángulo recto.',
    ),
  },
  fx_Cable_Crunch: {
    box: [-66, -192, 160, 202],
    pose: cableCrunch,
    muscles: ['abdomen'],
    anchors: (p) => [p.hip, p.near.knee],
    behind: () => mat(-58, 60) + tower(84, 176),
    top: (p) => cable(wheelAt(84, 176), p.near.hand) + rope(p, wheelAt(84, 176)),
    timeline: reps(
      'De rodillas, cuerda junto a la cara.',
      'Dobla el torso con el abdomen.',
      'La cadera no se mueve.',
      'Sube lento.',
      [0.6, 1.4, 0.5, 1.7],
    ),
  },
  'fx_Cable_Hammer_Curls_-_Rope_Attachment': {
    ...lowCurl,
    box: STANDING,
    pose: standCurl,
    muscles: ['biceps', 'antebrazo'],
    anchors: (p) => [p.near.elb, p.near.ank],
    top: (p) => rope(p, move(p.near.hand, angle(p.near.elb, p.near.hand) - 90, 20)),
    timeline: curlTimes('Frente a la polea baja, palmas enfrentadas.'),
  },
  fx_Standing_Biceps_Cable_Curl: {
    ...lowCurl,
    box: STANDING,
    pose: standCurl,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    top: grab,
    timeline: curlTimes('Frente a la polea baja, palmas arriba.'),
  },
  fx_Cable_Preacher_Curl: {
    box: [-76, -152, 180, 162],
    pose: armOnPad(-46, -42, 86, 80),
    muscles: ['biceps'],
    anchors: (p) => [p.hip, p.near.elb],
    behind: (p) =>
      floor(-62, 98) +
      line(
        [
          [-8, 34],
          [-8, 2],
        ],
        'gear',
        6,
      ) +
      line(
        [
          [-26, 2],
          [54, 2],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [-16, 38],
          [22, 38],
        ],
        'pad',
        7,
      ) +
      line(
        [
          [34, 66],
          [46, 2],
        ],
        'gear',
        5,
      ) +
      tower(92, 14) +
      cable(wheelAt(92, 14), p.near.hand),
    front: (p) => line([move(p.sh, -88, 15), move(p.near.elb, -120, 12)], 'pad', 7),
    top: grab,
    timeline: reps(
      'Brazos apoyados en el banco.',
      'Sube sin despegar los brazos.',
      'Aprieta el bíceps.',
      'Baja lento, casi estirando.',
      [0.6, 1.2, 0.4, 1.7],
    ),
  },
  fx_Cable_One_Arm_Tricep_Extension: {
    ...push,
    pose: oneHand(pushdown),
    timeline: reps(
      'Palma hacia arriba, codo pegado.',
      'Estira el brazo hacia abajo.',
      'El codo no se mueve.',
      'Sube lento. Al terminar, cambia de brazo.',
      [0.6, 1.2, 0.6, 1.5],
    ),
  },
  fx_Reverse_Grip_Triceps_Pushdown: { ...push, timeline: pushTimes('Palmas hacia arriba y codos pegados.') },
  'fx_Triceps_Pushdown_-_Rope_Attachment': {
    ...push,
    timeline: pushTimes(
      'Cuerda en las manos y codos pegados.',
      'Al final, separa las puntas de la cuerda.',
      'Sube lento sin mover los codos.',
    ),
    top: (p) => rope(p, [40, 172]),
  },
  fx_Cable_Rope_Overhead_Triceps_Extension: {
    box: [-84, -212, 158, 220],
    pose: overheadTriceps,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    behind: (p) => floor(-76, 60) + tower(-74, 14) + cable(wheelAt(-74, 14), p.near.hand),
    top: (p) => rope(p, wheelAt(-74, 14)),
    timeline: [
      [0.5, 1, 1, 'De espaldas a la polea, cuerda arriba.'],
      [1.6, 1, 0, 'Baja las manos detrás de la cabeza.'],
      [0.4, 0, 0, 'Codos cerca de las orejas.'],
      [1.2, 0, 1, 'Estira sin mover los codos.'],
    ],
  },
  'fx_Close-Grip_Front_Lat_Pulldown': {
    ...pull,
    timeline: reps(
      'Manos más juntas que los hombros.',
      'Jala hacia la parte alta del pecho.',
      'Codos hacia abajo.',
      'Sube lento hasta estirar.',
    ),
  },
  fx_Underhand_Cable_Pulldowns: {
    ...pull,
    muscles: ['espalda', 'biceps'],
    timeline: reps(
      'Palmas hacia ti, al ancho de los hombros.',
      'Jala hacia la parte alta del pecho.',
      'Codos hacia abajo.',
      'Sube lento hasta estirar.',
    ),
  },
  fx_One_Arm_Lat_Pulldown: {
    ...pull,
    pose: onThigh(pulldown, [28, 70]),
    timeline: reps(
      'Un brazo estirado arriba.',
      'Lleva el codo hacia el costado.',
      'Junta el omóplato.',
      'Sube lento. Al terminar, cambia de lado.',
    ),
  },
  'fx_Seated_One-arm_Cable_Pulley_Rows': {
    ...row,
    pose: onThigh(seatedRow, [34, 58]),
    timeline: reps(
      'Espalda recta y un agarre.',
      'Jala con el codo pegado al cuerpo.',
      'El torso no gira.',
      'Regresa lento. Al terminar, cambia de brazo.',
    ),
  },
  fx_Front_Cable_Raise: {
    box: [-84, -186, 160, 194],
    pose: oneHand(frontRaise),
    muscles: ['hombro'],
    anchors: feet,
    behind: () => floor(-76, 66) + tower(-74, 14),
    front: (p) => cable(wheelAt(-74, 14), p.near.hand),
    top: grab,
    timeline: reps(
      'De espaldas a la polea, mano en el muslo.',
      'Sube el brazo al frente.',
      'Hasta la altura del hombro.',
      'Baja lento. Al terminar, cambia de brazo.',
    ),
  },
  fx_Kneeling_High_Pulley_Row: {
    box: [-66, -192, 160, 202],
    pose: kneelRow,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.near.knee],
    behind: () => mat(-58, 40) + floor(40, 90) + tower(84, 176),
    top: (p) => cable(wheelAt(84, 176), p.near.hand) + rope(p, wheelAt(84, 176)),
    timeline: reps(
      'De rodillas, brazos estirados arriba.',
      'Jala hacia la parte alta del pecho.',
      'Junta los omóplatos.',
      'Regresa lento.',
    ),
  },
  'fx_One-Legged_Cable_Kickback': {
    box: STANDING,
    pose: legBack,
    muscles: ['gluteo'],
    anchors: (p) => [p.far.ank],
    behind: () =>
      floor(-66, 70) +
      tower(58, 14) +
      line(
        [
          [58, 106],
          [36, 104],
        ],
        'steel',
        4,
      ),
    front: (p) => cable(wheelAt(58, 14), p.near.ank) + round(p.near.ank, 5.5, 'band'),
    timeline: reps(
      'Tobillera puesta, sujétate del apoyo.',
      'Lleva la pierna hacia atrás.',
      'Aprieta el glúteo, sin arquear la espalda.',
      'Regresa lento. Al terminar, cambia de pierna.',
    ),
  },
  fx_Pull_Through: {
    box: [-104, -186, 176, 194],
    pose: pullThrough,
    muscles: ['gluteo', 'femoral'],
    anchors: feet,
    behind: (p) => floor(-96, 60) + tower(-94, 14) + cable(wheelAt(-94, 14), p.near.hand),
    top: (p) => rope(p, wheelAt(-94, 14)),
    timeline: reps(
      'De espaldas a la polea, cuerda entre las piernas.',
      'Lleva la cadera hacia atrás.',
      'Espalda recta, rodillas poco dobladas.',
      'Empuja la cadera y aprieta los glúteos.',
      [0.6, 1.6, 0.4, 1.3],
    ),
  },
  fx_Body_Tricep_Press: {
    box: [-14, -176, 184, 186],
    pose: barTriceps.pose,
    muscles: ['triceps'],
    anchors: (p) => [p.near.hand, p.near.ank],
    behind: () => floor(-6, 164) + line([barTriceps.bar, [barTriceps.bar[0] + 8, 0]], 'gear', 5),
    top: () => round(barTriceps.bar, 4.5, 'steel'),
    timeline: reps(
      'Cuerpo recto, inclinado hacia la barra.',
      'Dobla los codos y acerca la cabeza.',
      'Revisa que la barra no se mueva.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.6, 0.4, 1.2],
    ),
  },
  'fx_Barbell_Incline_Bench_Press_-_Medium_Grip': {
    box: [-58, -160, 164, 170],
    pose: inclinePress,
    muscles: ['pecho', 'hombro'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    behind: inclinePad,
    front: (p) => plate(p.near.hand),
    timeline: reps(
      'Barra arriba, un poco más abierta que los hombros.',
      'Baja a la parte alta del pecho.',
      'Usa los seguros o pide ayuda.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.8, 0.4, 1.2],
    ),
  },
  'fx_Close-Grip_Barbell_Bench_Press': {
    ...flat,
    muscles: ['triceps', 'pecho'],
    timeline: reps(
      'Manos al ancho de los hombros.',
      'Baja con los codos pegados al cuerpo.',
      'Usa los seguros o pide ayuda.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.8, 0.4, 1.2],
    ),
  },
  fx_Barbell_Lunge: {
    ...FIRST_MOVES.ex_zancadas!,
    box: [-84, -192, 184, 200],
    pose: barLunge,
    behind: () => floor(-76, 92),
    top: undefined,
    front: (p) => plate(backBar(p)),
    timeline: [
      [0.6, 0, 0, 'Barra en la parte alta de la espalda.'],
      [1.2, 0, 0.5, 'Da un paso largo al frente.'],
      [1.2, 0.5, 1, 'Baja con el torso recto.'],
      [0.4, 1, 1, 'La rodilla de atrás casi toca el piso.'],
      [1.8, 1, 0, 'Empuja con el pie de adelante.'],
      [0.4, 0, 0, 'Cambia de pierna.'],
      [1.2, 0, -0.5, 'Da un paso largo al frente.'],
      [1.2, -0.5, -1, 'Baja con el torso recto.'],
      [0.4, -1, -1, 'La rodilla de atrás casi toca el piso.'],
      [1.8, -1, 0, 'Empuja con el pie de adelante.'],
    ],
  },
  fx_Barbell_Shrug: {
    ...DUMBBELL_SIDE.fx_Dumbbell_Shrug!,
    pose: barShrug,
    behind: () => floor(-60, 70),
    top: (p, s) => trapMark(p, s) + plate(p.near.hand, 20),
    timeline: reps(
      'Barra frente a los muslos, brazos estirados.',
      'Sube los hombros hacia las orejas.',
      'Aguanta sin doblar los codos.',
      'Baja lento.',
      [0.6, 0.9, 0.8, 1.2],
    ),
  },
  fx_Front_Barbell_Squat: squat(frontSquat, 'Barra al frente de los hombros, codos altos.', {
    box: [-72, -192, 154, 200],
    top: (p) => plate([p.sh[0] + 9, p.sh[1] + 5]),
    timeline: [
      [0.6, 0, 0, 'Barra al frente de los hombros, codos altos.'],
      [2, 0, 1, 'Baja con el torso lo más recto posible.'],
      [0.5, 1, 1, 'Talones en el piso.'],
      [1.4, 1, 0, 'Sube sin bajar los codos.'],
    ],
  }),
  'fx_Reverse_Grip_Bent-Over_Rows': {
    ...bent,
    timeline: reps(
      'Torso inclinado, palmas hacia delante.',
      'Jala la barra hacia el abdomen.',
      'Codos pegados al cuerpo.',
      'Baja lento sin mover el torso.',
    ),
  },
  'fx_Stiff-Legged_Barbell_Deadlift': {
    ...deadlift(hinge(72, 22, -12), 'Barra al frente, rodillas un poco dobladas.', (p) => plate(p)),
    timeline: reps(
      'Barra al frente, rodillas un poco dobladas.',
      'Dobla la cadera, barra pegada a las piernas.',
      'Las rodillas no cambian. Espalda recta.',
      'Sube apretando los glúteos.',
      [0.6, 2.2, 0.5, 1.5],
    ),
  },
  fx_Trap_Bar_Deadlift: {
    box: STANDING,
    pose: floorPull([-22, 48], 44),
    muscles: ['cuadriceps', 'gluteo', 'lumbar'],
    anchors: feet,
    hold: true,
    behind: () => floor(-60, 70),
    front: (p) =>
      line(
        [
          [p.near.hand[0] - 30, p.near.hand[1] - 3],
          [p.near.hand[0] + 30, p.near.hand[1] - 3],
        ],
        'steel',
        3.4,
      ) + plate([p.near.hand[0], p.near.hand[1] - 3], 21),
    timeline: [
      [0.6, 0, 0, 'Al centro de la barra, pecho arriba.'],
      [1.1, 0, 1, 'Empuja el piso con los pies.'],
      [1, 1, 2, 'Sube hasta quedar de pie.'],
      [0.5, 2, 2, 'Espalda recta.'],
      [1.2, 2, 1, 'Baja llevando la cadera atrás.'],
      [1.1, 1, 0, 'Luego dobla las rodillas.'],
    ],
  },
  fx_Reverse_Barbell_Curl: {
    box: STANDING,
    pose: standCurl,
    muscles: ['antebrazo', 'biceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    behind: () => floor(-60, 70),
    top: (p) => plate(p.near.hand, 15),
    timeline: reps(
      'Palmas hacia abajo y codos pegados.',
      'Sube sin mover los codos.',
      'No dobles las muñecas.',
      'Baja lento.',
      [0.6, 1.2, 0.4, 1.6],
    ),
  },
  ex_kettlebell_swing: {
    box: [-84, -186, 170, 194],
    pose: swing,
    muscles: ['gluteo', 'femoral'],
    anchors: feet,
    hold: true,
    behind: () => floor(-76, 78),
    top: swung,
    timeline: [
      [0.5, 0, 0, 'Cadera atrás y espalda recta.'],
      [0.9, 0, 1, 'Empuja la cadera con fuerza al frente.'],
      [0.25, 1, 1, 'La pesa sube sola hasta el pecho.'],
      [1.1, 1, 0, 'Déjala pasar entre las piernas.'],
      [0.9, 0, 1, 'El brazo solo guía.'],
      [0.25, 1, 1, 'Aprieta los glúteos arriba.'],
      [1.1, 1, 0, 'Al terminar, cambia de mano.'],
    ],
  },
  'fx_Kettlebell_Turkish_Get-Up_Squat_style': {
    box: [-84, -214, 190, 224],
    pose: getUp,
    muscles: ['abdomen', 'hombro', 'cuadriceps'],
    anchors: (p) => [p.near.ank],
    hold: true,
    behind: () => floor(-76, 98),
    top: (p) => kettle(p.near.hand),
    timeline: [
      [0.8, 0, 0, 'Boca arriba, pesa arriba y una rodilla doblada.'],
      [1.8, 0, 1, 'Apóyate en el otro brazo y siéntate.'],
      [0.5, 1, 1, 'Mira la pesa todo el tiempo.'],
      [1.4, 1, 2, 'Mete el otro pie y despega la cadera.'],
      [1, 2, 3, 'Pasa a una sentadilla.'],
      [1.5, 3, 4, 'Levántate con el brazo estirado.'],
      [0.7, 4, 4, 'Practica primero sin peso.'],
      [1.5, 4, 3, 'Baja por el mismo camino.'],
      [1, 3, 2, 'Apoya la mano libre.'],
      [1.4, 2, 1, 'Siéntate y estira la pierna.'],
      [1.8, 1, 0, 'Recuéstate lento. Luego cambia de lado.'],
    ],
  },
  fx_Kettlebell_Thruster: {
    box: [-72, -222, 154, 230],
    pose: thruster,
    muscles: ['cuadriceps', 'gluteo', 'hombro'],
    anchors: feet,
    hold: true,
    behind: () => floor(-60, 70),
    top: (p) => kettle(p.near.hand),
    timeline: [
      [0.5, 0, 0, 'Pesas a la altura de los hombros.'],
      [1.6, 0, 1, 'Baja con el pecho arriba.'],
      [0.3, 1, 1, 'Muslos casi paralelos al piso.'],
      [1, 1, 0, 'Sube con fuerza.'],
      [0.9, 0, -1, 'Usa el impulso y estira los brazos.'],
      [0.4, -1, -1, 'Brazos estirados sobre la cabeza.'],
      [1.2, -1, 0, 'Baja las pesas a los hombros.'],
    ],
  },
};

/* ── De frente o en diagonal ── */

const w = { front: V(72, 12), cross: g.cross, turn: V(60, 14), mill: V(82, 8), bar: V(64, 8) };
/** La pierna del lado del anclaje cruza por delante de la otra. */
const adduct = (s: number): Pose3 =>
  build(
    STAND,
    (hip, k) => {
      if (k === -1) return standLeg(hip, k);
      const a = mix(24, -13, s),
        ahead = mix(2, 13, s),
        dir = unit([sin(ahead), -cos(a) * cos(ahead), sin(a)]);
      return leg3(hip, add(hip, dir, 84.9), [1, 0, 0], unit([1, -0.1, 0.2]));
    },
    (sh, k) => (k === 1 ? arm3(sh, [14, 112, 58], [-0.4, -0.7, 0.4]) : onHip(STAND)(sh, k)),
  );
const adduction = (color: 'steel' | 'band', timeline: Move['timeline']): TurnMove => ({
  box: [-104, -176, 196, 196],
  view: w.front,
  pose: adduct,
  muscles: ['aductor-der'],
  anchors: (p) => [p.L.ank, p.pelvis],
  ground: shadow(4, 0, 28, 40, w.front),
  timeline,
  props: (p) => [
    cord(
      [
        [14, 1, 70],
        [14, 126, 70],
      ],
      w.front,
      'gear',
      5,
      -8,
    ),
    cord(
      [
        [14, 112, 70],
        [14, 112, 58],
      ],
      w.front,
      'gear',
      4,
      -6,
    ),
    cord([[14, 12, 70], p.R.ank], w.front, color, color === 'band' ? 3 : 1.6, 6),
    solid([[p.R.ank, 5.4]], w.front, 'band', 8),
  ],
});
const LEANING: Frame = {
  pelvis: [-4, 53, 0],
  chest: add([-4, 53, 0], [sin(32), cos(32), 0], BONES.torso),
  right: RIGHT,
  top: unit([0.35, 1, 0]),
};
/** Gira de un lado al otro con las dos manos juntas; `low` y `high` son las alturas de las manos al inicio y al final. */
const chop =
  (y0: number, y1: number, drop0: number, drop1: number) =>
  (s: number): Pose3 => {
    const deg = mix(48, -50, s),
      pelvis: Vec = [0, mix(drop0, drop1, s), 0],
      right: Vec = [sin(deg * 0.55), 0, cos(deg * 0.55)];
    const shoulders: Vec = [sin(deg), 0, cos(deg)],
      front: Vec = [cos(deg), 0, -sin(deg)];
    const f: Frame = { pelvis, chest: add(pelvis, UP, BONES.torso), right, top: UP, shoulders };
    const hands = add(add([0, mix(y0, y1, s), 0], front, 47), front, -6 * Math.abs(cos(180 * s)));
    return build(
      f,
      (hip, k) => leg3(hip, [0, 7, 17 * k], [1, 0, 0.3 * k], [1, 0, 0.25 * k]),
      (sh, k) => arm3(sh, add(hands, shoulders, 2.5 * k), add([0, -0.8, 0], shoulders, k)),
    );
  };
const handsMid = (p: Pose3): Vec => [
  (p.R.hand[0] + p.L.hand[0]) / 2,
  (p.R.hand[1] + p.L.hand[1]) / 2,
  (p.R.hand[2] + p.L.hand[2]) / 2,
];
const oneTower =
  (y: number, z: number, view: TurnMove['view']) =>
  (p: Pose3): Piece[] => [
    cord(
      [
        [6, 1, z],
        [6, Math.max(y + 8, 60), z],
      ],
      view,
      'gear',
      5,
      -30,
    ),
    cord([[6, y, z], handsMid(p)], view, 'steel', 1.6, 4),
    solid([[[6, y, z], 3.6]], view, 'steel', 1),
  ];
/** La cadera sale hacia el lado de la pesa y el torso baja hacia el otro. */
const windmill = (s: number): Pose3 => {
  const tilt = 72 * s,
    up = unit([0.42 * s, cos(tilt), -sin(tilt)]),
    pelvis: Vec = [-7 * s, 89 - 7.5 * s, 9 * s];
  const right = unit(add(RIGHT, up, -up[2]));
  const f: Frame = { pelvis, chest: add(pelvis, up, BONES.torso), right, top: up };
  return build(
    f,
    (hip, k) => leg3(hip, [0, 7, 25 * k], [1, 0, 0.3 * k], [1, 0, 0.35 * k]),
    (sh, k) => (k === 1 ? armDir(sh, unit([0, 1, 0.03])) : armIk(sh, near(sh, s), [0.4, 0, -1])),
  );
};
const near = (sh: Vec, s: number): Vec => {
  const to: Vec = [mix(4, 14, s), mix(sh[1] - 55, 14, s), mix(-24, -27, s)],
    d = add(to, sh, -1),
    l = Math.hypot(...d);
  return l <= 55.8 ? to : add(sh, d, 55.8 / l);
};
const barPress = press([13, 108, 38], [3, 153, 34], SEAT, seatLeg);

export const CABLE_TURN: Record<string, TurnMove> = {
  fx_Cable_Hip_Adduction: adduction(
    'steel',
    reps(
      'De lado a la polea, tobillera en la pierna cercana.',
      'Cruza la pierna por delante.',
      'Rodilla casi recta.',
      'Regresa lento. Al terminar, cambia de pierna.',
    ),
  ),
  fx_Band_Hip_Adductions: adduction(
    'band',
    reps(
      'Liga en el tobillo más cercano al poste.',
      'Acerca ese pie al otro.',
      'Con la pierna recta.',
      'Regresa lento. Al terminar, cambia de pierna.',
    ),
  ),
  fx_Cable_Rear_Delt_Fly: {
    box: WIDEBOX,
    view: w.cross,
    pose: sweep([1, -0.02, -0.34], [0.05, -0.02, 1], STAND, standLeg),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 28, 34, w.cross),
    timeline: reps(
      'Cada mano toma la polea contraria.',
      'Abre los brazos atrás y afuera.',
      'Brazos casi rectos.',
      'Regresa lento.',
    ),
    props: twin(40, 172, 104, w.cross, true),
  },
  fx_Cable_Seated_Lateral_Raise: {
    box: WIDEBOX,
    view: w.cross,
    pose: sweep([0.12, -1, -0.2], [0.1, -0.03, 1], LEANING, seatLeg),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 36, w.cross),
    timeline: reps(
      'Sentado, torso inclinado y agarres cruzados.',
      'Abre los brazos hacia los lados.',
      'Hasta la altura de los hombros.',
      'Baja lento.',
    ),
    props: (p) => [...seat3(w.cross, false), ...twin(30, 14, 104, w.cross, true)(p)],
  },
  fx_Cable_Shoulder_Press: {
    box: [-110, -222, 220, 240],
    view: w.cross,
    pose: press([4, 146, 32], [2, 196, 20], STAND, standLeg),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.cross),
    timeline: reps(
      'Agarres en los hombros, palmas al frente.',
      'Empuja hasta estirar los brazos.',
      'Abdomen firme.',
      'Baja lento.',
    ),
    props: twin(-10, 14, 84, w.cross),
  },
  fx_External_Rotation_with_Cable: asCable(
    rotation(-58, 48, -74, [
      [0.6, 0, 0, 'Codo pegado al cuerpo, en ángulo recto.'],
      [1.2, 0, 1, 'Gira el antebrazo hacia afuera.'],
      [0.5, 1, 1, 'Usa poco peso.'],
      [1.6, 1, 0, 'Regresa lento. Luego cambia de brazo.'],
    ]),
  ),
  fx_Low_Cable_Crossover: {
    box: WIDEBOX,
    view: w.cross,
    pose: sweep(
      [-0.1, -0.81, 0.58],
      [0.93, -0.15, -0.28],
      { ...STAND, pelvis: [2, 88, 0], chest: add([2, 88, 0], [sin(4), cos(4), 0], BONES.torso) },
      stride3,
    ),
    muscles: ['pecho'],
    anchors: feet3,
    ground: shadow(4, 0, 40, 40, w.cross),
    timeline: reps(
      'Entre poleas bajas, palmas hacia delante.',
      'Sube las manos en arco.',
      'Júntalas a la altura del pecho.',
      'Baja lento, codos un poco doblados.',
    ),
    props: twin(-14, 14, 104, w.cross),
  },
  fx_Standing_Cable_Lift: {
    box: WIDEBOX,
    view: w.turn,
    pose: chop(62, 158, 74, 89.5),
    muscles: ['abdomen', 'costado'],
    anchors: feet3,
    ground: shadow(4, 0, 30, 40, w.turn),
    props: oneTower(14, -92, w.turn),
    timeline: reps(
      'De lado a la polea baja, rodillas dobladas.',
      'Levántate y sube en diagonal.',
      'Gira el torso con los brazos.',
      'Regresa lento. Al terminar, cambia de lado.',
      [0.6, 1.5, 0.4, 1.8],
    ),
  },
  fx_Standing_Cable_Wood_Chop: {
    box: WIDEBOX,
    view: w.turn,
    pose: chop(158, 66, 89.5, 78),
    muscles: ['abdomen', 'costado'],
    anchors: feet3,
    ground: shadow(4, 0, 30, 40, w.turn),
    props: oneTower(174, -92, w.turn),
    timeline: reps(
      'De lado a la polea alta, brazos casi rectos.',
      'Jala en diagonal a la rodilla contraria.',
      'Gira torso y cadera.',
      'Regresa lento. Al terminar, cambia de lado.',
      [0.6, 1.5, 0.4, 1.8],
    ),
  },
  fx_Barbell_Shoulder_Press: {
    box: [-92, -190, 190, 208],
    view: w.bar,
    pose: barPress,
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 34, w.bar),
    timeline: reps(
      'Barra a la altura de los hombros.',
      'Empuja hasta estirar los brazos.',
      'Espalda apoyada, sin arquearla.',
      'Baja con control.',
      [0.6, 1.4, 0.5, 1.7],
    ),
    props: (p) => {
      const [x, y] = p.R.hand;
      return [
        ...seat3(w.bar),
        cord(
          [
            [x, y, 64],
            [x, y, -64],
          ],
          w.bar,
          'steel',
          3,
          7,
        ),
        disc([x, y, 54], w.bar),
        disc([x, y, -54], w.bar),
      ];
    },
  },
  fx_Kettlebell_Windmill: {
    box: [-104, -222, 208, 240],
    view: w.mill,
    pose: windmill,
    muscles: ['costado', 'hombro-der'],
    anchors: feet3,
    ground: shadow(4, 0, 30, 44, w.mill),
    props: (p) => [kettlebell3(p.R.hand, [-9, -6, 6], w.mill)],
    timeline: reps(
      'Pesa arriba, brazo estirado y pies abiertos.',
      'Cadera hacia la pesa, mano libre a su pie.',
      'Mira la pesa.',
      'Sube con el abdomen. Luego cambia de lado.',
      [0.7, 2, 0.6, 1.8],
    ),
  },
  'fx_Lateral_Raise_-_With_Bands': {
    box: TALL,
    view: w.front,
    pose: (s) => standing((sh, k) => raised(sh, k, mix(12, 88, s), 6)),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.front),
    props: bandUnderFeet(w.front),
    timeline: reps(
      'Pisa la liga, brazos a los lados.',
      'Sube los brazos hacia los lados.',
      'Hasta la altura de los hombros.',
      'Baja lento, sin soltar la tensión.',
    ),
  },
  'fx_Upright_Row_-_With_Bands': {
    box: TALL,
    view: views.press,
    pose: reaching([13, 88, 9], [15, 126, 8], [-0.1, 0.35, 1]),
    muscles: ['hombros', 'cuello'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, views.press),
    props: (p) =>
      (['R', 'L'] as const).map((x) =>
        cord([p[x].hand, [8, 1.5, 11 * (x === 'R' ? 1 : -1)]], views.press, 'band', 2.8, 14),
      ),
    timeline: reps(
      'Pisa la liga, manos frente a los muslos.',
      'Sube las manos pegadas al cuerpo.',
      'Codos afuera, no más altos que los hombros.',
      'Baja lento.',
    ),
  },
};
