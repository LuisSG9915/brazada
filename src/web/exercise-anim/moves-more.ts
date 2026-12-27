import {
  ARM,
  BONES,
  angle,
  armAt,
  armTo,
  at,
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
  GRIP,
  STANDING,
  TOES,
  bench,
  benchPress,
  block,
  both,
  dumbbell,
  dumbbellEnd,
  feet,
  floor,
  hinge,
  legs,
  line,
  lunge,
  mat,
  onToes,
  pullup,
  toeOf,
  type Move,
} from './moves';

/** Tercera tanda, de perfil: pelota, balón, kettlebell, mancuernas, polea y barra. */

type Phase = Move['timeline'][number];
const n = (v: number) => v.toFixed(1);
export const round = (p: Point, r: number, color: string, extra = '') =>
  `<circle cx="${n(p[0])}" cy="${n(-p[1])}" r="${r}" fill="var(--anim-${color})" ${extra}/>`;
const bigBall = (p: Point, r: number) =>
  round(p, r, 'ball', 'fill-opacity=".85"') +
  round([p[0] - r * 0.35, p[1] + r * 0.4], r * 0.22, 'floor', 'opacity=".45"');
const medBall = (p: Point) =>
  round(p, 12, 'ball') +
  `<path d="M${at([p[0] - 11, p[1] + 3])}Q${at([p[0], p[1] - 4])} ${at([p[0] + 11, p[1] + 3])}" fill="none" stroke="var(--anim-floor)" stroke-width="1.4" opacity=".7"/>`;
export const kettle = (hand: Point) =>
  `<path d="M${at([hand[0] - 5, hand[1] - 7])}Q${at([hand[0] - 6, hand[1] + 2])} ${at(hand)}Q${at([hand[0] + 6, hand[1] + 2])} ${at([hand[0] + 5, hand[1] - 7])}" fill="none" stroke="var(--anim-steel)" stroke-width="3"/>` +
  round([hand[0], hand[1] - 13], 9, 'steel');
export const hangDown = (sh: Point): Point => [sh[0] - 1, sh[1] - ARM + 0.1];
export const reps = (
  start: string,
  go: string,
  hold: string,
  back: string,
  [a, b, c, d] = [0.6, 1.3, 0.6, 1.6],
): Phase[] => [
  [a!, 0, 0, start],
  [b!, 0, 1, go],
  [c!, 1, 1, hold],
  [d!, 1, 0, back],
];
/** Punto hacia el pecho desde el torso: `along` sube del hombro hacia la cadera y `out` sale al frente. */
export const nearChest = (hip: Point, sh: Point, along: number, out: number): Point =>
  move(move(sh, angle(sh, hip), along), angle(hip, sh) - 90, out);

/* ── Balón medicinal ── */

const slam = (s: number): Pose => {
  const { hip, ...leg } = legs(mix(2, 28, s), mix(3, 78, s));
  const sh = move(hip, 90 - mix(-2, 62, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(4, 24, s),
    ...both({ ...leg, ...armTo(sh, move(sh, mix(84, -78, s), mix(55.5, 53.6, s))) }),
  };
};
const slamBall = (p: Pose): Point => move(p.near.hand, angle(p.sh, p.near.hand), 12);
const chestPass = (s: number): Pose => {
  const out = s <= 1 ? s : s <= 2 ? 1 : 3 - s;
  const { hip, ...leg } = legs(8, 14);
  const sh = move(hip, 86, BONES.torso);
  return {
    hip,
    sh,
    head: 4,
    ...both({ ...leg, ...armTo(sh, mixPoint([sh[0] + 17, sh[1] - 15], [sh[0] + 54, sh[1] - 6], out)) }),
  };
};
const WALL = 146;

/* ── Pelota ── */

const pullIn = (s: number): Pose => {
  const sh: Point = [134, 59.2];
  const knee: Point = [mix(41.4, 90, s), mix(59.2, 48, s)];
  // La cadera queda donde muslo y torso se encuentran, por arriba.
  const hip = joint(knee, sh, BONES.thigh, BONES.torso, 1);
  return {
    hip,
    sh,
    head: mix(6, -14, s),
    ...both({ knee, ank: move(knee, mix(180, 162, s), BONES.shin), foot: mix(98, 80, s), ...armTo(sh, [134, 3.4]) }),
  };
};
const ballCrunch = (s: number): Pose => {
  const hip: Point = [30.8, 57];
  const d = mix(180, 148, s);
  const sh = move(hip, d, BONES.torso);
  const ear = move(move(sh, d, 14), d - 90, 6);
  return { hip, sh, head: mix(0, -10, s), ...both({ ...legTo(hip, [84, 7]), ...armTo(sh, ear) }) };
};
const ballBridge = (s: number): Pose => {
  const sh: Point = [0, 58];
  const hip = move(sh, mix(-38, -5, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(-26, -12, s),
    ...both({ ...legTo(hip, [92, 7]), ...armTo(sh, move(hip, angle(hip, sh) - 90, 11)) }),
  };
};
const ballCurl = (s: number): Pose => {
  const sh: Point = [0, 10];
  const hip = move(sh, mix(20.4, 25, s), BONES.torso);
  const ank = s === 0 ? move(hip, 20.4, 84.98) : mixPoint(move([0, 10], 20.4, 134.98), [86, 58], s);
  return { hip, sh, head: mix(-20, -24, s), ...both({ ...legTo(hip, ank, mix(-12, -46, s)), ...armAt(sh, -6) }) };
};

/* ── Torso inclinado ── */

export const bentRow =
  (end: number) =>
  (s: number): Pose => {
    const { hip, ...leg } = legs(8, 30);
    const sh = move(hip, 38, BONES.torso);
    return {
      hip,
      sh,
      head: 16,
      ...both({ ...leg, ...armTo(sh, mixPoint(hangDown(sh), nearChest(hip, sh, 32, end), s)) }),
    };
  };
const kickback = (s: number): Pose => {
  const { hip, ...leg } = legs(8, 30);
  const sh = move(hip, 38, BONES.torso);
  return { hip, sh, head: 16, ...both({ ...leg, ...armAt(sh, 216, mix(300, 218, s)) }) };
};
const goodMorning = (s: number): Pose => {
  const p = hinge(62, 32)(s);
  return {
    ...p,
    ...{
      near: { ...p.near, ...armTo(p.sh, nearChest(p.hip, p.sh, -2, 10)) },
      far: { ...p.far, ...armTo(p.sh, nearChest(p.hip, p.sh, -2, 10)) },
    },
  };
};
const oneLeg = (s: number): Pose => {
  const { hip, ...leg } = legs(mix(3, 6, s), mix(4, 22, s));
  const sh = move(hip, 90 - mix(1, 74, s), BONES.torso);
  const back = mix(-94, -174, s);
  return {
    hip,
    sh,
    head: mix(0, 16, s),
    near: { ...leg, ...armAt(sh, -90) },
    far: { ...legAt(hip, back, back - mix(8, 4, s)), ...armAt(sh, mix(-94, -88, s)) },
  };
};
const pulldownArm = (s: number): Pose => {
  const { hip, ...leg } = legs(8, 18);
  const sh = move(hip, 68, BONES.torso);
  const d = mix(38, -92, s);
  return { hip, sh, head: 10, ...both({ ...leg, ...armAt(sh, d - 5, d + 6) }) };
};
/** Como la brazada: los codos quedan altos mientras las manos bajan. */
const streamline = (s: number): Pose => {
  const { hip, ...leg } = legs(8, 24);
  const sh = move(hip, 46, BONES.torso);
  const reach = mix(55.4, 55, s) - 17 * Math.sin(Math.PI * s);
  return { hip, sh, head: 6, ...both({ ...leg, ...armTo(sh, move(sh, mix(34, -112, s), reach), true) }) };
};
const PULLEY: Point = [66, 176];

/* ── Sentado y en bicicleta ── */

export const seatedRow = (s: number): Pose => {
  const hip: Point = [0, 34];
  const sh = move(hip, mix(86, 95, s), BONES.torso);
  return {
    hip,
    sh,
    head: 0,
    ...both({ ...legTo(hip, [75, 30], 0), ...armTo(sh, mixPoint([sh[0] + 54.5, 73], [14, 58], s)) }),
  };
};
export const CRANK: Point = [20, 33];
export const cycling = (s: number): Pose => {
  const hip: Point = [-12, 102];
  const sh = move(hip, 56, BONES.torso);
  const pedal = (turn: number) =>
    legTo(hip, [CRANK[0] + 17 * Math.sin(turn) - 6, CRANK[1] + 17 * Math.cos(turn) + 8], -98);
  const arm = armTo(sh, [58, 116]);
  const turn = 2 * Math.PI * s;
  return { hip, sh, head: 14, near: { ...pedal(turn), ...arm }, far: { ...pedal(turn + Math.PI), ...arm } };
};

/** Un ciclo de la elíptica por unidad de `s`: cada mano va al revés que el pie de su lado. */
const elliptical = (s: number): Pose => {
  const hip: Point = [0, 102];
  const sh = move(hip, 86, BONES.torso);
  const side = (turn: number): Side => ({
    ...legTo(hip, [6 + 22 * Math.cos(turn), 31 + 9 * Math.sin(turn)]),
    ...armTo(sh, [37 - 13 * Math.cos(turn), 124]),
  });
  const turn = -2 * Math.PI * s;
  return { hip, sh, head: 2, near: side(turn), far: side(turn + Math.PI) };
};
const ellipticalSide = (l: Side, color: string) =>
  line([l.hand, [44, 58], [l.ank[0] + 26, l.ank[1] - 10]], color, 4) +
  line(
    [
      [l.ank[0] - 10, l.ank[1] - 10],
      [l.ank[0] + 26, l.ank[1] - 10],
    ],
    color,
    5,
  );

/** Remo por etapas: de 0 a 1 empujan las piernas, a 2 se inclina el torso y a 3 jalan los brazos. */
const rower = (s: number): Pose => {
  const push = Math.min(1, s),
    lean = Math.max(0, Math.min(1, s - 1)),
    pull = Math.max(0, s - 2);
  const hip: Point = [mix(22, -12.6, push), 36];
  const sh = move(hip, mix(64, 106, lean), BONES.torso);
  const straight: Point = [sh[0] + 53, sh[1] - 16];
  return {
    hip,
    sh,
    head: mix(8, -4, lean),
    ...both({ ...legTo(hip, [70, 31], 8), ...armTo(sh, mixPoint(straight, nearChest(hip, sh, 27, 11), pull)) }),
  };
};

/* ── Acostado ── */

export const dumbbellPullover = (s: number): Pose => {
  const p = benchPress(0),
    d = mix(86, 158, s);
  return { ...p, near: { ...p.near, ...armAt(p.sh, d, d + 10) }, far: { ...p.far, ...armAt(p.sh, d, d + 10) } };
};
const skullCrusher = (s: number): Pose => {
  const p = benchPress(0),
    arm = armAt(p.sh, 94, mix(96, 206, s));
  return { ...p, near: { ...p.near, ...arm }, far: { ...p.far, ...arm } };
};
export const inclinePress = (s: number): Pose => {
  const hip: Point = [40, 52];
  const sh = move(hip, 148, BONES.torso);
  return {
    hip,
    sh,
    head: 0,
    ...both({ ...legTo(hip, [78, 7]), ...armTo(sh, mixPoint([sh[0] + 2, sh[1] + 55.8], [sh[0] + 17, sh[1] + 11], s)) }),
  };
};
const floorPress = (s: number): Pose => {
  const sh: Point = [0, 11],
    hip: Point = [50, 11];
  return { hip, sh, head: 0, ...both({ ...legTo(hip, [84, 7]), ...armTo(sh, mixPoint([2, 66.6], [27.6, 33], s)) }) };
};
export const overheadTriceps = (s: number): Pose => {
  const { hip, ...leg } = legs(3, 5);
  const sh = move(hip, 90, BONES.torso);
  return { hip, sh, head: 0, ...both({ ...leg, ...armAt(sh, 96, mix(222, 97, s)) }) };
};

/* ── Apoyado en las manos ── */

const RENEGADE_HAND: Point = [129.6, 18];
const renegade = (s: number): Pose => {
  const d = 24.6;
  const hip = move(TOES, d, BONES.shin + BONES.thigh),
    sh = move(hip, d, BONES.torso);
  const row = (k: number) => armTo(sh, mixPoint(RENEGADE_HAND, nearChest(hip, sh, 34, 5), k));
  const leg = { knee: move(TOES, d, BONES.shin), ank: TOES, foot: 180 };
  return { hip, sh, head: 4, near: { ...leg, ...row(Math.max(0, s)) }, far: { ...leg, ...row(Math.max(0, -s)) } };
};

/** Gusano: la cámara sigue a la persona, así que al caminar con los pies es el piso el que se mueve. */
const REACH = { near: 34, plank: 134 };
const walkOut = (hand: number, step: number, hands: boolean): Pose => {
  const w = (hand - REACH.near) / (REACH.plank - REACH.near);
  const { ank, foot } = onToes([0, 0], mix(0, 90, Math.min(1, w * 1.15)));
  const grip: Point = [hand, 3.4];
  // Cadera alta al doblarse; en línea al llegar a la plancha.
  const hip = joint(ank, grip, mix(83.2, 84.6, w ** 3), mix(103, 60.4, w ** 1.4), 1);
  const sh = joint(hip, grip, BONES.torso, 54.5, 1);
  const lift = (k: number): Point =>
    hands
      ? [
          hand + 5 * Math.sin(step * Math.PI * 4) * k,
          3.4 + 3 * Math.max(0, k * Math.cos(step * Math.PI * 4)) * Math.sin(Math.PI * step),
        ]
      : grip;
  const walk = (k: number): Point =>
    hands
      ? ank
      : [ank[0] + 3 * Math.sin(step * Math.PI * 4) * k, ank[1] + 2.4 * Math.abs(Math.sin(step * Math.PI * 4))];
  // El paso nunca pide más de lo que alcanza la pierna.
  const reachable = (p: Point): Point =>
    move(hip, angle(hip, p), Math.min(BONES.thigh + BONES.shin - 0.05, distance(hip, p)));
  const side = (k: number): Side => ({ ...legTo(hip, reachable(walk(k)), foot), ...armTo(sh, lift(k)) });
  return { hip, sh, head: mix(-6, 6, w), near: side(1), far: side(-1) };
};
const inchworm = (s: number): Pose => {
  if (s > 1 && s < 3)
    return s <= 2
      ? walkOut(mix(REACH.near, REACH.plank, s - 1), s - 1, true)
      : walkOut(mix(REACH.plank, REACH.near, s - 2), s - 2, false);
  const down = walkOut(REACH.near, 0, true);
  const w = s <= 1 ? s : 4 - s;
  const l = down.near;
  const ank = l.ank;
  const start = legs(1, 2, ank);
  const hip = move(ank, mix(angle(ank, start.hip), angle(ank, down.hip), w), mix(84.99, 83.2, w));
  const sh = move(hip, mix(90, angle(down.hip, down.sh), w), BONES.torso);
  const upper = mix(-92, angle(down.sh, l.elb), w),
    fore = mix(-88, angle(l.elb, l.hand), w);
  return { hip, sh, head: mix(0, -6, w), ...both({ ...legTo(hip, ank), ...armAt(sh, upper, fore) }) };
};

/* ── Barra fija ── */

/** Hombros que suben hacia las orejas o bajan: los brazos siguen rectos y el cuerpo se mueve. */
const hang =
  (from: number, to: number) =>
  (s: number): Pose => {
    const root: Point = [-3, 150.2];
    const sh: Point = [-3, root[1] - mix(from, to, s)];
    const hip = move(sh, -91, BONES.torso);
    return { hip, sh, armRoot: root, head: 2, ...both({ ...legAt(hip, -86, -128), ...armTo(root, GRIP) }) };
  };
export const rig = floor(-60, 60) + block(46, 212, 5, 212) + block(0, 209, 51, 4);
export const grip = () => round(GRIP, 3.4, 'steel');
const STEP: Point = [24, 77];
const negative = (s: number): Pose => {
  if (s <= 1) return pullup(1 - s);
  // Sube los pies al banco, se impulsa con las piernas y vuelve arriba.
  const onStep = Math.min(1, s - 1),
    climb = Math.max(0, Math.min(1, s - 2)),
    off = Math.max(0, s - 3);
  const p = pullup(climb);
  const target = mixPoint(p.near.ank, STEP, onStep * (1 - off));
  const leg = legTo(p.hip, target, mix(p.near.foot, -90, onStep * (1 - off)));
  return { ...p, near: { ...p.near, ...leg }, far: { ...p.far, ...leg } };
};
const BAR: Point = [24, 88];
const invertedRow = (s: number): Pose => {
  const heel: Point = [131.8, 10];
  const d = 180 - mix(12.4, 28.6, s);
  const knee = move(heel, d, BONES.shin),
    hip = move(knee, d, BONES.thigh),
    sh = move(hip, d, BONES.torso);
  return { hip, sh, head: 0, ...both({ knee, ank: heel, foot: d - 180, ...armTo(sh, BAR) }) };
};
const dumbbellCalf = (s: number): Pose => {
  const { ank, foot } = onToes([17, 12], mix(-14, 34, s));
  const { hip, knee } = legs(2, 3, ank);
  const sh = move(hip, 90, BONES.torso);
  return { hip, sh, head: 0, ...both({ knee, ank, foot, ...armAt(sh, -91) }) };
};

const WIDE: Move['box'] = [-14, -112, 194, 124];
const flat = () => floor(-60, 108) + bench(-34, 43, 94);
const legsAnd = (p: Pose): Point[] => [p.hip, p.near.ank];

export const MORE_MOVES: Record<string, Move> = {
  fx_Overhead_Slam: {
    box: [-76, -226, 160, 234],
    pose: slam,
    muscles: ['espalda', 'abdomen'],
    anchors: feet,
    timeline: reps(
      'Balón sobre la cabeza, brazos estirados.',
      'Azótalo contra el piso con fuerza.',
      'Dobla cadera y rodillas, espalda recta.',
      'Recógelo y súbelo otra vez.',
      [0.6, 0.6, 0.5, 1.6],
    ),
    behind: () => floor(-60, 72),
    front: (p) => medBall(slamBall(p)),
  },
  fx_Medicine_Ball_Chest_Pass: {
    box: [-54, -182, 212, 190],
    pose: chestPass,
    muscles: ['pecho', 'triceps'],
    anchors: feet,
    hold: true,
    timeline: [
      [0.7, 0, 0, 'Balón a la altura del pecho.'],
      [0.5, 0, 1, 'Lánzalo estirando los brazos con fuerza.'],
      [1, 1, 2, 'Deja las manos listas para recibirlo.'],
      [0.7, 2, 3, 'Recíbelo doblando los codos.'],
    ],
    behind: () => floor(-46, 150) + block(WALL, 176, 6, 176),
    front: (p, s) => {
      const held: Point = [p.near.hand[0] + 9, p.near.hand[1]];
      const away = s > 1 && s < 2 ? 1 - Math.abs(2 * (s - 1) - 1) : 0;
      return medBall([mix(held[0], WALL - 12, away), held[1] + 5 * Math.sin(Math.PI * away)]);
    },
  },
  'fx_Exercise_Ball_Pull-In': {
    box: [-34, -122, 206, 132],
    pose: pullIn,
    muscles: ['abdomen'],
    anchors: (p) => [p.near.hand, p.sh],
    timeline: reps(
      'Manos en el piso y espinillas en la pelota.',
      'Lleva las rodillas al pecho rodando la pelota.',
      'Aprieta el abdomen.',
      'Regresa lento con el cuerpo recto.',
    ),
    behind: (p) =>
      floor(-26, 164) +
      bigBall(
        [
          (p.near.knee[0] + p.near.ank[0]) / 2 -
            30 * Math.sin(((180 - angle(p.near.knee, p.near.ank)) * Math.PI) / 180),
          26,
        ],
        26,
      ),
  },
  fx_Exercise_Ball_Crunch: {
    box: [-66, -118, 176, 128],
    pose: ballCrunch,
    muscles: ['abdomen'],
    anchors: legsAnd,
    timeline: reps(
      'Espalda baja en la pelota, pies firmes.',
      'Sube los hombros apretando el abdomen.',
      'No jales el cuello con las manos.',
      'Baja lento hasta sentir que se estira.',
    ),
    behind: () => floor(-58, 104) + bigBall([8, 25], 25),
  },
  fx_Physioball_Hip_Bridge: {
    box: [-52, -88, 176, 98],
    pose: ballBridge,
    muscles: ['gluteo', 'femoral'],
    anchors: (p) => [p.sh, p.near.ank],
    timeline: reps(
      'Espalda alta en la pelota y cadera abajo.',
      'Sube la cadera apretando los glúteos.',
      'Queda recto de rodillas a hombros.',
      'Baja lento.',
      [0.6, 1.3, 1, 1.6],
    ),
    behind: () => floor(-46, 118) + bigBall([-4, 24], 24),
  },
  fx_Ball_Leg_Curl: {
    box: [-40, -92, 204, 104],
    pose: ballCurl,
    muscles: ['femoral', 'gluteo'],
    anchors: (p) => [p.sh, p.near.hand],
    timeline: reps(
      'Talones en la pelota y cadera arriba.',
      'Acerca la pelota doblando las rodillas.',
      'La cadera no baja.',
      'Estira las piernas lento.',
    ),
    behind: (p) => mat(-34, 156) + bigBall([p.near.ank[0] + 3, 25], 25),
  },
  'fx_Two-Arm_Kettlebell_Row': {
    box: [-72, -164, 154, 172],
    pose: bentRow(3),
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: reps(
      'Torso inclinado y pesas colgando.',
      'Jala hacia el abdomen, codos pegados.',
      'Junta los omóplatos.',
      'Baja lento, con la espalda recta.',
    ),
    behind: (p) => floor(-60, 70) + kettle([p.far.hand[0] + 4, p.far.hand[1] + 2]),
    top: (p) => kettle(p.near.hand),
  },
  'fx_Bent_Over_Two-Dumbbell_Row': {
    box: [-72, -164, 154, 172],
    pose: bentRow(3),
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: reps(
      'Torso inclinado y mancuernas colgando.',
      'Jala las mancuernas hacia los costados.',
      'Junta los omóplatos.',
      'Baja lento, con la espalda recta.',
    ),
    behind: (p) => floor(-60, 70) + dumbbell([p.far.hand[0] + 4, p.far.hand[1] + 2]),
    top: (p) => dumbbell(p.near.hand),
  },
  ex_remo_sentado: {
    box: [-46, -122, 178, 132],
    pose: seatedRow,
    muscles: ['espalda'],
    anchors: legsAnd,
    timeline: reps(
      'Espalda recta y rodillas un poco dobladas.',
      'Jala el agarre hacia el abdomen.',
      'Junta los omóplatos.',
      'Regresa lento, sin echarte hacia delante.',
    ),
    behind: (p) =>
      floor(-40, 126) +
      block(-30, 24, 64, 6, 'pad') +
      block(-20, 18, 5, 18) +
      block(22, 18, 5, 18) +
      line(
        [
          [84, 18],
          [84, 52],
        ],
        'gear',
        4,
      ) +
      block(110, 100, 6, 100) +
      line([[110, 60], p.near.hand], 'steel', 1.4),
    top: (p) => round(p.near.hand, 3, 'steel'),
  },
  fx_Alternating_Renegade_Row: {
    box: WIDE,
    pose: renegade,
    muscles: ['espalda', 'abdomen'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Cuerpo recto, manos sobre las pesas.'],
      [1.2, 0, 1, 'Jala una pesa hacia el costado.'],
      [0.5, 1, 1, 'La cadera no gira.'],
      [1.2, 1, 0, 'Bájala con control.'],
      [1.2, 0, -1, 'Ahora jala con el otro brazo.'],
      [0.5, -1, -1, 'La cadera no gira.'],
      [1.2, -1, 0, 'Bájala con control.'],
    ],
    behind: (p) => floor(-8, 172) + kettle([p.far.hand[0] + 4, p.far.hand[1] + 5]),
    front: (p) => kettle([p.near.hand[0], p.near.hand[1] + 4]),
  },
  ex_pullover: {
    box: STANDING,
    pose: pulldownArm,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: reps(
      'Torso un poco inclinado, brazos casi rectos.',
      'Lleva la cuerda hacia los muslos.',
      'Jala con la espalda, sin doblar los codos.',
      'Sube lento hasta la altura de la cabeza.',
    ),
    behind: (p) =>
      floor(-60, 76) + block(75, 182, 6, 182) + line([PULLEY, p.near.hand], 'steel', 1.4) + round(PULLEY, 5, 'steel'),
    top: (p) => line([p.near.hand, move(p.near.hand, angle(PULLEY, p.near.hand), 8)], 'band', 3.4),
  },
  ex_ligas_streamline: {
    box: [-72, -178, 172, 186],
    pose: streamline,
    muscles: ['espalda', 'triceps'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: reps(
      'Brazos estirados, como al deslizarte en el agua.',
      'Jala con los codos altos, como en la brazada.',
      'Termina con las manos junto a los muslos.',
      'Regresa lento, sin arquear la espalda.',
      [0.7, 1.5, 0.5, 1.7],
    ),
    behind: (p) => floor(-60, 88) + block(84, 172, 6, 172) + line([[86, 152], p.near.hand], 'band', 3),
  },
  'fx_Straight-Arm_Dumbbell_Pullover': {
    box: [-82, -138, 198, 148],
    pose: dumbbellPullover,
    muscles: ['espalda', 'pecho'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Mancuerna sobre el pecho con las dos manos.',
      'Llévala atrás de la cabeza, brazos casi rectos.',
      'Detente al sentir el estiramiento.',
      'Regresa sobre el pecho.',
      [0.6, 1.7, 0.5, 1.4],
    ),
    behind: flat,
    top: (p) => dumbbell(move(p.near.hand, angle(p.near.elb, p.near.hand), 6), -angle(p.near.elb, p.near.hand)),
  },
  fx_Dumbbell_Bench_Press: {
    box: [-54, -132, 170, 142],
    pose: benchPress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Brazos estirados y pies firmes.',
      'Baja las mancuernas a los lados del pecho.',
      'Codos a unos 45 grados del cuerpo.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.7, 0.4, 1.2],
    ),
    behind: flat,
    front: (p) => dumbbellEnd(p.near.hand),
  },
  ex_press_inclinado: {
    box: [-58, -152, 164, 162],
    pose: inclinePress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Banco inclinado y brazos estirados.',
      'Baja hasta sentir que el pecho se estira.',
      'Pies firmes y espalda en el banco.',
      'Empuja sin chocar las mancuernas.',
      [0.6, 1.7, 0.4, 1.2],
    ),
    behind: (p) => {
      const back = angle(p.hip, p.sh) + 90,
        off = (q: Point) => move(q, back, 14);
      return (
        floor(-50, 100) +
        line(
          [
            [8, 48],
            [2, 0],
          ],
          'gear',
          4.5,
        ) +
        line(
          [
            [46, 38],
            [46, 0],
          ],
          'gear',
          4.5,
        ) +
        line([off(move(p.hip, angle(p.hip, p.sh), 2)), off(move(p.sh, angle(p.hip, p.sh), 24))], 'pad', 7) +
        line(
          [
            [34, 39],
            [58, 39],
          ],
          'pad',
          7,
        )
      );
    },
    front: (p) => dumbbellEnd(p.near.hand),
  },
  fx_Dumbbell_Floor_Press: {
    box: [-42, -92, 160, 102],
    pose: floorPress,
    muscles: ['triceps', 'pecho'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'En el piso, con los brazos estirados.',
      'Baja hasta que los brazos toquen el piso.',
      'Haz una pausa.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.6, 0.7, 1.2],
    ),
    behind: () => mat(-34, 112),
    front: (p) => dumbbellEnd(p.near.hand),
  },
  ex_press_frances: {
    box: [-58, -132, 174, 142],
    pose: skullCrusher,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.sh, p.hip],
    timeline: reps(
      'Mancuernas sobre los hombros.',
      'Dobla solo los codos y baja las pesas.',
      'Quedan a los lados de la cabeza.',
      'Estira los brazos sin mover los codos.',
      [0.6, 1.6, 0.4, 1.2],
    ),
    behind: flat,
    top: (p) => dumbbell(p.near.hand, 90 - angle(p.near.elb, p.near.hand)),
  },
  fx_Speed_Band_Overhead_Triceps: {
    box: [-76, -212, 154, 220],
    pose: overheadTriceps,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: reps(
      'Pisa la liga; manos detrás de la cabeza.',
      'Estira los brazos hacia el techo.',
      'Los codos no se mueven.',
      'Baja lento.',
    ),
    behind: (p) => floor(-60, 60) + line([[-6, 2], p.near.hand], 'band', 3),
  },
  fx_Tricep_Dumbbell_Kickback: {
    box: [-86, -160, 164, 168],
    pose: kickback,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.sh, p.near.ank],
    timeline: reps(
      'Torso inclinado y codos pegados al cuerpo.',
      'Estira los brazos hacia atrás.',
      'Los codos no se mueven.',
      'Regresa lento.',
    ),
    behind: () => floor(-70, 66),
    top: (p) => dumbbell(p.near.hand, 90 - angle(p.near.elb, p.near.hand)),
  },
  'fx_Kettlebell_One-Legged_Deadlift': {
    box: [-118, -186, 194, 194],
    pose: oneLeg,
    muscles: ['femoral', 'gluteo'],
    anchors: (p) => [p.near.ank],
    timeline: reps(
      'De pie sobre una pierna, pesa del mismo lado.',
      'Inclínate estirando la otra pierna atrás.',
      'Espalda recta y cadera pareja.',
      'Sube apretando el glúteo.',
      [0.6, 1.8, 0.6, 1.5],
    ),
    behind: () => floor(-104, 66),
    front: (p) => kettle(p.near.hand),
  },
  fx_Band_Good_Morning: {
    box: STANDING,
    pose: goodMorning,
    muscles: ['femoral', 'gluteo'],
    anchors: feet,
    timeline: reps(
      'Pisa la liga y pásala detrás del cuello.',
      'Lleva la cadera atrás, con la espalda recta.',
      'Detente al sentir el estiramiento.',
      'Sube apretando los glúteos.',
      [0.6, 1.9, 0.5, 1.5],
    ),
    behind: () => floor(-60, 70),
    front: (p) =>
      line(
        [[6, 1.5], nearChest(p.hip, p.sh, 6, 9), move(p.sh, angle(p.hip, p.sh), 7), nearChest(p.hip, p.sh, -4, -8)],
        'band',
        3.2,
      ),
  },
  fx_Dumbbell_Lunges: {
    box: [-72, -186, 166, 194],
    pose: lunge,
    muscles: ['cuadriceps', 'gluteo'],
    working: (s) => (s < 0 ? 'far' : 'near'),
    anchors: (p) => [toeOf(p.near.ank[0] < p.far.ank[0] ? p.near : p.far)],
    timeline: [
      [0.6, 0, 0, 'De pie, con una mancuerna en cada mano.'],
      [1.2, 0, 0.5, 'Da un paso largo al frente.'],
      [1.3, 0.5, 1, 'Baja la rodilla de atrás cerca del piso.'],
      [0.5, 1, 1, 'Torso recto y rodilla sobre el pie.'],
      [1.8, 1, 0, 'Empuja con el pie de adelante para regresar.'],
      [0.4, 0, 0, 'Cambia de pierna.'],
      [1.2, 0, -0.5, 'Da el paso con la otra pierna.'],
      [1.3, -0.5, -1, 'Baja la rodilla de atrás cerca del piso.'],
      [0.5, -1, -1, 'Torso recto y rodilla sobre el pie.'],
      [1.8, -1, 0, 'Empuja con el pie de adelante para regresar.'],
    ],
    behind: (p) => floor(-60, 86) + dumbbell([p.far.hand[0] + 4, p.far.hand[1] + 2]),
    top: (p) => dumbbell(p.near.hand),
  },
  fx_Standing_Dumbbell_Calf_Raise: {
    box: [-72, -198, 154, 206],
    pose: dumbbellCalf,
    muscles: ['pantorrilla'],
    anchors: (p) => [toeOf(p.near)],
    timeline: reps(
      'Puntas en el escalón y talones abajo.',
      'Sube los talones lo más alto que puedas.',
      'Aguanta un segundo arriba.',
      'Baja lento.',
      [0.7, 1.2, 1, 1.6],
    ),
    behind: () => floor(-60, 70) + block(7, 12, 34, 12),
    top: (p) => dumbbell(p.near.hand),
  },
  fx_Bicycling_Stationary: {
    box: [-78, -182, 176, 190],
    pose: cycling,
    muscles: ['cuadriceps'],
    anchors: (p) => [p.hip, p.near.hand],
    hold: true,
    steady: true,
    timeline: [
      [1.4, 0, 1, 'Pedal abajo: la rodilla queda casi estirada.'],
      [1.4, 0, 1, 'Pedal abajo: la rodilla queda casi estirada.'],
      [1.4, 0, 1, 'Pedalea suave, a un ritmo para platicar.'],
      [1.4, 0, 1, 'Pedalea suave, a un ritmo para platicar.'],
    ],
    behind: (p) => {
      const pedal = (ank: Point): Point => [ank[0] + 6, ank[1] - 8];
      return (
        floor(-62, 92) +
        line(
          [
            [-34, 3],
            [78, 3],
          ],
          'gear',
          5,
        ) +
        line(
          [
            [-14, 90],
            [-2, 4],
          ],
          'gear',
          6,
        ) +
        line(
          [
            [62, 4],
            [54, 112],
          ],
          'gear',
          6,
        ) +
        line(
          [
            [-4, 34],
            [58, 44],
          ],
          'gear',
          6,
        ) +
        round([60, 28], 22, 'pad', 'opacity=".55"') +
        line(
          [
            [-24, 92],
            [-2, 92],
          ],
          'pad',
          7,
        ) +
        line(
          [
            [52, 113],
            [62, 115],
          ],
          'gear',
          5,
        ) +
        line([CRANK, pedal(p.far.ank)], 'steel', 4)
      );
    },
    front: (p) => line([CRANK, [p.near.ank[0] + 6, p.near.ank[1] - 8]], 'steel', 4) + round(CRANK, 6, 'steel'),
  },
  fx_Elliptical_Trainer: {
    box: [-74, -188, 178, 196],
    pose: elliptical,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: (p) => [p.hip, p.sh],
    hold: true,
    steady: true,
    timeline: [
      [1.5, 0, 1, 'Todo el pie en el pedal y torso recto.'],
      [1.5, 0, 1, 'Todo el pie en el pedal y torso recto.'],
      [1.5, 0, 1, 'Empuja y jala las barras con ritmo parejo.'],
      [1.5, 0, 1, 'Empuja y jala las barras con ritmo parejo.'],
    ],
    behind: (p) =>
      floor(-62, 98) +
      line(
        [
          [-48, 3],
          [88, 3],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [66, 4],
          [58, 138],
        ],
        'gear',
        6,
      ) +
      round([74, 32], 20, 'pad', 'opacity=".55"') +
      block(48, 146, 20, 12, 'gear') +
      ellipticalSide(p.far, 'floor'),
    front: (p) => ellipticalSide(p.near, 'steel'),
  },
  fx_Rowing_Stationary: {
    box: [-86, -120, 222, 130],
    pose: rower,
    muscles: ['espalda', 'cuadriceps'],
    anchors: (p) => [p.near.ank],
    hold: true,
    timeline: [
      [0.5, 0, 0, 'Rodillas dobladas y brazos estirados.'],
      [0.7, 0, 1, 'Primero empujan las piernas.'],
      [0.45, 1, 2, 'Luego inclina un poco el torso atrás.'],
      [0.45, 2, 3, 'Al final, jala hacia el abdomen.'],
      [0.4, 3, 3, 'Espalda recta.'],
      [0.5, 3, 2, 'De regreso: primero los brazos.'],
      [0.5, 2, 1, 'Luego el torso.'],
      [0.9, 1, 0, 'Al final, dobla las rodillas.'],
    ],
    behind: (p) =>
      floor(-78, 128) +
      line(
        [
          [-62, 18],
          [92, 18],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [-58, 18],
          [-58, 2],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [92, 18],
          [92, 2],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [80, 18],
          [82, 50],
        ],
        'gear',
        4,
      ) +
      round([110, 40], 22, 'pad', 'opacity=".55"') +
      block(p.hip[0] - 14, 27, 28, 6, 'pad') +
      line([[102, 56], p.near.hand], 'steel', 1.4),
    top: (p) => round(p.near.hand, 3, 'steel'),
  },
  fx_Inchworm: {
    box: [-56, -186, 230, 196],
    pose: inchworm,
    muscles: ['abdomen', 'femoral'],
    anchors: () => [[0, 0]],
    hold: true,
    timeline: [
      [0.6, 0, 0, 'De pie, con los pies juntos.'],
      [1.4, 0, 1, 'Dobla la cadera y apoya las manos.'],
      [2.4, 1, 2, 'Camina con las manos hasta la plancha.'],
      [0.7, 2, 2, 'Cuerpo recto, manos bajo los hombros.'],
      [2.4, 2, 3, 'Camina con los pies hacia las manos.'],
      [1.4, 3, 4, 'Ponte de pie.'],
    ],
    behind: (_, s) => {
      // Las marcas del piso muestran que la persona avanza.
      const gone = (REACH.plank - REACH.near) * Math.max(0, Math.min(1, s - 2));
      const marks = Array.from({ length: 13 }, (_v, i) => i * 20 - 40 - (gone % 20)).filter((x) => x > -44 && x < 166);
      return (
        floor(-50, 168) +
        marks
          .map((x) =>
            line(
              [
                [x, -1],
                [x - 4, -6],
              ],
              'floor',
              1.6,
            ),
          )
          .join('')
      );
    },
  },
  ex_colgarse: {
    box: [-84, -224, 168, 232],
    pose: hang(11, 3),
    muscles: ['espalda'],
    anchors: (p) => [p.near.hand],
    hold: true,
    steadyAt: 3,
    timeline: [
      [0.8, 0, 0, 'Cuélgate con los brazos rectos.'],
      [1, 0, 1, 'Baja los hombros, lejos de las orejas.'],
      [3, 1, 1, 'Respira y aguanta sin balancearte.'],
      [0.8, 1, 0, 'Al terminar, baja con los pies al banco.'],
    ],
    behind: () => rig,
    top: grip,
  },
  ex_dominada_escapular: {
    box: [-84, -224, 168, 232],
    pose: hang(11, -1),
    muscles: ['espalda'],
    anchors: (p) => [p.near.hand],
    timeline: reps(
      'Cuélgate con los brazos rectos.',
      'Junta los omóplatos: el cuerpo sube un poco.',
      'Los codos no se doblan.',
      'Regresa lento.',
      [0.7, 1, 1, 1.3],
    ),
    behind: () => rig,
    top: grip,
  },
  ex_remo_invertido: {
    box: [-56, -112, 220, 122],
    pose: invertedRow,
    muscles: ['espalda'],
    anchors: (p) => [p.near.hand, p.near.ank],
    timeline: reps(
      'Debajo de la barra, con el cuerpo recto.',
      'Jala el pecho hacia la barra.',
      'La cadera no se cae.',
      'Baja lento hasta estirar los brazos.',
    ),
    behind: () => floor(-48, 158) + block(BAR[0] - 3, 104, 6, 104),
    top: () => round(BAR, 3.4, 'steel'),
  },
  ex_dominada_negativa: {
    box: [-84, -240, 168, 248],
    pose: negative,
    muscles: ['espalda', 'biceps'],
    anchors: (p) => [p.near.hand],
    hold: true,
    timeline: [
      [0.7, 0, 0, 'Empieza con la barbilla arriba de la barra.'],
      [4, 0, 1, 'Baja lo más lento que puedas.'],
      [0.5, 1, 1, 'Hasta estirar los brazos.'],
      [1, 1, 2, 'Apoya los pies en el banco.'],
      [1.4, 2, 3, 'Sube con las piernas, sin saltar.'],
      [0.8, 3, 4, 'Despega los pies y repite.'],
    ],
    behind: () => rig + block(12, 70, 32, 6, 'pad') + block(15, 64, 4, 64) + block(37, 64, 4, 64),
    top: grip,
  },
  'fx_Chin-Up': {
    box: [-84, -240, 168, 248],
    pose: pullup,
    muscles: ['espalda', 'biceps'],
    anchors: (p) => [p.near.hand],
    timeline: reps(
      'Cuélgate con las palmas hacia ti.',
      'Jala con los codos hacia abajo.',
      'La barbilla pasa la barra.',
      'Baja lento hasta estirar los brazos.',
      [0.7, 1.4, 0.5, 1.9],
    ),
    behind: () => rig,
    top: grip,
  },
};
