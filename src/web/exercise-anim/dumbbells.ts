import {
  BONES,
  angle,
  armAt,
  armTo,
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
  cord,
  cos,
  dumbbell3,
  legIk,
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
  STANDING,
  bench,
  benchPress,
  block,
  both,
  dumbbell,
  dumbbellEnd,
  feet,
  floor,
  legs,
  line,
  onToes,
  squat,
  squatWith,
  toeOf,
  type Move,
} from './moves';
import { bentRow, inclinePress, nearChest, overheadTriceps, reps } from './moves-more';
import {
  FRONT,
  PRESS,
  RIGHT,
  SEAT,
  STAND,
  TALL,
  UP,
  V,
  build,
  feet as feet3,
  fly,
  onHip,
  post,
  press,
  seatLeg,
  standLeg,
  standing,
  views,
  type Frame,
  type TurnMove,
} from './moves3';
import { arm3, lateral } from './stretches';

/** Resto de ejercicios con mancuernas. */

type Timeline = Move['timeline'];
const curlReps = (start: string, back = 'Baja lento hasta estirar los brazos.'): Timeline =>
  reps(start, 'Sube sin mover los codos.', 'Aprieta el bíceps.', back, [0.6, 1.2, 0.4, 1.6]);
const alternating = (start: string, go: string, other: string, back = 'Baja lento.'): Timeline => [
  [0.5, 0, 0, start],
  [1.1, 0, 1, go],
  [0.3, 1, 1, 'Aprieta el bíceps.'],
  [1.3, 1, 0, back],
  [1.1, 0, -1, other],
  [0.3, -1, -1, 'Aprieta el bíceps.'],
  [1.3, -1, 0, back],
];
const far = (p: Point): Point => [p[0] + 4, p[1] + 2];
/** Agarre de martillo: la mancuerna queda atravesada al antebrazo. */
const hammer = (l: Side, shift = false) => dumbbell(shift ? far(l.hand) : l.hand, 90 - angle(l.elb, l.hand));
const endOn = (l: Side, shift = false) => dumbbellEnd(shift ? far(l.hand) : l.hand);

/* ── Curls ── */

const UPPER = -93,
  OPEN = -89,
  SHUT = 44;
const curlArm = (sh: Point, s: number, upper = UPPER, open = OPEN, shut = SHUT) =>
  armAt(sh, upper, mix(open, shut, Math.max(0, s)));
export const standCurl = (s: number): Pose => {
  const { hip, ...leg } = legs(1, 2);
  const sh = move(hip, 90, BONES.torso);
  return { hip, sh, head: 0, ...both({ ...leg, ...curlArm(sh, s) }) };
};
/** Sube un brazo y luego el otro. */
const alternate =
  (pose: (s: number) => Pose) =>
  (s: number): Pose => ({ ...pose(s), far: pose(-s).far });
const seatBench = () => bench(-34, 38, 66);
const seatCurl = (s: number): Pose => {
  const hip: Point = [0, 48],
    sh = move(hip, 90, BONES.torso);
  return { hip, sh, head: 0, ...both({ ...legTo(hip, [44, 7]), ...curlArm(sh, s) }) };
};
const RECLINE = 118;
const inclineCurl = (s: number): Pose => {
  const hip: Point = [16, 50],
    sh = move(hip, RECLINE, BONES.torso);
  // El brazo cuelga detrás del torso: ahí el bíceps empieza estirado.
  return { hip, sh, head: -8, ...both({ ...legTo(hip, [58, 7]), ...curlArm(sh, s, -91, -88, 48) }) };
};
const reclined = (p: Pose): string => {
  const d = angle(p.hip, p.sh),
    off = (q: Point) => move(q, d + 90, 14);
  return (
    floor(-64, 84) +
    line(
      [
        [-14, 46],
        [-22, 0],
      ],
      'gear',
      4.5,
    ) +
    line(
      [
        [22, 38],
        [22, 0],
      ],
      'gear',
      4.5,
    ) +
    line([off(move(p.hip, d, 0)), off(move(p.sh, d, 18))], 'pad', 7) +
    line(
      [
        [8, 37],
        [34, 37],
      ],
      'pad',
      7,
    )
  );
};
const concentration = (s: number): Pose => {
  const hip: Point = [0, 48],
    sh = move(hip, 46, BONES.torso);
  const leg = legTo(hip, [46, 7]);
  return {
    hip,
    sh,
    head: 14,
    near: { ...leg, ...curlArm(sh, s, -92, -90, 52) },
    far: { ...leg, ...armTo(sh, [44, 54]) },
  };
};
export const preacher = (s: number): Pose => {
  const { hip, ...leg } = legs(4, 8);
  const sh = move(hip, 78, BONES.torso);
  return {
    hip,
    sh,
    head: 8,
    near: { ...leg, ...armAt(sh, -48, mix(82, -40, s)) },
    far: { ...leg, ...armTo(sh, [36, 112]) },
  };
};
/** De rodillas frente al banco: solo se mueve la muñeca. */
const wristPose: Pose = (() => {
  const hip: Point = [-16, 44],
    elb: Point = [34, 49],
    sh = joint(hip, elb, BONES.torso, BONES.upper, 1);
  const knee: Point = [-16 + Math.sqrt(BONES.thigh ** 2 - 37 ** 2), 7];
  return {
    hip,
    sh,
    head: 14,
    ...both({ knee, ank: [knee[0] - BONES.shin, 7], foot: 90, elb, hand: move(elb, 0, BONES.fore) }),
  };
})();
const wristMove = (start: string, go: string): Move => ({
  box: [-56, -112, 152, 122],
  pose: () => wristPose,
  muscles: ['antebrazo'],
  anchors: (p) => [p.near.hand, p.near.elb],
  timeline: reps(start, go, 'Los antebrazos no se despegan.', 'Baja lento.', [0.5, 0.9, 0.5, 1.2]),
  behind: () => floor(-50, 90) + bench(16, 43, 66),
  top: (p, s) => {
    const palm = move(p.near.hand, mix(-48, 46, s), 8);
    return line([p.near.hand, palm], 'skin', 5.5) + dumbbellEnd(palm);
  },
});

/* ── Hombro y tríceps, de perfil ── */

export const frontRaise = (s: number): Pose => {
  const { hip, ...leg } = legs(1, 2);
  const sh = move(hip, 90, BONES.torso),
    d = mix(-76, 0, s);
  return { hip, sh, head: 0, ...both({ ...leg, ...armAt(sh, d - 2, d + 3) }) };
};
export const shrug = (s: number): Pose => {
  const { hip, ...leg } = legs(1, 2);
  const sh = move(hip, 90, BONES.torso),
    root: Point = [sh[0], sh[1] + mix(-1, 7, s)];
  return { hip, sh, armRoot: root, head: 0, ...both({ ...leg, ...armAt(root, -91) }) };
};
const overOne = (s: number): Pose => {
  const p = overheadTriceps(s);
  return { ...p, far: { ...p.far, ...armTo(p.sh, [p.hip[0] + 6, p.hip[1] + 8]) } };
};

/** Trapecio por encima del hombro: al subir, el brazo lo taparía. */
export const trapMark = (p: Pose, s: number): string =>
  `<g opacity="${(0.3 + 0.65 * s).toFixed(2)}">${line(
    [
      [p.sh[0] - 3, p.sh[1] + 13],
      [p.armRoot![0] - 5, p.armRoot![1] + 3],
    ],
    'muscle',
    7,
  )}</g>`;

/* ── Banco ── */

const flat = () => floor(-60, 108) + bench(-34, 43, 94);
const oneArmPress = (s: number): Pose => {
  const p = benchPress(s);
  return { ...p, far: { ...p.far, ...armTo(p.sh, [46, 62]) } };
};
const closePress = (s: number): Pose => {
  const p = benchPress(0),
    arm = armTo(p.sh, mixPoint([3, 108], [13, 72], s));
  return { ...p, near: { ...p.near, ...arm }, far: { ...p.far, ...arm } };
};
const declinePress = (s: number): Pose => {
  const sh: Point = [0, 44],
    hip = move(sh, 15, BONES.torso);
  return { hip, sh, head: 0, ...both({ ...legAt(hip, 12, -78, -90), ...armTo(sh, mixPoint([5, 99], [19, 62], s)) }) };
};
const bentPullover = (s: number): Pose => {
  // Solo los hombros van en el banco, que se ve de punta.
  const sh: Point = [0, 55],
    hip: Point = [Math.sqrt(BONES.torso ** 2 - 49), 48],
    d = mix(66, 138, s);
  return { hip, sh, head: 0, ...both({ ...legTo(hip, [hip[0] + 38, 7]), ...armAt(sh, d, d + 44) }) };
};
export const chestRow = (s: number): Pose => {
  const hip: Point = [-18, 66],
    sh = move(hip, 42, BONES.torso);
  const toe = onToes([-52, 0], 44);
  return {
    hip,
    sh,
    head: 14,
    ...both({
      ...legTo(hip, toe.ank, toe.foot),
      ...armTo(sh, mixPoint([sh[0], sh[1] - 55.8], nearChest(hip, sh, 32, 3), s)),
    }),
  };
};

/* ── Pierna ── */

const rearLunge = (side: number): Pose => {
  const s = Math.abs(side),
    step = Math.min(1, s * 2),
    drop = Math.max(0, s * 2 - 1);
  const hip = s < 0.5 ? mixPoint([1, 91.4], [-26, 77], step) : mixPoint([-26, 77], [-38, 52], drop);
  const sh = move(hip, mix(90, 84, step), BONES.torso),
    arm = armAt(sh, -92, -88);
  const back = onToes([mix(17, -70, step), 7 * Math.sin(Math.PI * step)], mix(0, 38, step) + 24 * drop);
  const front = { ...legTo(hip, [0, 7]), ...arm },
    rear = { ...legTo(hip, back.ank, back.foot), ...arm };
  return { hip, sh, head: 0, near: side < 0 ? rear : front, far: side < 0 ? front : rear };
};
const BOX = 38;
const stepUp = (s: number): Pose => {
  const hip: Point = [mix(-4, 17, s), mix(83, BOX + 7 + 84.4, s)];
  const sh = move(hip, mix(72, 89, s), BONES.torso),
    arm = armAt(sh, -92, -88);
  // El pie de abajo solo acompaña: el de arriba hace la fuerza.
  const lift = Math.max(0, (s - 0.1) / 0.9);
  const back: Point = [mix(-18, 12, lift), mix(7, BOX + 7, lift) + 6 * Math.sin(Math.PI * lift)];
  const reach = legTo(hip, back, mix(-90, -118, Math.sin(Math.PI * lift)));
  return { hip, sh, head: 0, near: { ...legTo(hip, [20, BOX + 7]), ...arm }, far: { ...reach, ...arm } };
};
const bulgarian = (s: number): Pose => {
  const hip = mixPoint([-12, 87], [-27, 55], s),
    sh = move(hip, mix(88, 80, s), BONES.torso),
    arm = armAt(sh, -92, -88);
  return { hip, sh, head: 0, near: { ...legTo(hip, [8, 7]), ...arm }, far: { ...legTo(hip, [-70, 51], 92), ...arm } };
};
export const seatedCalf = (s: number): Pose => {
  const hip: Point = [0, 50],
    sh = move(hip, 88, BONES.torso);
  const { ank, foot } = onToes([62, 12], mix(-14, 30, s));
  const near = legTo(hip, ank, foot);
  return {
    hip,
    sh,
    head: 0,
    near: { ...near, ...armTo(sh, move(mixPoint(hip, near.knee, 0.78), 90, 17)) },
    far: { ...legTo(hip, [46, 7]), ...armTo(sh, [34, 60]) },
  };
};
const working = (s: number) => (s < 0 ? ('far' as const) : ('near' as const));
const SEATED: Move['box'] = [-72, -136, 154, 146],
  ONBENCH: Move['box'] = [-54, -132, 170, 142];

export const DUMBBELL_SIDE: Record<string, Move> = {
  ex_curl_martillo: {
    box: STANDING,
    pose: standCurl,
    muscles: ['biceps', 'antebrazo'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: curlReps('De pie, con las palmas hacia el cuerpo.', 'Baja lento, sin girar las muñecas.'),
    behind: (p) => floor(-60, 70) + hammer(p.far, true),
    top: (p) => hammer(p.near),
  },
  fx_Dumbbell_Bicep_Curl: {
    box: STANDING,
    pose: standCurl,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: curlReps('De pie, con las palmas hacia delante.', 'Baja lento.'),
    behind: (p) => floor(-60, 70) + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Alternate_Hammer_Curl: {
    box: STANDING,
    pose: alternate(standCurl),
    muscles: ['biceps', 'antebrazo'],
    working,
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: alternating(
      'De pie, con las palmas hacia el cuerpo.',
      'Sube una mancuerna sin girar la muñeca.',
      'Ahora sube la otra.',
    ),
    behind: (p) => floor(-60, 70) + hammer(p.far, true),
    top: (p) => hammer(p.near),
  },
  fx_Dumbbell_Alternate_Bicep_Curl: {
    box: STANDING,
    pose: alternate(standCurl),
    muscles: ['biceps'],
    working,
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: alternating(
      'De pie, con las mancuernas a los lados.',
      'Sube una girando la palma hacia arriba.',
      'Ahora sube la otra.',
    ),
    behind: (p) => floor(-60, 70) + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Zottman_Curl: {
    box: STANDING,
    pose: standCurl,
    muscles: ['biceps', 'antebrazo'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: [
      [0.5, 0, 0, 'De pie, con las mancuernas a los lados.'],
      [1.2, 0, 1, 'Sube con las palmas hacia arriba.'],
      [0.9, 1, 1, 'Arriba, gira las palmas hacia abajo.'],
      [2, 1, 0, 'Baja lento con las palmas hacia abajo.'],
      [0.6, 0, 0, 'Vuelve a girar al llegar abajo.'],
    ],
    behind: (p) => floor(-60, 70) + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Seated_Dumbbell_Curl: {
    box: SEATED,
    pose: seatCurl,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.hip],
    timeline: curlReps('Sentado, con la espalda recta.', 'Baja lento.'),
    behind: (p) => floor(-60, 70) + seatBench() + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Incline_Dumbbell_Curl: {
    box: [-72, -136, 160, 146],
    pose: inclineCurl,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.hip],
    timeline: curlReps('En banco inclinado, con los brazos colgando.'),
    behind: (p) => reclined(p) + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Incline_Hammer_Curls: {
    box: [-72, -136, 160, 146],
    pose: inclineCurl,
    muscles: ['biceps', 'antebrazo'],
    anchors: (p) => [p.near.elb, p.hip],
    timeline: curlReps('En banco inclinado, palmas enfrentadas.', 'Baja lento, sin girar las muñecas.'),
    behind: (p) => reclined(p) + hammer(p.far, true),
    top: (p) => hammer(p.near),
  },
  fx_Alternate_Incline_Dumbbell_Curl: {
    box: [-72, -136, 160, 146],
    pose: alternate(inclineCurl),
    muscles: ['biceps'],
    working,
    anchors: (p) => [p.near.elb, p.hip],
    timeline: alternating(
      'En banco inclinado, con los brazos colgando.',
      'Sube una girando la palma hacia arriba.',
      'Ahora sube la otra.',
    ),
    behind: (p) => reclined(p) + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Concentration_Curls: {
    box: SEATED,
    pose: concentration,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.hip],
    timeline: reps(
      'Sentado, con el codo en la parte interna del muslo.',
      'Sube sin despegar el codo.',
      'Aprieta el bíceps.',
      'Baja lento. Al terminar, cambia de brazo.',
      [0.6, 1.2, 0.4, 1.6],
    ),
    behind: () => floor(-60, 74) + seatBench(),
    top: (p) => endOn(p.near),
  },
  fx_One_Arm_Dumbbell_Preacher_Curl: {
    box: STANDING,
    pose: preacher,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: reps(
      'Brazo apoyado y mancuerna arriba.',
      'Baja lento hasta casi estirar el brazo.',
      'El brazo no se despega del banco.',
      'Sube. Al terminar, cambia de lado.',
      [0.6, 1.6, 0.4, 1.2],
    ),
    behind: () =>
      floor(-60, 78) +
      line(
        [
          [39, 97],
          [46, 0],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [30, 1],
          [62, 1],
        ],
        'gear',
        4.5,
      ),
    front: (p) => {
      const d = angle(p.sh, p.near.elb);
      return line([move(move(p.sh, d, 4), d - 90, 11), move(move(p.sh, d, 50), d - 90, 11)], 'pad', 7);
    },
    top: (p) => endOn(p.near),
  },
  'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench': wristMove(
    'Antebrazos en el banco, palmas hacia abajo.',
    'Sube moviendo solo las muñecas.',
  ),
  'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench': wristMove(
    'Antebrazos en el banco, palmas hacia arriba.',
    'Sube moviendo solo las muñecas.',
  ),
  fx_Front_Dumbbell_Raise: {
    box: STANDING,
    pose: frontRaise,
    muscles: ['hombro'],
    anchors: feet,
    timeline: reps(
      'Mancuernas frente a los muslos.',
      'Sube los brazos al frente.',
      'Hasta la altura de los hombros.',
      'Baja lento, sin balancearte.',
    ),
    behind: (p) => floor(-60, 70) + endOn(p.far, true),
    top: (p) => endOn(p.near),
  },
  fx_Dumbbell_Shrug: {
    box: [-58, -190, 116, 136],
    closeUp: true,
    pose: shrug,
    muscles: ['cuello'],
    anchors: feet,
    timeline: reps(
      'De pie, con los brazos estirados.',
      'Sube los hombros hacia las orejas.',
      'Aguanta un segundo, sin girarlos.',
      'Baja lento.',
      [0.6, 0.9, 0.8, 1.2],
    ),
    behind: (p) => floor(-60, 70) + dumbbell(far(p.far.hand)),
    top: (p, s) => trapMark(p, s) + dumbbell(p.near.hand),
  },
  fx_Standing_Dumbbell_Triceps_Extension: {
    box: [-76, -234, 154, 242],
    pose: overheadTriceps,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: [
      [0.5, 1, 1, 'Mancuerna sobre la cabeza, con las dos manos.'],
      [1.6, 1, 0, 'Bájala detrás de la cabeza.'],
      [0.4, 0, 0, 'Codos cerca de las orejas.'],
      [1.2, 0, 1, 'Estira sin arquear la espalda.'],
    ],
    behind: () => floor(-60, 60),
    top: (p) => dumbbell(move(p.near.hand, angle(p.near.elb, p.near.hand), 9), -angle(p.near.elb, p.near.hand)),
  },
  'fx_Dumbbell_One-Arm_Triceps_Extension': {
    box: [-76, -212, 154, 220],
    pose: overOne,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: [
      [0.5, 1, 1, 'Mancuerna arriba, con el brazo estirado.'],
      [1.6, 1, 0, 'Bájala detrás de la cabeza.'],
      [0.4, 0, 0, 'El codo no se mueve.'],
      [1.2, 0, 1, 'Estira. Al terminar, cambia de lado.'],
    ],
    behind: () => floor(-60, 60),
    top: (p) => hammer(p.near),
  },
  fx_Dumbbell_Bench_Press_with_Neutral_Grip: {
    box: ONBENCH,
    pose: benchPress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Mancuernas arriba, palmas enfrentadas.',
      'Baja con los codos cerca del cuerpo.',
      'Pies firmes en el piso.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.7, 0.4, 1.2],
    ),
    behind: (p) => flat() + dumbbell(far(p.far.hand)),
    top: (p) => dumbbell(p.near.hand),
  },
  fx_One_Arm_Dumbbell_Bench_Press: {
    box: ONBENCH,
    pose: oneArmPress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Una mancuerna arriba y pies firmes.',
      'Baja lento junto al pecho.',
      'El torso no gira.',
      'Empuja. Al terminar, cambia de brazo.',
      [0.6, 1.7, 0.4, 1.2],
    ),
    behind: flat,
    front: (p) => endOn(p.near),
  },
  'fx_Close-Grip_Dumbbell_Press': {
    box: [-54, -138, 170, 148],
    pose: closePress,
    muscles: ['triceps', 'pecho'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Una mancuerna sobre el pecho, con las dos manos.',
      'Bájala con los codos cerca del cuerpo.',
      'Casi toca el pecho.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.6, 0.4, 1.2],
    ),
    behind: flat,
    top: (p) => dumbbell([p.near.hand[0], p.near.hand[1] + 4], 90),
  },
  fx_Decline_Dumbbell_Bench_Press: {
    box: [-54, -122, 176, 132],
    pose: declinePress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Banco declinado, piernas sujetas.',
      'Baja lento a los lados del pecho.',
      'Codos a unos 45 grados del cuerpo.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.7, 0.4, 1.2],
    ),
    behind: (p) => {
      const d = angle(p.sh, p.hip),
        off = (q: Point) => move(q, d - 90, 13);
      return (
        floor(-50, 112) +
        line(
          [
            [-14, 26],
            [-14, 0],
          ],
          'gear',
          4.5,
        ) +
        line(
          [
            [84, 50],
            [84, 0],
          ],
          'gear',
          4.5,
        ) +
        line([off(move(p.sh, d, -22)), off(move(p.hip, d, 36))], 'pad', 7) +
        line(
          [
            [84, 50],
            [96, 40],
          ],
          'gear',
          5,
        ) +
        block(98, 36, 12, 9, 'pad')
      );
    },
    front: (p) => endOn(p.near),
  },
  'fx_Bent-Arm_Dumbbell_Pullover': {
    box: [-82, -138, 198, 148],
    pose: bentPullover,
    muscles: ['pecho', 'espalda'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Hombros en el banco, mancuerna sobre el pecho.',
      'Llévala hacia atrás de la cabeza.',
      'Los codos no cambian de ángulo.',
      'Regresa sobre el pecho.',
      [0.6, 1.7, 0.5, 1.4],
    ),
    behind: () =>
      floor(-60, 108) +
      line(
        [
          [4, 38],
          [4, 1],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [-9, 1],
          [17, 1],
        ],
        'gear',
        4.5,
      ) +
      line(
        [
          [-7, 39.5],
          [15, 39.5],
        ],
        'pad',
        7,
      ),
    top: (p) => dumbbell(move(p.near.hand, angle(p.near.elb, p.near.hand), 6), -angle(p.near.elb, p.near.hand)),
  },
  fx_Hammer_Grip_Incline_DB_Bench_Press: {
    box: [-58, -152, 164, 162],
    pose: inclinePress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: reps(
      'Banco inclinado, palmas enfrentadas.',
      'Baja con los codos cerca del cuerpo.',
      'Pies firmes y espalda en el banco.',
      'Empuja hasta estirar los brazos.',
      [0.6, 1.7, 0.4, 1.2],
    ),
    behind: (p) => {
      const d = angle(p.hip, p.sh),
        off = (q: Point) => move(q, d + 90, 14);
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
        line([off(move(p.hip, d, 2)), off(move(p.sh, d, 24))], 'pad', 7) +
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
    top: (p) => dumbbell(p.near.hand, 30),
  },
  fx_Dumbbell_Incline_Row: {
    box: [-84, -132, 164, 142],
    pose: chestRow,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: reps(
      'Pecho apoyado y mancuernas colgando.',
      'Jala hacia los costados.',
      'Junta los omóplatos, pecho en el banco.',
      'Baja lento.',
    ),
    behind: (p) => {
      const d = angle(p.hip, p.sh),
        off = (q: Point) => move(q, d - 90, 14);
      return (
        floor(-76, 70) +
        line([off(move(p.hip, d, 26)), [16, 0]], 'gear', 4.5) +
        line(
          [
            [-4, 1],
            [34, 1],
          ],
          'gear',
          4.5,
        ) +
        line([off(move(p.hip, d, 0)), off(move(p.sh, d, -2))], 'pad', 7) +
        dumbbell(far(p.far.hand))
      );
    },
    top: (p) => dumbbell(p.near.hand),
  },
  'fx_Bent_Over_Two-Dumbbell_Row_With_Palms_In': {
    box: [-72, -164, 154, 172],
    pose: bentRow(3),
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: reps(
      'Torso inclinado, palmas enfrentadas.',
      'Jala con los codos pegados al cuerpo.',
      'Junta los omóplatos.',
      'Baja lento, con la espalda recta.',
    ),
    behind: (p) => floor(-60, 70) + dumbbell(far(p.far.hand)),
    top: (p) => dumbbell(p.near.hand),
  },
  fx_Dumbbell_Rear_Lunge: {
    box: [-104, -186, 166, 194],
    pose: rearLunge,
    muscles: ['cuadriceps', 'gluteo'],
    working,
    anchors: (p) => [p.near.ank[0] > p.far.ank[0] ? p.near.ank : p.far.ank],
    timeline: [
      [0.6, 0, 0, 'De pie, con una mancuerna en cada mano.'],
      [1.2, 0, 0.5, 'Da un paso largo hacia atrás.'],
      [1.2, 0.5, 1, 'Baja la rodilla cerca del piso, torso recto.'],
      [0.4, 1, 1, 'El peso va en el pie de adelante.'],
      [1.8, 1, 0, 'Empuja con ese pie para regresar.'],
      [0.4, 0, 0, 'Cambia de pierna.'],
      [1.2, 0, -0.5, 'Da el paso con la otra pierna.'],
      [1.2, -0.5, -1, 'Baja la rodilla cerca del piso, torso recto.'],
      [0.4, -1, -1, 'El peso va en el pie de adelante.'],
      [1.8, -1, 0, 'Empuja con ese pie para regresar.'],
    ],
    behind: (p) => floor(-96, 54) + dumbbell(far(p.far.hand)),
    top: (p) => dumbbell(p.near.hand),
  },
  fx_Dumbbell_Step_Ups: {
    box: [-72, -226, 154, 234],
    pose: stepUp,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: (p) => [p.near.ank],
    timeline: reps(
      'Todo un pie en un banco firme.',
      'Sube empujando con ese pie.',
      'Queda de pie, con el torso recto.',
      'Baja con control. Luego cambia de pierna.',
      [0.6, 1.4, 0.5, 1.7],
    ),
    behind: (p) => floor(-60, 74) + block(2, BOX, 52, BOX) + dumbbell(far(p.far.hand)),
    top: (p) => dumbbell(p.near.hand),
  },
  ex_sentadilla_bulgara: {
    box: [-104, -176, 160, 184],
    pose: bulgarian,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: (p) => [p.near.ank, p.far.ank],
    timeline: reps(
      'Empeine de atrás en el banco, paso largo.',
      'Baja recto, con el peso adelante.',
      'Muslo casi paralelo al piso.',
      'Sube con el pie de adelante.',
      [0.6, 1.7, 0.5, 1.4],
    ),
    behind: (p) => floor(-96, 50) + bench(-98, 41, 44) + dumbbell(far(p.far.hand)),
    top: (p) => dumbbell(p.near.hand),
  },
  fx_Dumbbell_Squat_To_A_Bench: squat(
    squatWith(9, (b) => armAt(b.sh, -90)),
    'De espaldas a un banco, con las mancuernas.',
    {
      timeline: [
        [0.6, 0, 0, 'De espaldas a un banco, con las mancuernas.'],
        [2, 0, 1, 'Baja la cadera hasta tocar el banco.'],
        [0.5, 1, 1, 'Tócalo sin dejarte caer.'],
        [1.4, 1, 0, 'Sube empujando el piso con los talones.'],
      ],
      behind: (p) => bench(-58, 34, 52) + dumbbell(far(p.far.hand)),
      top: (p) => dumbbell(p.near.hand),
    },
  ),
  'fx_Dumbbell_Seated_One-Leg_Calf_Raise': {
    box: SEATED,
    pose: seatedCalf,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.hip, toeOf(p.near)],
    timeline: reps(
      'Punta en un escalón y mancuerna en el muslo.',
      'Sube el talón lo más alto que puedas.',
      'Aguanta un segundo arriba.',
      'Baja lento. Al terminar, cambia de pierna.',
      [0.7, 1.1, 0.9, 1.5],
    ),
    behind: () => floor(-60, 78) + seatBench() + block(52, 12, 22, 12),
    front: (p) => dumbbell(move(mixPoint(p.hip, p.near.knee, 0.78), 90, 14)),
  },
};
/* ── De frente o en diagonal ── */

const w = {
  front: V(72, 10),
  side: V(50, 14),
  seat: V(56, 12),
  head: V(-52, 26),
  prone: V(58, 16),
  incline: V(54, 20),
  wide: V(74, 10),
  curl: V(74, 8),
};
const both3 = (p: Pose3, along: Vec | ((k: 1 | -1) => Vec), view: TurnMove['view']): Piece[] =>
  (['R', 'L'] as const).map((x) =>
    dumbbell3(p[x].hand, typeof along === 'function' ? along(x === 'R' ? 1 : -1) : along, view),
  );
/** Brazo casi recto que sube hacia un plano: 0 = al costado, 90 = al frente. */
export const raised = (sh: Vec, k: 1 | -1, deg: number, plane: number) => {
  const dir = (d: number): Vec => [sin(d) * sin(plane), -cos(d), sin(d) * cos(plane) * k];
  return armDir(sh, dir(deg - 3), dir(deg + 7 * (deg / 90)));
};
const seated = (arm: Parameters<typeof build>[2]) => build(SEAT, seatLeg, arm);
export const stool = (view: TurnMove['view'], back = false): Piece[] => [
  solid(
    [
      [[-14, 42, 9], 3],
      [[-14, 42, -9], 3],
      [[24, 42, 9], 3],
      [[24, 42, -9], 3],
    ],
    view,
    'pad',
    -12,
  ),
  ...(back
    ? [
        solid(
          [
            [[-16, 48, 9], 3],
            [[-16, 48, -9], 3],
            [[-22, 98, 9], 3],
            [[-22, 98, -9], 3],
          ],
          view,
          'pad',
          -26,
        ),
      ]
    : []),
  cord(
    [
      [2, 39, 0],
      [2, 1, 0],
    ],
    view,
    'gear',
    5,
    -24,
  ),
  cord(
    [
      [-18, 1, 0],
      [24, 1, 0],
    ],
    view,
    'gear',
    5,
    -24,
  ),
];
const RAISE = (start: string): Timeline =>
  reps(start, 'Sube los brazos hacia los lados.', 'Hasta la altura de los hombros.', 'Baja lento, sin balancearte.');
export const oneSide = (s: number): Pose3 =>
  standing((sh, k) => (k === 1 ? raised(sh, 1, mix(8, 88, s), 6) : arm3(sh, [16, 104, -44], [-0.4, -0.6, -1])));
const cuban = (s: number): Pose3 => {
  const turn = mix(-84, 88, Math.min(1, s)),
    up = Math.max(0, s - 1);
  return standing((sh, k) => {
    const elbow: Vec = [mix(0.12, 0.06, up), mix(-0.05, 0.92, up), k * mix(1, 0.34, up)];
    return armDir(sh, elbow, unit([cos(turn) * (1 - up), sin(turn), -0.06 * k * up]));
  });
};
const arnold = (s: number): Pose3 =>
  seated((sh, k) => {
    const h = mixVec([19, 104, 13], [2, 157, 20], s);
    return armIk(sh, [h[0], h[1], h[2] * k], [mix(1, 0.2, s), -0.9, mix(0.1, 0.7, s) * k]);
  });
const onePress = (s: number): Pose3 =>
  standing((sh, k) =>
    k === 1 ? armIk(sh, mixVec([4, 145, 32], [2, 196, 20], s), [0.4, -1, 0.5]) : onHip(STAND)(sh, -1),
  );
const sideBend = (s: number): Pose3 => {
  const p = lateral(s);
  const hang = armDir(shoulderOf(p, 'R'), [0.02, -1, 0.1]);
  return {
    ...p,
    top: [0, cos(24 * s), sin(24 * s)],
    R: { ...p.R, ...hang },
    L: { ...p.L, ...arm3(shoulderOf(p, 'L'), add(add(p.pelvis, p.right, -15), [3, 8, 0]), [-0.4, 0, -1]) },
  };
};
const crossCurl = (s: number): Pose3 =>
  standing((sh, k) => {
    const u = Math.max(0, s * k);
    return u === 0
      ? armDir(sh, [0.03, -1, 0.1 * k], [0.1, -1, 0.04 * k])
      : armDir(
          sh,
          [0.03 + 0.12 * u, -1, 0.1 * k],
          unit([0.1 + 0.9 * sin(100 * u), -cos(128 * u), (0.04 - 0.62 * u) * k]),
        );
  });
const frontOrSide = (s: number): Pose3 => standing((sh, k) => raised(sh, k, mix(8, 88, Math.abs(s)), s > 0 ? 88 : 6));
const plie = (s: number): Pose3 => {
  const pelvis: Vec = [mix(0, -6, s), mix(86, 56, s), 0];
  const f: Frame = {
    pelvis,
    chest: add(pelvis, [sin(mix(1, 8, s)), cos(mix(1, 8, s)), 0], BONES.torso),
    right: RIGHT,
    top: UP,
  };
  return build(
    f,
    (hip, k) => legIk(hip, [0, 7, 34 * k], [0.7, 0, k], unit([0.75, 0, 0.66 * k])),
    (sh, k) => arm3(sh, [16, f.chest[1] - 53, 3 * k], [-0.3, 0, k]),
  );
};
const LYING: Frame = { pelvis: [50, 54, 0], chest: [0, 54, 0], right: RIGHT, top: [-1, 0.05, 0] };
const flyArm = (sh: Vec, k: 1 | -1, deg: number, tilt = 0) =>
  armDir(
    sh,
    [sin(tilt), cos(deg - 8) * cos(tilt), sin(deg - 8) * k],
    [sin(tilt), cos(deg - 26) * cos(tilt), sin(deg - 26) * k],
  );
const flatFly = (s: number): Pose3 =>
  build(
    LYING,
    (hip, k) => legIk(hip, [84, 7, 16 * k], [0.4, 1, 0], [1, 0, 0.2 * k]),
    (sh, k) => flyArm(sh, k, mix(4, 92, s)),
  );
const SLOPE: Frame = {
  pelvis: [40, 52, 0],
  chest: add([40, 52, 0], [-cos(30), sin(30), 0], BONES.torso),
  right: RIGHT,
  top: unit([-0.8, 0.6, 0]),
};
const slopeFly = (s: number): Pose3 =>
  build(
    SLOPE,
    (hip, k) => legIk(hip, [78, 7, 16 * k], [0.4, 1, 0], [1, 0, 0.2 * k]),
    (sh, k) => flyArm(sh, k, mix(4, 92, s), 8),
  );
const PRONE: Frame = { pelvis: [-34, 62, 0], chest: [16, 62, 0], right: RIGHT, top: unit([1, 0.25, 0]) };
const proneLeg = (hip: Vec, k: 1 | -1) => legIk(hip, [-104, 16, 12 * k], [0, -1, 0], [0.62, -0.78, 0]);
const plank3 = (a: Vec, b: Vec, view: TurnMove['view'], bias: number): Piece =>
  solid(
    [
      [add(a, RIGHT, 9), 3],
      [add(a, RIGHT, -9), 3],
      [add(b, RIGHT, 9), 3],
      [add(b, RIGHT, -9), 3],
    ],
    view,
    'pad',
    bias,
  );
/** Agarre de martillo: la mancuerna va atravesada al antebrazo, con el pulgar hacia arriba. */
const hammer3 = (p: Pose3, view: TurnMove['view']): Piece[] =>
  (['R', 'L'] as const).map((x) => {
    const f = unit(add(p[x].hand, p[x].elb, -1)),
      flat = Math.hypot(f[0], f[2]) || 1;
    return dumbbell3(p[x].hand, [(-f[1] * f[0]) / flat, flat, (-f[1] * f[2]) / flat], view);
  });

export const DUMBBELL_TURN: Record<string, TurnMove> = {
  ex_elev_laterales: {
    box: TALL,
    view: w.front,
    pose: (s) => standing((sh, k) => raised(sh, k, mix(8, 88, s), 6)),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.front),
    timeline: RAISE('De pie, con las mancuernas a los lados.'),
    props: (p) => both3(p, FRONT, w.front),
  },
  fx_Seated_Side_Lateral_Raise: {
    box: [-92, -148, 184, 164],
    view: w.front,
    pose: (s) => seated((sh, k) => raised(sh, k, mix(10, 88, s), 6)),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 34, w.front),
    timeline: RAISE('Sentado, con las mancuernas a los lados.'),
    props: (p) => [...stool(w.front), ...both3(p, FRONT, w.front)],
  },
  'fx_One-Arm_Side_Laterals': {
    box: TALL,
    view: w.front,
    pose: oneSide,
    muscles: ['hombro-der'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.front),
    timeline: reps(
      'Sujétate de algo firme con una mano.',
      'Sube el otro brazo hacia un lado.',
      'Hasta la altura del hombro.',
      'Baja lento. Al terminar, cambia de brazo.',
    ),
    props: (p) => [post(16, -48, 128, w.front), dumbbell3(p.R.hand, FRONT, w.front)],
  },
  fx_Alternating_Deltoid_Raise: {
    box: TALL,
    view: w.side,
    pose: frontOrSide,
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.side),
    timeline: [
      [0.5, 0, 0, 'De pie, con las mancuernas a los lados.'],
      [1.2, 0, 1, 'Súbelas al frente hasta los hombros.'],
      [0.4, 1, 1, 'Codos un poco doblados.'],
      [1.4, 1, 0, 'Baja lento.'],
      [1.2, 0, -1, 'Ahora súbelas hacia los lados.'],
      [0.4, -1, -1, 'Codos un poco doblados.'],
      [1.4, -1, 0, 'Baja lento.'],
    ],
    props: (p, s) => both3(p, (k) => unit([1 - Math.max(0, s), 0, -Math.max(0, s) * k]), w.side),
  },
  fx_Dumbbell_Scaption: {
    box: TALL,
    view: w.front,
    pose: (s) => standing((sh, k) => raised(sh, k, mix(8, 92, s), 38)),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.front),
    timeline: reps(
      'De pie, con los pulgares hacia arriba.',
      'Sube los brazos en diagonal, como una Y.',
      'Hasta la altura de los hombros.',
      'Baja lento.',
    ),
    props: (p, s) => both3(p, unit([1 - s, 1.2 * s, 0]), w.front),
  },
  fx_Cuban_Press: {
    box: [-96, -222, 192, 238],
    view: w.front,
    pose: cuban,
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.front),
    hold: true,
    timeline: [
      [0.6, 0, 0, 'Codos a la altura de los hombros.'],
      [1.2, 0, 1, 'Gira los antebrazos hacia arriba.'],
      [0.3, 1, 1, 'Los codos no se mueven.'],
      [1.1, 1, 2, 'Empuja sobre la cabeza.'],
      [0.3, 2, 2, 'Usa poco peso.'],
      [1.2, 2, 1, 'Regresa por el mismo camino.'],
      [1.3, 1, 0, 'Gira hacia abajo, lento.'],
    ],
    props: (p) => both3(p, RIGHT, w.front),
  },
  fx_Arnold_Dumbbell_Press: {
    box: [-86, -188, 184, 204],
    view: w.seat,
    pose: arnold,
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 34, w.seat),
    timeline: reps(
      'Mancuernas al frente, palmas hacia ti.',
      'Empuja mientras giras las palmas.',
      'Brazos estirados, palmas al frente.',
      'Baja girando de regreso.',
      [0.6, 1.5, 0.5, 1.7],
    ),
    props: (p, s) => [...stool(w.seat, true), ...both3(p, (k) => [-sin(180 * s), 0, cos(180 * s) * k], w.seat)],
  },
  fx_Seated_Dumbbell_Press: {
    box: [-86, -188, 184, 204],
    view: views.seat,
    pose: press([2, 107, 34], [2, 157, 24], SEAT, seatLeg),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 34, views.seat),
    timeline: PRESS,
    props: (p) => [...stool(views.seat, true), ...both3(p, RIGHT, views.seat)],
  },
  'fx_Dumbbell_One-Arm_Shoulder_Press': {
    box: [-96, -222, 192, 238],
    view: w.front,
    pose: onePress,
    muscles: ['hombro-der'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.front),
    timeline: reps(
      'Una mancuerna a la altura del hombro.',
      'Empuja hasta estirar el brazo.',
      'El torso no se inclina.',
      'Baja lento. Al terminar, cambia de brazo.',
    ),
    props: (p) => [dumbbell3(p.R.hand, RIGHT, w.front)],
  },
  'fx_Standing_Palms-In_Dumbbell_Press': {
    box: [-96, -222, 192, 238],
    view: w.side,
    pose: press([10, 146, 24], [3, 196, 19], STAND, standLeg),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.side),
    timeline: reps(
      'Mancuernas en los hombros, palmas enfrentadas.',
      'Empuja hasta estirar los brazos.',
      'Aprieta el abdomen.',
      'Baja lento a los hombros.',
    ),
    props: (p) => both3(p, FRONT, w.side),
  },
  fx_Dumbbell_Side_Bend: {
    box: TALL,
    view: V(90, 8),
    pose: sideBend,
    muscles: ['flanco-izq'],
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, V(90, 8)),
    timeline: reps(
      'Mancuerna en una mano, la otra en la cintura.',
      'Inclínate hacia el lado de la mancuerna.',
      'Sin girar el torso.',
      'Regresa. Al terminar, cambia de lado.',
    ),
    props: (p) => [dumbbell3(p.R.hand, FRONT, V(90, 8))],
  },
  fx_Cross_Body_Hammer_Curl: {
    box: TALL,
    view: w.curl,
    pose: crossCurl,
    muscles: ['biceps-der', 'antebrazo-der'],
    active: (s) => (s < 0 ? ['biceps-izq', 'antebrazo-izq'] : ['biceps-der', 'antebrazo-der']),
    anchors: feet3,
    ground: shadow(4, 0, 26, 32, w.curl),
    timeline: alternating(
      'De pie, con las palmas hacia el cuerpo.',
      'Sube una hacia el hombro contrario.',
      'Ahora la otra, cruzando el cuerpo.',
    ),
    props: (p) => hammer3(p, w.curl),
  },
  fx_Plie_Dumbbell_Squat: {
    box: TALL,
    view: w.wide,
    pose: plie,
    muscles: ['piernas', 'aductor-der', 'aductor-izq'],
    anchors: feet3,
    ground: shadow(4, 0, 34, 50, w.wide),
    timeline: reps(
      'Pies muy abiertos, puntas hacia afuera.',
      'Baja recto, rodillas hacia las puntas.',
      'Muslos casi paralelos al piso.',
      'Sube apretando los glúteos.',
      [0.6, 1.7, 0.5, 1.4],
    ),
    props: (p) => [dumbbell3(add(mixVec(p.R.hand, p.L.hand, 0.5), [0, -10, 0]), UP, w.wide)],
  },
  ex_aperturas: {
    box: [-92, -118, 188, 156],
    view: w.head,
    pose: flatFly,
    muscles: ['pecho'],
    anchors: feet3,
    ground: shadow(30, 0, 70, 36, w.head),
    timeline: reps(
      'Mancuernas arriba, palmas enfrentadas.',
      'Abre los brazos en arco.',
      'Hasta la altura del pecho.',
      'Cierra apretando el pecho.',
      [0.6, 1.6, 0.4, 1.3],
    ),
    props: (p) => [
      plank3([-34, 40, 0], [60, 40, 0], w.head, -40),
      cord(
        [
          [-24, 37, 0],
          [-24, 1, 0],
        ],
        w.head,
        'gear',
        5,
        -50,
      ),
      cord(
        [
          [50, 37, 0],
          [50, 1, 0],
        ],
        w.head,
        'gear',
        5,
        -50,
      ),
      ...both3(p, FRONT, w.head),
    ],
  },
  fx_Incline_Dumbbell_Flyes: {
    box: [-96, -150, 192, 184],
    view: w.incline,
    pose: slopeFly,
    muscles: ['pecho'],
    anchors: feet3,
    ground: shadow(34, 0, 62, 36, w.incline),
    timeline: reps(
      'Banco inclinado, palmas enfrentadas.',
      'Abre los brazos en arco.',
      'Codos un poco doblados.',
      'Cierra apretando el pecho.',
      [0.6, 1.6, 0.4, 1.3],
    ),
    props: (p) => [
      plank3(add(SLOPE.chest, [-26, -1, 0]), add(SLOPE.pelvis, [-6, -14, 0]), w.incline, -40),
      plank3([34, 38, 0], [56, 38, 0], w.incline, -40),
      cord(
        [
          [-4, 50, 0],
          [-10, 1, 0],
        ],
        w.incline,
        'gear',
        5,
        -50,
      ),
      cord(
        [
          [46, 36, 0],
          [46, 1, 0],
        ],
        w.incline,
        'gear',
        5,
        -50,
      ),
      ...both3(p, FRONT, w.incline),
    ],
  },
  fx_Lying_Rear_Delt_Raise: {
    box: [-110, -112, 214, 138],
    view: w.prone,
    pose: fly(PRONE, proneLeg, 6, 84),
    muscles: ['hombros'],
    anchors: feet3,
    ground: shadow(-24, 0, 78, 36, w.prone),
    timeline: reps(
      'Boca abajo en el banco, brazos colgando.',
      'Abre los brazos hacia los lados.',
      'Hasta la altura de los hombros.',
      'Baja lento, sin despegar el pecho.',
    ),
    props: (p) => [
      plank3([-52, 48, 0], [36, 48, 0], w.prone, -10),
      cord(
        [
          [-44, 45, 0],
          [-44, 1, 0],
        ],
        w.prone,
        'gear',
        5,
        -24,
      ),
      cord(
        [
          [26, 45, 0],
          [26, 1, 0],
        ],
        w.prone,
        'gear',
        5,
        -24,
      ),
      ...both3(p, FRONT, w.prone),
    ],
  },
};
