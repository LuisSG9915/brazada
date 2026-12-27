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
  cord,
  cos,
  hipOf,
  legIk,
  mixVec,
  shadow,
  shoulderOf,
  sin,
  size,
  sub,
  trail3,
  unit,
  type Pose3,
  type Vec,
} from './body3';
import {
  KNEE_HIP,
  KNEE_SH,
  STANDING,
  block,
  both,
  bridge,
  feet,
  floor,
  legs,
  line,
  mat,
  onToes,
  support,
  toeOf,
  type Move,
} from './moves';
import {
  DOWN,
  FRONT,
  RIGHT,
  STAND,
  TALL,
  UP,
  V,
  build,
  feet as feet3,
  level,
  onHip,
  openArms,
  post,
  relaxed,
  sideways,
  standLeg,
  standing,
  upright,
  type Arm,
  type Frame,
  type Leg,
  type TurnMove,
} from './moves3';

/** Estiramientos y movilidad: la mayoría llega a una postura y la sostiene. */

type Timeline = Move['timeline'];
/** Entra, sostiene y sale. Con el tiempo corriendo se queda en la postura (`steadyAt`). */
export const held = (
  start: string,
  go: string,
  hold: string,
  back = 'Regresa lento. A la mitad, cambia de lado.',
): { timeline: Timeline; steadyAt: number; hold: true } => ({
  timeline: [
    [0.7, 0, 0, start],
    [1.4, 0, 1, go],
    [2.8, 1, 1, hold],
    [1.3, 1, 0, back],
  ],
  steadyAt: 3,
  hold: true,
});
/** Repite el mismo tramo sin parar. */
export const loop = (seconds: number, texts: string[]): { timeline: Timeline; steady: true; hold: true } => ({
  timeline: texts.map((t) => [seconds, 0, 1, t]),
  steady: true,
  hold: true,
});

/* ── De perfil ── */

const REACH = BONES.upper + BONES.fore - 0.1;
/** Mano hacia un punto, sin pasar del largo del brazo. */
export const armNear = (sh: Point, to: Point, out = false) =>
  armTo(sh, move(sh, angle(sh, to), Math.min(REACH, distance(sh, to))), out);
export const legNear = (hip: Point, ank: Point, foot = -90) =>
  legTo(hip, move(hip, angle(hip, ank), Math.min(BONES.thigh + BONES.shin - 0.05, distance(hip, ank))), foot);
export const LYING: Move['box'] = [-86, -108, 188, 120];
export const lieMat = () => mat(-80, 94);
export const LIE_HIP: Point = [0, 11],
  LIE_SH: Point = [-50, 11];
/** Boca arriba, con la cabeza a la izquierda; las manos sujetan el muslo de la pierna cercana si se pide. */
const lying = (
  near: { knee: Point; ank: Point; foot: number },
  far: { knee: Point; ank: Point; foot: number },
  holdAt?: (near: { knee: Point }) => Point,
): Pose => {
  const arm = holdAt ? armNear(LIE_SH, holdAt(near)) : armAt(LIE_SH, -5);
  return { hip: LIE_HIP, sh: LIE_SH, head: 0, near: { ...near, ...arm }, far: { ...far, ...arm } };
};
const flatLeg = legAt(LIE_HIP, -2, -2, 0);
export const bentLeg = legTo(LIE_HIP, [36, 7]);
const behindThigh =
  (u: number) =>
  ({ knee }: { knee: Point }): Point =>
    move(mixPoint(LIE_HIP, knee, u), angle(LIE_HIP, knee) - 90, 6);
const lieAnchors = (p: Pose): Point[] => [p.hip, p.sh, p.far.ank];

const wallCalf = (s: number): Pose => {
  const hip: Point = [mix(6, 20, s), mix(87.5, 81.3, s)];
  const sh = move(hip, mix(84, 70, s), BONES.torso);
  const arm = armNear(sh, [64, 134]);
  return { hip, sh, head: 0, near: { ...legNear(hip, [-20, 7]), ...arm }, far: { ...legNear(hip, [32, 7]), ...arm } };
};
const wallLean = (s: number): Pose => {
  const d = mix(82, 71, s);
  const ank: Point = [0, 7],
    knee = move(ank, d, BONES.shin),
    hip = move(knee, d, BONES.thigh),
    sh = move(hip, d, BONES.torso);
  // Los antebrazos quedan apoyados en la pared.
  const x = 62,
    dx = x - 4 - sh[0];
  const elb: Point = [x - 4, sh[1] + Math.sqrt(Math.max(0, BONES.upper ** 2 - dx * dx)) * mix(-0.2, 1, s)];
  const fixed = move(sh, angle(sh, elb), BONES.upper);
  return { hip, sh, head: 0, ...both({ knee, ank, foot: -90, elb: fixed, hand: move(fixed, 88, BONES.fore) }) };
};
const cat = (s: number): Pose => ({
  hip: KNEE_HIP,
  sh: KNEE_SH,
  head: mix(6, -46, s),
  arch: mix(-2, 13, s),
  ...both({ ...legAt(KNEE_HIP, -90, -180, 90), ...support }),
});
const child = (s: number): Pose => {
  const knee = move([-42, 6], 0, BONES.shin);
  const seat: Point = move(knee, 180 - 24.5, BONES.thigh);
  const sh = move(seat, mix(84, -6, s), BONES.torso);
  const arm = armNear(sh, mixPoint([-6, 22], [66, 4], s));
  return {
    hip: seat,
    sh,
    head: mix(0, -16, s),
    arch: mix(0, 7, s),
    ...both({ knee, ank: [-42, 6], foot: 90, ...arm }),
  };
};
const SIT_HIP: Point = [0, 11];
const chinDown = (s: number): Pose => {
  const sh = move(SIT_HIP, 92, BONES.torso);
  const head = mix(0, -44, s);
  const nape = move(move(move(sh, 92 + head * 0.4, 9), 92 + head, 12), 92 + head + 90, 7);
  return {
    hip: SIT_HIP,
    sh,
    head,
    arch: mix(0, 3, s),
    ...both({ ...legAt(SIT_HIP, -2, -2, 0), ...armNear(sh, nape, true) }),
  };
};
const swingArms = (s: number): Pose => {
  const { hip, ...leg } = legs(2, 3);
  const sh = move(hip, 90, BONES.torso),
    d = mix(-94, 88, s);
  return { hip, sh, head: 0, ...both({ ...leg, ...armAt(sh, d, d + 3) }) };
};
const swingLeg = (s: number): Pose => {
  const { hip, ...leg } = legs(1, 2);
  const sh = move(hip, 90, BONES.torso);
  const d = -90 + (s > 0 ? 62 * s : 30 * s);
  return {
    hip,
    sh,
    head: 0,
    near: { ...legAt(hip, d + 1, d - 3), ...armAt(sh, -96, -80) },
    far: { ...leg, ...armNear(sh, [46, 104]) },
  };
};
const toeTouch = (s: number): Pose => {
  const ank: Point = [0, 7],
    hip: Point = [mix(-2, -9, s), mix(91.6, 90.6, s)];
  const sh = move(hip, mix(88, -56, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(0, -6, s),
    arch: mix(0, 6, s),
    ...both({ ...legNear(hip, ank), ...armNear(sh, mixPoint([sh[0], sh[1] - 60], [22, 9], Math.max(0, s * 2 - 1))) }),
  };
};
const sitBack = (s: number): Pose => {
  const hand = support.hand,
    knee: Point = [0, 7];
  const hip = move(knee, mix(90, 112, s), BONES.thigh);
  const sh = joint(hip, hand, BONES.torso, REACH, 1);
  return { hip, sh, head: 4, ...both({ knee, ank: [-42, 7], foot: 90, ...armTo(sh, hand) }) };
};
const hipFlexor = (s: number): Pose => {
  const knee: Point = [0, 7];
  const hip = move(knee, mix(92, 66, s), BONES.thigh);
  const sh = move(hip, mix(90, 94, s), BONES.torso);
  return {
    hip,
    sh,
    head: 0,
    near: { knee, ank: [-42, 6.5], foot: 90, ...armNear(sh, [hip[0] + 8, hip[1] + 6]) },
    far: { ...legNear(hip, [52, 7]), ...armNear(sh, [40, 56]) },
  };
};
const wallLat = (s: number): Pose => {
  const elb: Point = [44, 156];
  const sh = move(elb, mix(-146, -128, s), BONES.upper);
  const hip = move(sh, mix(-92, -108, s), BONES.torso);
  const leg = legNear(hip, [5, 7]);
  return {
    hip,
    sh,
    head: 0,
    near: { ...leg, elb, hand: move(elb, 90, BONES.fore) },
    far: { ...leg, ...armAt(sh, -92, -86) },
  };
};
/** Una pierna adelante y otra atrás, apoyada en la punta. */
const split = (
  hip: Point,
  sh: Point,
  frontAnk: Point,
  back: { ank: Point; foot: number },
  arm: ReturnType<typeof armTo>,
): Pose => ({
  hip,
  sh,
  head: 0,
  near: { ...legNear(hip, back.ank, back.foot), ...arm },
  far: { ...legNear(hip, frontAnk), ...arm },
});
/** Pone delante la pierna que se estira, para que se vea. */
const flip = (p: Pose): Pose => ({ ...p, near: p.far, far: p.near });
const runner = (s: number): Pose => {
  const hip = mixPoint([4, 46], [-4, 77], s),
    hand: Point = [50, 3.4];
  const sh = joint(hip, hand, BONES.torso, mix(52, 55, s), 1);
  const back = onToes([-46, 0], mix(66, 58, s));
  return flip({ ...split(hip, sh, [38, 7], back, armTo(sh, hand)), head: mix(8, -4, s) });
};
const standFlexor = (s: number): Pose => {
  const hip = mixPoint([5, 88], [13, 77], s),
    sh = move(hip, mix(90, 95, s), BONES.torso);
  return split(hip, sh, [24, 7], onToes([-2, 0], mix(4, 42, s)), armNear(sh, [hip[0] + 6, hip[1] + 7]));
};
const soleus = (s: number): Pose => {
  const hip = mixPoint([4, 87], [0, 74], s),
    sh = move(hip, mix(90, 82, s), BONES.torso);
  return split(hip, sh, [26, 7], { ank: [-12, 7], foot: -90 }, armNear(sh, [hip[0] + 8, hip[1] + 7]));
};
const pullToe = (s: number): Pose => {
  const sh = move(SIT_HIP, mix(96, 86, s), BONES.torso);
  const near = legAt(SIT_HIP, -2, -2, mix(-16, 18, s));
  return {
    hip: SIT_HIP,
    sh,
    head: 0,
    near: { ...near, ...armNear(sh, mixPoint([48, 34], [40, 32], s)) },
    far: { ...legTo(SIT_HIP, [38, 7]), ...armNear(sh, [40, 33]) },
  };
};
const shrugRoll = (s: number): Pose => {
  const { hip, ...leg } = legs(1, 2);
  const sh = move(hip, 90, BONES.torso);
  const turn = 360 * s;
  const root: Point = [sh[0] + 5 * Math.cos((turn * Math.PI) / 180), sh[1] - 1 + 5 * Math.sin((turn * Math.PI) / 180)];
  return { hip, sh, armRoot: root, head: 0, ...both({ ...leg, ...armAt(root, -93, -86) }) };
};
const roundBack = (s: number): Pose => {
  const { hip, ...leg } = legs(3, mix(5, 8, s));
  const sh = move(hip, mix(90, 84, s), BONES.torso);
  const d = mix(-88, 2, s);
  return { hip, sh, head: mix(0, -18, s), arch: mix(0, 9, s), ...both({ ...leg, ...armAt(sh, d - 2, d + 2) }) };
};
/** Zancada larga; el codo baja junto al pie y después se estira la pierna de adelante. */
const greatest = (s: number): Pose => {
  const down = Math.min(1, s),
    up = Math.max(0, s - 1);
  const hip = mixPoint(mixPoint([-4, 50], [2, 42], down), [-10, 76], up);
  const back = onToes([-60, 0], mix(62, 56, up));
  const floorHand: Point = [52, 3.4];
  const lean = mix(82, 12, down);
  const free = move(hip, lean, BONES.torso);
  const bent = joint(hip, floorHand, BONES.torso, 55, 1);
  const sh = up > 0 ? move(hip, mix(lean, angle(hip, bent), up), BONES.torso) : free;
  // Una mano queda en el piso; el otro brazo baja con el codo hacia el pie y luego también se apoya.
  return {
    hip,
    sh,
    head: mix(0, 10, down),
    near: { ...legNear(hip, [40, 7]), ...armNear(sh, mixPoint(mixPoint([34, 56], [64, 8], down), floorHand, up)) },
    far: { ...legNear(hip, back.ank, back.foot), ...armNear(sh, mixPoint([30, 58], floorHand, down)) },
  };
};

export const SIDE_STRETCHES: Record<string, Move> = {
  fx_90_90_Hamstring: {
    box: LYING,
    muscles: ['femoral'],
    anchors: lieAnchors,
    pose: (s) => lying(legAt(LIE_HIP, 90, mix(0, 80, s)), flatLeg, behindThigh(0.55)),
    timeline: [
      [0.6, 0, 0, 'Una pierna estirada y la otra en ángulo recto.'],
      [1.3, 0, 1, 'Estira la rodilla hacia el techo.'],
      [0.8, 1, 1, 'Haz una pausa al sentir tensión suave.'],
      [1.3, 1, 0, 'Regresa lento. A la mitad, cambia de pierna.'],
    ],
    behind: lieMat,
  },
  fx_Calf_Stretch_Hands_Against_Wall: {
    box: [-54, -182, 152, 190],
    pose: wallCalf,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.near.ank, p.far.ank],
    ...held(
      'Un pie adelante, otro atrás, manos en la pared.',
      'Inclínate con la pierna de atrás recta.',
      'El talón de atrás no se despega del piso.',
      'Regresa. A la mitad, cambia de pierna.',
    ),
    behind: () => floor(-46, 90) + block(67, 180, 7, 180),
  },
  fx_Calf_Stretch_Elbows_Against_Wall: {
    box: [-54, -198, 152, 206],
    pose: wallLean,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.near.ank],
    ...held(
      'De pie, a un paso largo de la pared.',
      'Apoya los antebrazos e inclina el cuerpo recto.',
      'Aguanta con los talones en el piso.',
      'Regresa lento.',
    ),
    behind: () => floor(-46, 90) + block(65, 194, 7, 194),
  },
  fx_Cat_Stretch: {
    box: [-66, -96, 160, 106],
    pose: cat,
    muscles: ['espalda', 'lumbar'],
    anchors: (p) => [p.near.hand, p.near.knee],
    ...held(
      'En cuatro puntos, con la espalda recta.',
      'Mete el abdomen y redondea la espalda.',
      'Aguanta respirando, con la cabeza suelta.',
      'Regresa a la espalda recta.',
    ),
    behind: () => mat(-58, 84),
  },
  fx_Childs_Pose: {
    box: [-70, -104, 176, 114],
    pose: child,
    muscles: ['lumbar', 'espalda'],
    anchors: (p) => [p.hip, p.near.knee],
    ...held(
      'Siéntate sobre los talones.',
      'Inclínate hasta apoyar la frente en el piso.',
      'Respira hondo hacia la espalda.',
      'Sube lento.',
    ),
    behind: () => mat(-62, 98),
  },
  fx_Chin_To_Chest_Stretch: {
    box: [-62, -106, 176, 116],
    pose: chinDown,
    muscles: ['cuello'],
    anchors: (p) => [p.hip, p.sh],
    ...held(
      'Sentado, con las manos detrás de la cabeza.',
      'Lleva la barbilla hacia el pecho.',
      'Solo con el peso de los brazos, sin jalar.',
      'Sube la cabeza lento.',
    ),
    behind: () => mat(-34, 106),
  },
  fx_Dynamic_Back_Stretch: {
    box: [-72, -214, 154, 222],
    pose: swingArms,
    muscles: ['espalda'],
    anchors: feet,
    hold: true,
    timeline: [
      [0.9, 0, 0.5, 'Balancea los brazos al frente.'],
      [0.8, 0.5, 0, 'Regresa sin parar.'],
      [1.3, 0, 0.75, 'Sube un poco más en cada repetición.'],
      [1.3, 0.75, 0, 'Regresa sin parar.'],
      [1.6, 0, 1, 'Hasta llevarlos sobre la cabeza.'],
      [1.6, 1, 0, 'Regresa sin parar.'],
    ],
    behind: () => floor(-60, 70),
  },
  fx_Front_Leg_Raises: {
    box: [-84, -186, 172, 194],
    pose: swingLeg,
    muscles: ['femoral'],
    anchors: (p) => [p.hip, p.far.ank],
    hold: true,
    timeline: [
      [0.8, 0, 0.7, 'Balancea la pierna recta al frente.'],
      [1.1, 0.7, -0.8, 'Llévala hacia atrás, con el torso quieto.'],
      [1.2, -0.8, 1, 'Sube un poco más en cada repetición.'],
      [1.2, 1, -1, 'A la mitad, cambia de pierna.'],
      [0.7, -1, 0, 'Regresa al centro.'],
    ],
    behind: () =>
      floor(-70, 74) +
      line(
        [
          [46, 0],
          [46, 102],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [36, 102],
          [60, 102],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [60, 0],
          [60, 102],
        ],
        'gear',
        5,
      ),
  },
  fx_Standing_Toe_Touches: {
    box: STANDING,
    pose: toeTouch,
    muscles: ['femoral', 'lumbar'],
    anchors: feet,
    ...held(
      'De pie, con las piernas casi rectas.',
      'Dobla la cadera y deja colgar el torso.',
      'Aguanta sin rebotar.',
      'Sube lento, doblando un poco las rodillas.',
    ),
    behind: () => floor(-60, 70),
  },
  fx_Hug_Knees_To_Chest: {
    box: LYING,
    muscles: ['lumbar', 'gluteo'],
    anchors: (p) => [p.hip, p.sh],
    pose: (s) => {
      const l = legAt(LIE_HIP, mix(58, 128, s), mix(-50, -20, s), mix(-90, -20, s));
      return lying(l, l, behindThigh(mix(0.5, 0.75, s)));
    },
    ...held(
      'Boca arriba, con las rodillas dobladas.',
      'Lleva las dos rodillas hacia el pecho.',
      'Sujeta los muslos, con la cabeza en el piso.',
      'Regresa lento.',
    ),
    behind: lieMat,
  },
  fx_One_Knee_To_Chest: {
    box: LYING,
    muscles: ['gluteo'],
    anchors: lieAnchors,
    pose: (s) =>
      lying(
        legAt(LIE_HIP, mix(56, 130, s), mix(-52, -16, s), mix(-90, -16, s)),
        flatLeg,
        behindThigh(mix(0.5, 0.75, s)),
      ),
    ...held(
      'Boca arriba, con una pierna estirada.',
      'Lleva la otra rodilla al pecho.',
      'Sujétala por detrás y respira.',
      'Regresa. A la mitad, cambia de pierna.',
    ),
    behind: lieMat,
  },
  'fx_Leg-Up_Hamstring_Stretch': {
    box: LYING,
    muscles: ['femoral'],
    anchors: lieAnchors,
    pose: (s) => lying(legAt(LIE_HIP, mix(62, 86, s), mix(-20, 82, s)), bentLeg, behindThigh(0.5)),
    ...held(
      'Una rodilla doblada, con el pie en el piso.',
      'Sube la otra pierna y estira la rodilla.',
      'Hasta donde puedas, sin rebotar.',
      'Baja lento. A la mitad, cambia de pierna.',
    ),
    behind: lieMat,
  },
  fx_Kneeling_Forearm_Stretch: {
    box: [-70, -106, 160, 116],
    pose: sitBack,
    muscles: ['antebrazo'],
    anchors: (p) => [p.near.hand, p.near.knee],
    ...held(
      'De rodillas, palmas al piso y dedos hacia ti.',
      'Lleva la cadera hacia atrás.',
      'Las palmas no se despegan.',
      'Regresa lento.',
    ),
    behind: () => mat(-58, 84),
    // Los dedos apuntan hacia las rodillas.
    top: (p) => line([p.near.hand, [p.near.hand[0] - 10, 2.6]], 'skin', 5),
  },
  fx_Kneeling_Hip_Flexor: {
    box: [-72, -136, 160, 146],
    pose: hipFlexor,
    muscles: ['cuadriceps'],
    anchors: (p) => [p.near.knee, p.far.ank],
    ...held(
      'Una rodilla en el piso y el otro pie adelante.',
      'Lleva la cadera hacia delante.',
      'Torso recto; siente el frente de la cadera.',
    ),
    behind: () => mat(-62, 80),
  },
  fx_One_Arm_Against_Wall: {
    box: [-72, -200, 154, 208],
    pose: wallLat,
    muscles: ['espalda'],
    anchors: (p) => [p.near.elb, p.near.ank],
    ...held(
      'Antebrazo en la pared, con el codo en alto.',
      'Inclina el cuerpo hacia ese brazo.',
      'Siente el costado de la espalda.',
      'Regresa. A la mitad, cambia de brazo.',
    ),
    behind: () => floor(-60, 74) + block(49, 196, 7, 196),
  },
  fx_Pelvic_Tilt_Into_Bridge: {
    box: [-40, -76, 158, 90],
    pose: (s) => bridge(s),
    muscles: ['lumbar', 'gluteo'],
    anchors: (p) => [p.sh, p.near.ank],
    timeline: [
      [0.7, 0, 0, 'Boca arriba, talones debajo de las rodillas.'],
      [1.2, 0, 0.18, 'Pega la espalda baja y levanta la cadera un poco.'],
      [0.6, 0.18, 0.18, 'Mete el abdomen.'],
      [1.6, 0.18, 1, 'Sube la espalda poco a poco hasta el puente.'],
      [0.9, 1, 1, 'Aprieta los glúteos.'],
      [1.9, 1, 0, 'Baja igual de lento.'],
    ],
    behind: () => mat(-34, 112),
  },
  fx_Runners_Stretch: {
    box: [-82, -134, 176, 142],
    pose: runner,
    muscles: ['femoral'],
    anchors: (p) => [p.near.ank, toeOf(p.far), p.near.hand],
    ...held(
      'Paso largo atrás, manos junto al pie.',
      'Sube la cadera y estira la pierna de adelante.',
      'El talón de adelante sigue en el piso.',
      'Baja. A la mitad, cambia de pierna.',
    ),
    behind: () => floor(-72, 84),
  },
  fx_Seated_Calf_Stretch: {
    box: [-46, -106, 160, 116],
    pose: pullToe,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.hip, p.near.ank, p.far.ank],
    ...held(
      'Sentado, una pierna estirada y toalla en el pie.',
      'Jala la punta del pie hacia ti.',
      'Aguanta con la espalda recta.',
      'Suelta. A la mitad, cambia de pierna.',
    ),
    behind: () => mat(-34, 106),
    top: (p) => {
      const l = p.near,
        tip = move(move(l.ank, l.foot, 7), l.foot + 90, 13);
      return line([l.hand, tip], 'band', 3);
    },
  },
  fx_Shoulder_Circles: {
    box: [-58, -188, 116, 92],
    closeUp: true,
    pose: shrugRoll,
    muscles: ['hombro'],
    anchors: feet,
    ...loop(2.2, [
      'Gira los hombros: adelante, arriba, atrás y abajo.',
      'Lento, con los brazos sueltos.',
      'A la mitad, cambia de dirección.',
    ]),
  },
  fx_Standing_Hip_Flexors: {
    box: STANDING,
    pose: standFlexor,
    muscles: ['cuadriceps'],
    anchors: (p) => [p.far.ank, toeOf(p.near)],
    ...held(
      'Un pie adelante y otro atrás.',
      'Dobla las rodillas y despega el talón de atrás.',
      'Lleva la cadera al frente, torso recto.',
      'Regresa. A la mitad, cambia de pierna.',
    ),
    behind: () => floor(-60, 70),
  },
  fx_Standing_Soleus_And_Achilles_Stretch: {
    box: STANDING,
    pose: soleus,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.near.ank, p.far.ank],
    ...held(
      'Un pie un poco adelante del otro.',
      'Dobla las dos rodillas.',
      'El talón de atrás no se despega.',
      'Regresa. A la mitad, cambia de pierna.',
    ),
    behind: () => floor(-60, 70),
  },
  fx_Upper_Back_Stretch: {
    box: STANDING,
    pose: roundBack,
    muscles: ['espalda'],
    anchors: feet,
    ...held(
      'De pie, entrelaza los dedos.',
      'Estira los brazos y redondea los hombros.',
      'Empuja las manos lejos de ti.',
      'Regresa lento.',
    ),
    behind: () => floor(-60, 70),
  },
  fx_Worlds_Greatest_Stretch: {
    box: [-98, -146, 200, 154],
    pose: greatest,
    muscles: ['femoral'],
    anchors: (p) => [p.near.ank, toeOf(p.far)],
    hold: true,
    timeline: [
      [0.8, 0, 0, 'Zancada larga, con la rodilla cerca del piso.'],
      [1.4, 0, 1, 'Baja el codo hacia el pie de adelante.'],
      [1.8, 1, 1, 'Aguanta respirando.'],
      [1.5, 1, 2, 'Manos al piso y estira la pierna de adelante.'],
      [1.8, 2, 2, 'Siente la parte de atrás del muslo.'],
      [1.4, 2, 1, 'Regresa a la zancada.'],
      [1.4, 1, 0, 'A la mitad, cambia de lado.'],
    ],
    behind: () => floor(-88, 92),
  },
};

/* ── De frente, en diagonal o desde atrás ── */

export const near3 = (from: Vec, to: Vec, max = REACH): Vec => {
  const d = size(sub(to, from));
  return d <= max ? to : add(from, unit(sub(to, from)), max);
};
export const arm3 = (sh: Vec, to: Vec, pole: Vec): Arm => armIk(sh, near3(sh, to), pole);
export const leg3 = (hip: Vec, to: Vec, pole: Vec, toe: Vec): Leg => legIk(hip, near3(hip, to, 84.95), pole, toe);
/** Muslo y espinilla por dirección. */
export const legBy = (hip: Vec, thigh: Vec, shin: Vec, toe: Vec): Leg => {
  const knee = add(hip, unit(thigh), BONES.thigh);
  return { knee, ank: add(knee, unit(shin), BONES.shin), toe };
};
const turned = (deg: number): Vec => [-sin(deg), 0, cos(deg)];
const SEATED: Frame = upright([0, 11, 0], 2);
export const SUPINE: Frame = { pelvis: [0, 11, 0], chest: [-50, 11, 0], right: RIGHT, top: [-1, 0.05, 0] };
const along: Vec = [1, -0.02, 0];
export const v = {
  open: V(62, 14),
  front: V(90, 8),
  nape: V(-64, 10),
  arms: V(82, 8),
  floor: V(58, 26),
  lie: V(26, 26),
  side: V(90, 14),
  behind: V(-74, 24),
  feet: V(16, 12),
  neck: V(82, 6),
  lat: V(90, 8),
  hip: V(52, 12),
};
export const stand = (view: TurnMove['view']) => shadow(4, 0, 26, 32, view);

const figureFour = (s: number): Pose3 => {
  const lift = mix(56, 100, s);
  const lead = legBy(
    [0, 11, -9],
    [cos(lift), sin(lift), 0],
    [cos(mix(-60, -14, s)), sin(mix(-60, -14, s)), 0],
    unit([0.5, mix(0.1, 0.9, s), 0]),
  );
  const rest = add(add(lead.knee, [cos(lift), sin(lift), 0], -5), [-sin(lift), cos(lift), 0], 9);
  return build(
    SUPINE,
    (hip, k) => (k === 1 ? leg3(hip, add(rest, RIGHT, -4), [0.1, 0.35, 1], [-0.2, 0.5, -0.8]) : lead),
    (sh, k) =>
      arm3(sh, add(mixVec([0, 11, -9], lead.knee, 0.62), [4 * sin(lift), -4 * cos(lift), 7 * k]), [0.1, 0.3, k]),
  );
};
const crossTwist = (s: number): Pose3 => {
  const f: Frame = { ...SEATED, shoulders: turned(44 * s) };
  const knee = { at: [0, 0, 0] as Vec };
  return build(
    f,
    (hip, k) => {
      if (k === -1) return legBy(hip, along, along, [0.05, 1, 0]);
      const l = leg3(hip, [38, 8, -20], [0.1, 1, 0.15], [1, 0, -0.15]);
      knee.at = l.knee;
      return l;
    },
    (sh, k) =>
      k === -1
        ? arm3(sh, add(knee.at, [mix(2, 8, s), mix(2, -12, s), mix(-2, 7, s)]), [0.4, -0.2, -1])
        : arm3(sh, mixVec([-16, 4, 24], [-32, 4, 14], s), [-0.6, 0.2, 0.7]),
  );
};
const kneeAcross = (s: number): Pose3 =>
  build(
    SUPINE,
    (hip, k) => {
      if (k === -1) return legBy(hip, along, along, [0.05, 1, 0]);
      const over = mix(0, 66, s);
      return legBy(
        hip,
        [0.42, cos(over), -sin(over)],
        [mix(0.55, 0.9, s), mix(-0.8, -0.18, s), mix(0, -0.35, s)],
        unit([0.6, 0.6, -0.3 * s]),
      );
    },
    (sh, k) =>
      k === 1
        ? armDir(sh, [mix(0.5, 0.05, s), -0.09, 1])
        : arm3(sh, mixVec([-6, 5, -30], [8, 30, -34], s), [0, 0.4, -1]),
  );
const waistTwist = (s: number): Pose3 => {
  const f: Frame = { ...STAND, shoulders: turned(48 * s) };
  return build(f, standLeg, (sh, k) => arm3(sh, add(f.pelvis, [2, 9, 15 * k]), add([-0.5, 0, 0], turned(48 * s), k)));
};
/** De lado en el piso, con la cabeza sobre el brazo de abajo. */
export const LAID = sideways([0, 24, 0], 4, 14);
const lowArm = (sh: Vec): Arm => armDir(sh, [0.25, -0.04, -1], [0.5, 0.05, -0.6]);
export const lowLeg = (hip: Vec): Leg => legBy(hip, [0.72, 0, 0.7], [-0.75, 0, 0.66], [0.6, 0, 0.8]);
const sideQuad = (s: number): Pose3 =>
  build(
    LAID,
    (hip, k) => {
      if (k === -1) return lowLeg(hip);
      const back = mix(8, -14, s);
      const thigh = unit([sin(back), 0.05, cos(back)]);
      const knee = add(hip, thigh, BONES.thigh);
      return { knee, ank: add(knee, unit([-0.62, 0.05, -0.78]), BONES.shin), toe: [-0.5, 0, -0.85] };
    },
    (sh, k) => {
      if (k === -1) return lowArm(sh);
      const hip = hipOf(LAID as Pose3, 'R'),
        back = mix(8, -14, s);
      const ank = add(
        add(hip, unit([sin(back), 0.05, cos(back)]), BONES.thigh),
        unit([-0.62, 0.05, -0.78]),
        BONES.shin,
      );
      return arm3(sh, ank, [-0.5, 1, 0]);
    },
  );
const sideReach = (s: number): Pose3 =>
  build(
    LAID,
    (hip, k) =>
      k === -1 ? lowLeg(hip) : legBy(hip, [mix(0.1, -0.12, s), -0.05, 1], [mix(0.1, -0.12, s), -0.12, 1], [1, 0, 0.3]),
    (sh, k) => {
      const d = mix(100, 0, s);
      const top = armDir(shoulderOf(LAID as Pose3, 'R'), [sin(d), 0.08, -cos(d)]);
      return k === 1 ? top : arm3(sh, mixVec([34, 9, -30], top.hand, s), [0.6, 0.5, -0.6]);
    },
  );
const sideGroin = (s: number): Pose3 =>
  build(
    LAID,
    (hip, k) => {
      if (k === -1) return lowLeg(hip);
      const up = mix(6, 104, s);
      return legBy(hip, [0.12, sin(up), cos(up)], [0.05, sin(up - 14 * s), cos(up - 14 * s)], unit([1, 0.1, 0]));
    },
    (sh, k) => {
      if (k === -1) return lowArm(sh);
      const hip = hipOf(LAID as Pose3, 'R'),
        up = mix(6, 104, s);
      const knee = add(hip, unit([0.12, sin(up), cos(up)]), BONES.thigh);
      return arm3(sh, mixVec([22, 34, 22], add(knee, [0.05, sin(up - 14 * s), cos(up - 14 * s)], 8), s), [0.6, 0.4, 0]);
    },
  );
const seatedReach = (s: number): Pose3 => {
  const f = upright([0, 11, 0], mix(0, 46, s));
  return build(
    f,
    (hip, k) =>
      k === 1 ? legBy(hip, along, along, [0.05, 1, 0]) : leg3(hip, [36, 6, 0], [0.5, 0.05, -1], unit([0.4, 0.2, 0.7])),
    (sh, k) => arm3(sh, mixVec([34, 26, 8 * k], [82, 20, 9 + 5 * k], s), [0, -0.4, k]),
  );
};
const crossBody = (s: number): Pose3 =>
  standing((sh, k) => {
    const end = armDir(
      shoulderOf(STAND as Pose3, 'L'),
      unit([mix(1, 0.52, s), mix(-0.6, -0.04, s), mix(-0.1, 0.85, s)]),
    );
    return k === -1 ? end : arm3(sh, mixVec([20, 96, 22], add(end.elb, [8, -3, 2], 1), s), [0.2, -1, 0.7]);
  });
const neckTilt = (s: number): Pose3 => {
  const f: Frame = { ...STAND, top: [0, cos(34 * s), sin(34 * s)] };
  return build(f, standLeg, (sh, k) =>
    k === -1 ? relaxed(sh, -1) : arm3(sh, mixVec([10, 92, 24], [4, 171, 1], s), [0.1, mix(-0.4, 0.5, s), 1]),
  );
};
const hipOpen = (s: number): Pose3 =>
  build(
    STAND,
    (hip, k) => {
      if (k === -1) return standLeg(hip, -1);
      const lift = Math.min(1, s),
        turn = Math.max(0, s - 1) * 360;
      // De la rodilla al frente a la rodilla abierta, dibujando un círculo.
      const open = 42 - 42 * cos(turn),
        rise = mix(-84, -4 - 20 * Math.max(0, -sin(turn)) + 8 * Math.max(0, sin(turn)), lift);
      const thigh: Vec = [cos(rise) * cos(open), sin(rise), cos(rise) * sin(open)];
      return legBy(hip, thigh, [-0.12 * lift, -1, 0], unit([cos(open), -0.1, sin(open)]));
    },
    (sh, k) => (k === -1 ? arm3(sh, [22, 112, -42], [-0.4, -0.6, -1]) : onHip(STAND)(sh, 1)),
  );
export const lateral = (s: number): Pose3 => {
  const a = 30 * s;
  const f: Frame = {
    pelvis: [0, 87, -4 * s],
    chest: add([0, 87, -4 * s], [0, cos(a), sin(a)], BONES.torso),
    right: [0, -sin(a), cos(a)],
    top: [0, cos(a + 6 * s), sin(a + 6 * s)],
  };
  const nape = add(add(f.chest, [0, cos(a), sin(a)], 20), [-7, 0, 0]);
  return build(
    f,
    (hip, k) => leg3(hip, [0, 7, 17 * k], FRONT, [1, 0, 0.25 * k]),
    (sh, k) =>
      k === 1 ? arm3(sh, add(add(f.pelvis, f.right, 15), [3, 6, 0]), [-0.4, 0, 1]) : arm3(sh, nape, [0, 1, -0.7]),
  );
};
const tricepsPull = (s: number): Pose3 =>
  standing((sh, k) => {
    const up = armDir(
      shoulderOf(STAND as Pose3, 'R'),
      unit([mix(0.5, 0.05, s), mix(0.4, 1, s), mix(0.4, -0.12, s)]),
      unit([mix(0.3, -0.5, s), mix(0.9, -0.75, s), mix(-0.2, -0.42, s)]),
    );
    return k === 1 ? up : arm3(sh, mixVec([16, 100, -20], add(up.elb, [-1, 2, -3], 1), s), [-0.2, 0.7, -1]);
  });
const ankleRoll = (s: number): Pose3 => {
  const turn = 360 * s;
  return build(
    STAND,
    (hip, k) =>
      k === -1
        ? standLeg(hip, -1)
        : legBy(hip, [0.8, -1, 0.1], [0.1, -1, 0.04], unit([1, 0.55 * sin(turn), 0.55 * cos(turn)])),
    (sh, k) => (k === -1 ? arm3(sh, [22, 112, -42], [-0.4, -0.6, -1]) : relaxed(sh, 1)),
  );
};
const armCircles = (s: number): Pose3 =>
  standing((sh, k) => {
    const r = 0.1 + 0.07 * Math.min(s, 4);
    return armDir(sh, unit([r * cos(360 * s), r * sin(360 * s), k]));
  });
const wristPose = standing((sh, k) => armDir(sh, [0.05, 0, k]));
/** Dedos que giran alrededor de la muñeca. */
const fingers = (p: Pose3, s: number, view: TurnMove['view']) =>
  (['R', 'L'] as const).map((x) => {
    const k = x === 'R' ? 1 : -1,
      l = p[x];
    const dir = unit([0.75 * cos(360 * s), 0.75 * sin(360 * s), 0.7 * k]);
    return cord([l.hand, add(l.hand, dir, 11)], view, 'skin', 5.4, 8);
  });

export const TURN_STRETCHES: Record<string, TurnMove> = {
  fx_Ankle_Circles: {
    box: [-26, -74, 104, 80],
    closeUp: true,
    view: v.feet,
    pose: ankleRoll,
    muscles: ['pantorrilla-der'],
    anchors: (p) => [p.L.ank, p.R.ank],
    ground: stand(v.feet),
    ...loop(2, [
      'Despega un pie y dibuja círculos con la punta.',
      'Círculos grandes, sin mover la pierna.',
      'Cambia de dirección. A la mitad, cambia de pie.',
    ]),
    props: () => [
      trail3(
        Array.from({ length: 25 }, (_, i) => {
          const p = ankleRoll(i / 24);
          return add(p.R.ank, p.R.toe, 17);
        }),
        v.feet,
      ),
    ],
  },
  fx_Ankle_On_The_Knee: {
    box: [-92, -104, 184, 124],
    view: v.lie,
    pose: figureFour,
    muscles: ['gluteo-der'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(-10, 0, 82, 30, v.lie),
    ...held(
      'Cruza un tobillo sobre la rodilla contraria.',
      'Jala el muslo de abajo hacia el pecho.',
      'Aguanta con los hombros relajados.',
    ),
  },
  fx_Arm_Circles: {
    box: [-96, -176, 192, 192],
    view: v.arms,
    pose: armCircles,
    muscles: ['hombros'],
    anchors: feet3,
    ground: stand(v.arms),
    hold: true,
    steady: true,
    timeline: [
      [1.3, 0, 1, 'Brazos abiertos y círculos pequeños.'],
      [1.3, 1, 2, 'Hazlos más grandes poco a poco.'],
      [1.3, 2, 3, 'Hazlos más grandes poco a poco.'],
      [1.3, 3, 4, 'Sin subir los hombros.'],
      [1.3, 4, 3, 'A la mitad, cambia de dirección.'],
      [1.3, 3, 2, 'A la mitad, cambia de dirección.'],
      [1.3, 2, 1, 'Ahora cada vez más pequeños.'],
      [1.3, 1, 0, 'Ahora cada vez más pequeños.'],
    ],
  },
  fx_Dancers_Stretch: {
    box: [-84, -104, 176, 148],
    view: v.floor,
    pose: crossTwist,
    muscles: ['gluteo-der', 'espalda'],
    anchors: (p) => [p.pelvis, p.chest, p.R.ank],
    ground: shadow(28, 0, 72, 40, v.floor),
    ...held(
      'Sentado, cruza una pierna sobre la otra.',
      'Apoya el brazo en la rodilla y gira el torso.',
      'Aguanta con la espalda recta.',
    ),
  },
  fx_Dynamic_Chest_Stretch: {
    box: TALL,
    view: v.open,
    pose: openArms(-14, 104),
    muscles: ['pecho'],
    anchors: feet3,
    ground: stand(v.open),
    hold: true,
    timeline: [
      [0.4, 0, 0, 'Manos juntas al frente, brazos estirados.'],
      [1, 0, 1, 'Abre los brazos hacia atrás.'],
      [0.3, 1, 1, 'Siente que el pecho se estira.'],
      [1, 1, 0, 'Regresa al frente con ritmo suave.'],
    ],
  },
  fx_Knee_Across_The_Body: {
    box: [-92, -92, 184, 124],
    view: v.lie,
    pose: kneeAcross,
    muscles: ['gluteo-der'],
    anchors: (p) => [p.pelvis, p.chest, p.L.ank],
    ground: shadow(-4, 0, 88, 34, v.lie),
    ...held(
      'Boca arriba, con una rodilla doblada.',
      'Cruza la rodilla hacia el lado contrario.',
      'Los dos hombros siguen en el piso.',
    ),
  },
  fx_Middle_Back_Stretch: {
    box: TALL,
    view: v.front,
    pose: waistTwist,
    muscles: ['abdomen', 'espalda'],
    anchors: feet3,
    ground: stand(v.front),
    hold: true,
    steadyAt: 2.2,
    timeline: [
      [0.5, 0, 0, 'De pie, con las manos en la cintura.'],
      [1.2, 0, 1, 'Gira el torso hacia un lado.'],
      [1.8, 1, 1, 'Aguanta al sentir tensión suave.'],
      [1.8, 1, -1, 'Gira hacia el otro lado.'],
      [1.8, -1, -1, 'La cadera se queda al frente.'],
      [1.2, -1, 0, 'Regresa al centro.'],
    ],
  },
  fx_On_Your_Side_Quad_Stretch: {
    box: [-74, -88, 240, 122],
    view: v.behind,
    pose: sideQuad,
    muscles: ['cuadriceps-der'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(4, 34, 34, 92, v.behind),
    ...held(
      'De lado, sujeta el pie de arriba por detrás.',
      'Lleva la cadera hacia delante.',
      'Aguanta sin arquear la espalda.',
    ),
  },
  fx_Seated_Floor_Hamstring_Stretch: {
    box: [-84, -104, 176, 148],
    view: v.floor,
    pose: seatedReach,
    muscles: ['femoral-der'],
    anchors: (p) => [p.pelvis, p.R.ank, p.L.ank],
    ground: shadow(28, 0, 74, 44, v.floor),
    ...held(
      'Una pierna estirada y el otro pie en el muslo.',
      'Inclínate desde la cadera hacia el pie.',
      'Espalda recta, sin rebotar.',
    ),
  },
  fx_Shoulder_Stretch: {
    box: TALL,
    view: v.open,
    pose: crossBody,
    muscles: ['hombro-izq'],
    anchors: feet3,
    ground: stand(v.open),
    ...held(
      'De pie, con los hombros relajados.',
      'Cruza un brazo y jálalo con el otro.',
      'Aguanta sin subir el hombro.',
      'Suelta. A la mitad, cambia de brazo.',
    ),
  },
  'fx_Side-Lying_Floor_Stretch': {
    box: [-148, -80, 256, 104],
    view: v.side,
    pose: sideReach,
    muscles: ['flanco-der'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(6, 20, 30, 104, v.side),
    ...held(
      'De lado, con la rodilla de abajo doblada.',
      'Estira el brazo de arriba sobre la cabeza.',
      'Jala suave la muñeca y siente el costado.',
    ),
  },
  fx_Side_Neck_Stretch: {
    box: [-58, -196, 116, 94],
    closeUp: true,
    view: v.neck,
    pose: neckTilt,
    muscles: ['cuello'],
    anchors: feet3,
    ...held(
      'Hombros relajados y mirada al frente.',
      'Inclina la cabeza hacia un hombro.',
      'Ayúdate con la mano, muy suave.',
    ),
  },
  fx_Side_Lying_Groin_Stretch: {
    box: [-148, -134, 256, 158],
    view: v.side,
    pose: sideGroin,
    muscles: ['aductor-der'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(6, 30, 30, 98, v.side),
    ...held(
      'De lado, con la rodilla de abajo doblada.',
      'Sube la pierna de arriba y sujétala.',
      'Acércala al hombro y aguanta.',
    ),
  },
  fx_Standing_Hip_Circles: {
    box: TALL,
    view: v.hip,
    pose: hipOpen,
    muscles: ['gluteo-der'],
    anchors: (p) => [p.pelvis, p.L.ank],
    ground: stand(v.hip),
    hold: true,
    timeline: [
      [0.5, 0, 0, 'Sujétate de algo firme.'],
      [0.9, 0, 1, 'Sube una rodilla a la altura de la cadera.'],
      [2.4, 1, 2, 'Ábrela dibujando un círculo grande.'],
      [2.4, 2, 3, 'Lento, sin mover el torso.'],
      [0.9, 1, 0, 'Baja. A la mitad, cambia de pierna.'],
    ],
    props: () => [
      post(22, -46, 112, v.hip),
      trail3(
        Array.from({ length: 25 }, (_, i) => hipOpen(1 + i / 24).R.knee),
        v.hip,
      ),
    ],
  },
  fx_Standing_Lateral_Stretch: {
    box: TALL,
    view: v.lat,
    pose: lateral,
    muscles: ['flanco-izq'],
    anchors: feet3,
    ground: stand(v.lat),
    ...held(
      'Una mano en la cadera y otra tras la cabeza.',
      'Inclínate hacia el lado de la cadera apoyada.',
      'Aguanta sin girar el torso.',
    ),
  },
  fx_Triceps_Stretch: {
    box: [-92, -198, 184, 214],
    view: v.nape,
    pose: tricepsPull,
    muscles: ['triceps-der'],
    anchors: feet3,
    ground: stand(v.nape),
    ...held(
      'De pie, con la espalda recta.',
      'Lleva una mano detrás de la cabeza.',
      'Con la otra, jala suave el codo.',
      'Suelta. A la mitad, cambia de brazo.',
    ),
  },
  fx_Wrist_Circles: {
    box: [-96, -176, 192, 192],
    view: v.arms,
    pose: () => wristPose,
    muscles: ['antebrazos'],
    anchors: feet3,
    ground: stand(v.arms),
    ...loop(1.6, [
      'Brazos a los lados, palmas hacia abajo.',
      'Círculos solo con las muñecas.',
      'A la mitad, cambia de dirección.',
    ]),
    props: (p, s) => fingers(p, s, v.arms),
  },
};
