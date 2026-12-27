import {
  BONES,
  angle,
  armAt,
  armTo,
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
  cord,
  cos,
  disc,
  mixVec,
  shadow,
  sin,
  solid,
  unit,
  type Piece,
  type Pose3,
  type Vec,
} from './body3';
import { chestRow, seatedCalf, standCurl } from './dumbbells';
import { RUN, WALK, gait, passing, still, type Gait } from './home';
import {
  GRIP,
  STANDING,
  backBar,
  bench,
  benchPress,
  block,
  both,
  bridge,
  feet,
  floor,
  legs,
  line,
  mat,
  plate,
  pullup,
  squat,
  toeOf,
  type Move,
} from './moves';
import { grip, inclinePress, nearChest, reps, rig, round } from './moves-more';
import {
  K,
  SEAT,
  STAND,
  UP,
  V,
  build,
  feet as feet3,
  rotation,
  seatLeg,
  standLeg,
  type Frame,
  type TurnMove,
} from './moves3';
import { armNear, legBy, legNear, loop, arm3 } from './stretches';

/** Máquinas, barras fijas y cardio de gimnasio. */

/* ── Sentado en máquina, de perfil ── */

const SEATY = 52;
/** Sentado con la espalda en el respaldo; `lean` es la dirección del torso. */
export const sit = (
  lean: number,
  arm: (sh: Point) => { elb: Point; hand: Point },
  leg = legTo([0, SEATY], [44, 7]),
  head = 0,
): Pose => {
  const hip: Point = [0, SEATY],
    sh = move(hip, lean, BONES.torso);
  return { hip, sh, head, ...both({ ...leg, ...arm(sh) }) };
};
/** Asiento, respaldo inclinado y base. */
export const chair = (lean = 95, tall = 58) => {
  const base = move([0, SEATY], lean + 90, 14);
  return (
    floor(-62, 84) +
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
        [30, 2],
      ],
      'gear',
      5,
    ) +
    line(
      [
        [-10, 38],
        [26, 38],
      ],
      'pad',
      7,
    ) +
    line([move(base, lean, -2), move(base, lean, tall)], 'pad', 7)
  );
};
export const column = (x: number, top: number) =>
  line(
    [
      [x, 0],
      [x, top],
    ],
    'gear',
    6,
  );
const handle = (p: Point, turn = 90) => line([move(p, turn, 7), move(p, turn + 180, 7)], 'steel', 4);
/** Brazo de palanca que sale de su eje y termina en el agarre. */
const lever = (pivot: Point, hand: Point, turn = 90) =>
  line([pivot, hand], 'steel', 3.4) + round(pivot, 5, 'steel') + handle(hand, turn);
const SEATBOX: Move['box'] = [-76, -152, 172, 162];
const sat = (p: Pose): Point[] => [p.hip, p.near.ank];

export const pushFrom =
  (lean: number, from: Point, to: Point) =>
  (s: number): Pose =>
    sit(lean, (sh) => armNear(sh, mixPoint(from, to, s)));
const chestMachine = pushFrom(95, [17, 85], [50, 92]);
const inclineMachine = pushFrom(102, [12, 90], [36, 134]);
const shoulderMachine = pushFrom(94, [13, 106], [4, 157]);
const dipMachine = pushFrom(92, [15, 66], [13, 49]);
const highRow = pushFrom(94, [33, 143], [18, 90]);
const isoRow = pushFrom(90, [55, 96], [14, 82]);
const abMachine = (s: number): Pose => {
  const hip: Point = [0, SEATY],
    lean = mix(94, 52, s),
    sh = move(hip, lean, BONES.torso);
  const hand = move(move(sh, lean, 16), lean - 90, 17);
  return { hip, sh, head: mix(0, -14, s), arch: 6 * s, ...both({ ...legTo(hip, [42, 9]), ...armTo(sh, hand) }) };
};
export const armOnPad =
  (upper: number, from: number, to: number, lean = 86) =>
  (s: number): Pose =>
    sit(lean, (sh) => armAt(sh, upper, mix(from, to, s)));
const kneeSwing =
  (from: number, to: number, single = false, lean = 100) =>
  (s: number): Pose => {
    const p = sit(lean, (sh) => armNear(sh, [4, 44])),
      leg = (shin: number) => legAt([0, SEATY], 1, shin);
    return {
      ...p,
      near: { ...p.near, ...leg(mix(from, to, s)) },
      far: { ...p.far, ...leg(single ? from : mix(from, to, s)) },
    };
  };
const KNEE: Point = [43, SEATY];
/** Rodillo que empuja la espinilla por delante (1) o por detrás (-1), unido al eje de la rodilla. */
const roller = (l: Side, side: 1 | -1) => {
  const c = move(mixPoint(l.knee, l.ank, 0.9), angle(l.knee, l.ank) + 90 * side, 9);
  return line([l.knee, c], 'steel', 3) + round(c, 6, 'pad');
};
const calfMachine = (s: number): Pose => {
  const p = seatedCalf(s);
  return { ...p, near: { ...p.near, ...armNear(p.sh, [34, 72]) }, far: { ...p.near, ...armNear(p.sh, [34, 72]) } };
};

/* ── Prensa y hack ── */

const SLED = 40,
  PRESS_HIP: Point = [0, 30];
const pressBody = (leg: { knee: Point; ank: Point; foot: number }): Pose => {
  const sh = move(PRESS_HIP, 132, BONES.torso);
  return { hip: PRESS_HIP, sh, head: -10, ...both({ ...leg, ...armNear(sh, [2, 22]) }) };
};
const legPress = (s: number): Pose => pressBody(legTo(PRESS_HIP, move(PRESS_HIP, SLED, mix(81, 60, s)), SLED));
const calfPress = (s: number): Pose =>
  pressBody(legTo(PRESS_HIP, move(PRESS_HIP, SLED, 83.5), mix(SLED + 18, SLED - 26, s)));
const pressRig = (platform: Point) =>
  floor(-66, 118) +
  line(
    [
      [14, 6],
      [104, 82],
    ],
    'gear',
    5,
  ) +
  line(
    [
      [96, 76],
      [96, 0],
    ],
    'gear',
    5,
  ) +
  line(
    [
      [-34, 2],
      [40, 2],
    ],
    'gear',
    5,
  ) +
  line(
    [
      [-14, 18],
      [-14, 2],
    ],
    'gear',
    6,
  ) +
  line(
    [
      [-12, 16],
      [22, 13],
    ],
    'pad',
    7,
  ) +
  line(
    [
      [-14, 20],
      [-53, 63],
    ],
    'pad',
    7,
  ) +
  line([move(platform, SLED + 90, 24), move(platform, SLED - 90, 18)], 'gear', 6) +
  plate(move(platform, SLED, 13), 15);
const LEAN = 112;
const hack = (s: number): Pose => {
  const ank: Point = [32, 14],
    hip = move(move(ank, LEAN, mix(83, 46, s)), LEAN + 90, mix(1, 15, s)),
    sh = move(hip, LEAN, BONES.torso);
  return {
    hip,
    sh,
    head: 0,
    ...both({ ...legTo(hip, ank, LEAN + 180), ...armTo(sh, move(move(sh, LEAN + 180, 2), LEAN - 90, 19)) }),
  };
};

/* ── De pie, colgado y en el piso ── */

const standingCurl = (s: number): Pose => {
  const { hip, ...far } = legs(1, 2),
    sh = move(hip, 78, BONES.torso),
    arm = armTo(sh, [36, 108]);
  return { hip, sh, head: 4, near: { ...legAt(hip, -91, mix(-93, -196, s)), ...arm }, far: { ...far, ...arm } };
};
const proneCurl = (s: number): Pose => {
  const hip: Point = [0, 55],
    sh: Point = [50, 55];
  return { hip, sh, head: 4, ...both({ ...legAt(hip, 180, mix(178, 72, s)), ...armNear(sh, [62, 34]) }) };
};
const bars =
  (lean: number, drop: Point) =>
  (s: number): Pose => {
    const hand: Point = [2, 104],
      sh = mixPoint([2, 159.5], drop, s),
      hip = move(sh, mix(-91, lean - 180, s), BONES.torso);
    return { hip, sh, head: 2, ...both({ ...legAt(hip, mix(-90, -96, s), mix(-130, -150, s)), ...armTo(sh, hand) }) };
  };
const dipBars = () =>
  floor(-60, 60) +
  line(
    [
      [-34, 0],
      [-34, 101],
    ],
    'gear',
    5,
  ) +
  line(
    [
      [38, 0],
      [38, 101],
    ],
    'gear',
    5,
  ) +
  line(
    [
      [-44, 101],
      [48, 101],
    ],
    'steel',
    4.5,
  );
const hangLegs =
  (thigh: [number, number], shin: [number, number], back = 0) =>
  (s: number): Pose => {
    const sh: Point = [mix(-3, -9, s * back), mix(150.2, 151, s * back)],
      hip = move(sh, mix(-91, -80, s * back), BONES.torso);
    return { hip, sh, head: 2, ...both({ ...legAt(hip, mix(...thigh, s), mix(...shin, s)), ...armTo(sh, GRIP) }) };
  };
/** Del piso a las rodillas empujan las piernas; de ahí hasta arriba se endereza la cadera. */
export const floorPull =
  (start: Pose['hip'], lean: number) =>
  (s: number): Pose => {
    const low = Math.min(1, s),
      high = Math.max(0, s - 1),
      mid: Point = [-25, 75];
    const hip = s <= 1 ? mixPoint(start, mid, low) : mixPoint(mid, [0, 91], high);
    const d = s <= 1 ? mix(lean, lean + 8, low) : mix(lean + 8, 89, high),
      sh = move(hip, d, BONES.torso);
    return { hip, sh, head: mix(16, 0, s / 2), ...both({ ...legTo(hip, [0, 7]), ...armAt(sh, mix(-92, -86, s / 2)) }) };
  };
const straightPull = (s: number): Pose => {
  const { hip, ...leg } = legs(7, 14),
    sh = move(hip, 76, BONES.torso),
    d = mix(4, -88, s);
  return { hip, sh, head: 6, ...both({ ...leg, ...armAt(sh, d - 4, d + 5) }) };
};
const smithSquat = (s: number): Pose => {
  const hip = mixPoint([-1, 90], [-15, 50], s),
    sh: Point = [2, hip[1] + Math.sqrt(BONES.torso ** 2 - (2 - hip[0]) ** 2)];
  const p: Pose = { hip, sh, head: mix(0, 8, s), ...both({ ...legTo(hip, [12, 7]), ...armAt(sh, 0) }) },
    arm = armTo(sh, backBar(p), true);
  return { ...p, near: { ...p.near, ...arm }, far: { ...p.far, ...arm } };
};
const rail = (x: number, top = 190) =>
  line(
    [
      [x, 0],
      [x, top],
    ],
    'gear',
    4,
  ) +
  line(
    [
      [x - 16, 1.5],
      [x + 16, 1.5],
    ],
    'gear',
    5,
  );
const smithBench = (s: number): Pose => {
  const p = benchPress(0),
    a = armTo(p.sh, [11, mix(108.5, 69, s)]);
  return { ...p, near: { ...p.near, ...a }, far: { ...p.far, ...a } };
};
const smithIncline = (s: number): Pose => {
  const p = inclinePress(0),
    a = armTo(p.sh, [p.sh[0] + 14, p.sh[1] + mix(53.5, 12, s)]);
  return { ...p, near: { ...p.near, ...a }, far: { ...p.far, ...a } };
};
export const inclinePad = (p: Pose) => {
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
};
const barBridge = (s: number): Pose => {
  const p = bridge(s),
    a = armNear(p.sh, move(move(p.hip, 90, 14), 180, 3));
  return { ...p, head: -34 * s, near: { ...p.near, ...a }, far: { ...p.far, ...a } };
};

/* ── Cardio ── */

const DECK = 16;
const treadmill = (g: Gait, s: number) =>
  floor(-70, 84) +
  line(
    [
      [-62, 10],
      [58, 10],
    ],
    'gear',
    11,
  ) +
  line(
    [
      [-60, DECK - 1],
      [56, DECK - 1],
    ],
    'floor',
    2,
  ) +
  passing(g, s, DECK + 0.5) +
  line(
    [
      [56, 10],
      [66, 124],
    ],
    'gear',
    5,
  ) +
  line(
    [
      [50, 124],
      [70, 128],
    ],
    'gear',
    7,
  ) +
  line(
    [
      [62, 108],
      [30, 104],
    ],
    'gear',
    4,
  );
const RISE = 18,
  RUN_IN = 24;
/** Los escalones bajan solos; el pie apoyado baja con ellos y el otro sube al siguiente. */
const stairs = (s: number): Pose => {
  const hip: Point = [0, 108 + 1.5 * cos(720 * s)],
    sh = move(hip, 84, BONES.torso);
  const leg = (turn: number) => {
    const p = (((s + turn) % 1) + 1) % 1,
      stance = 0.6,
      high: Point = [20, 45],
      low: Point = [20 - 2 * RUN_IN * stance, 45 - 2 * RISE * stance];
    if (p < stance) return legNear(hip, mixPoint(high, low, p / stance));
    const u = (p - stance) / (1 - stance),
      e = u * u * (3 - 2 * u),
      at = mixPoint(low, high, e);
    return legNear(hip, [at[0] - 6 * sin(180 * u), at[1] + 13 * sin(180 * u)], -90 - 26 * sin(180 * u));
  };
  const arm = (turn: number) => {
    const a = -90 - 20 * cos(360 * (s + turn));
    return armAt(sh, a, a + 58);
  };
  return { hip, sh, head: 4, near: { ...leg(0), ...arm(0) }, far: { ...leg(0.5), ...arm(0.5) } };
};
const steps = (s: number) => {
  // Con el pie recién apoyado, su escalón está en la parte alta; hay uno cada media vuelta.
  const go = (((s * 2) % 1) + 1) % 1;
  return (
    Array.from({ length: 6 }, (_, i) => {
      const k = 2 - i - go,
        x = 8 + k * RUN_IN,
        top = 38 + k * RISE;
      return top > 5 && top < 72 ? block(x, top, RUN_IN + 1, Math.min(top - 1, RISE + 4)) : '';
    }).join('') +
    line(
      [
        [74, 0],
        [66, 130],
      ],
      'gear',
      5,
    ) +
    line(
      [
        [66, 128],
        [34, 118],
      ],
      'gear',
      4,
    ) +
    line(
      [
        [-34, 2],
        [76, 2],
      ],
      'gear',
      5,
    )
  );
};

export const GYM_SIDE: Record<string, Move> = {
  ex_prensa: {
    box: [-76, -128, 200, 138],
    pose: legPress,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: (p) => [p.hip, p.sh],
    behind: (p) => pressRig(move(p.near.ank, SLED, 9)),
    timeline: reps(
      'Espalda y cadera apoyadas, pies en la plataforma.',
      'Baja hasta el ángulo recto.',
      'La cadera no se despega del asiento.',
      'Empuja sin bloquear las rodillas.',
      [0.6, 1.7, 0.4, 1.3],
    ),
  },
  fx_Calf_Press_On_The_Leg_Press_Machine: {
    box: [-76, -138, 200, 148],
    pose: calfPress,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.hip, p.sh],
    behind: (p) => pressRig(move(toeOf(p.near), SLED, 2)),
    timeline: reps(
      'Solo las puntas en la orilla.',
      'Empuja con las puntas.',
      'Rodillas casi rectas, sin bloquear.',
      'Regresa lento hasta estirar.',
      [0.6, 1.1, 0.7, 1.5],
    ),
  },
  fx_Hack_Squat: {
    box: [-84, -192, 170, 202],
    pose: hack,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: feet,
    behind: (p) => {
      const off = (q: Point, by = 15) => move(q, LEAN + 90, by);
      return (
        floor(-76, 78) +
        line(
          [
            [14, 2],
            [-58, 180],
          ],
          'gear',
          5,
        ) +
        line(
          [
            [-58, 180],
            [-58, 0],
          ],
          'gear',
          4,
        ) +
        line([off(move(p.hip, LEAN, -8)), off(move(p.sh, LEAN, 18))], 'pad', 7) +
        line(
          [
            [14, 8],
            [56, 25],
          ],
          'gear',
          6,
        ) +
        line(
          [
            [54, 22],
            [54, 0],
          ],
          'gear',
          4,
        )
      );
    },
    top: (p) => line([move(move(p.sh, LEAN, 10), LEAN + 90, 12), move(move(p.sh, LEAN, 10), LEAN - 90, 5)], 'pad', 7),
    timeline: reps(
      'Espalda apoyada y hombros en las almohadillas.',
      'Baja con la espalda pegada.',
      'Muslos paralelos a la plataforma.',
      'Empuja con los talones.',
      [0.6, 1.8, 0.4, 1.4],
    ),
  },
  ex_ext_cuadriceps: {
    box: SEATBOX,
    pose: kneeSwing(-94, -3),
    muscles: ['cuadriceps'],
    anchors: (p) => [p.hip, p.near.knee],
    behind: () => chair(100),
    top: (p) => roller(p.near, 1) + round(KNEE, 4, 'steel'),
    timeline: reps(
      'Rodillo sobre los tobillos.',
      'Estira las piernas hasta arriba.',
      'Aguanta un segundo.',
      'Baja lento, sin soltar el peso.',
      [0.6, 1.2, 0.8, 1.7],
    ),
  },
  'fx_Single-Leg_Leg_Extension': {
    box: SEATBOX,
    pose: kneeSwing(-94, -3, true),
    muscles: ['cuadriceps'],
    anchors: (p) => [p.hip, p.near.knee, p.far.ank],
    behind: () => chair(100),
    top: (p) => roller(p.near, 1) + round(KNEE, 4, 'steel'),
    timeline: reps(
      'Rodillo sobre el tobillo.',
      'Estira una pierna hasta arriba.',
      'Aguanta un segundo.',
      'Baja lento. Al terminar, cambia de pierna.',
      [0.6, 1.2, 0.8, 1.7],
    ),
  },
  fx_Seated_Leg_Curl: {
    box: SEATBOX,
    pose: kneeSwing(-4, -100),
    muscles: ['femoral'],
    anchors: (p) => [p.hip, p.near.knee],
    behind: () => chair(100),
    top: (p) => roller(p.near, -1) + round([30, 66], 6, 'pad') + round(KNEE, 4, 'steel'),
    timeline: reps(
      'Rodillo bajo las pantorrillas.',
      'Lleva los talones abajo y atrás.',
      'Los muslos no se despegan.',
      'Regresa lento, casi estirando.',
      [0.6, 1.3, 0.5, 1.7],
    ),
  },
  ex_curl_femoral: {
    box: [-104, -116, 190, 126],
    pose: proneCurl,
    muscles: ['femoral'],
    anchors: (p) => [p.hip, p.near.knee],
    behind: () => floor(-96, 80) + bench(-44, 44, 122),
    top: (p) => roller(p.near, -1) + round(p.near.knee, 4, 'steel'),
    timeline: reps(
      'Boca abajo, rodillo arriba de los talones.',
      'Lleva los talones hacia los glúteos.',
      'La cadera no se despega.',
      'Baja lento, casi estirando.',
      [0.6, 1.3, 0.5, 1.7],
    ),
  },
  fx_Standing_Leg_Curl: {
    box: STANDING,
    pose: standingCurl,
    muscles: ['femoral'],
    anchors: (p) => [p.far.ank, p.near.knee],
    behind: () =>
      floor(-60, 70) +
      column(46, 118) +
      line(
        [
          [46, 112],
          [34, 108],
        ],
        'steel',
        4,
      ) +
      line(
        [
          [46, 62],
          [22, 62],
        ],
        'pad',
        8,
      ),
    top: (p) => roller(p.near, -1),
    timeline: reps(
      'Rodillo detrás del tobillo.',
      'Lleva el talón hacia el glúteo.',
      'La cadera no se mueve.',
      'Baja lento. Al terminar, cambia de pierna.',
      [0.6, 1.2, 0.5, 1.6],
    ),
  },
  fx_Seated_Calf_Raise: {
    box: SEATBOX,
    pose: calfMachine,
    muscles: ['pantorrilla'],
    anchors: (p) => [p.hip, toeOf(p.near)],
    behind: () => floor(-60, 88) + bench(-34, 38, 52) + block(52, 12, 22, 12) + column(80, 66),
    front: (p) => {
      const c = move(mixPoint(p.hip, p.near.knee, 0.72), 90, 14);
      return (
        line([[80, 60], c], 'steel', 3.4) +
        line([move(c, 180, 9), move(c, 0, 9)], 'pad', 8) +
        plate([68, mix(c[1], 60, 0.6)], 12)
      );
    },
    timeline: reps(
      'Puntas apoyadas y almohadilla en los muslos.',
      'Sube los talones lo más que puedas.',
      'Aguanta un segundo.',
      'Baja hasta sentir el estiramiento.',
      [0.7, 1.1, 0.9, 1.5],
    ),
  },
  fx_Leverage_Chest_Press: {
    box: SEATBOX,
    pose: chestMachine,
    muscles: ['pecho', 'triceps'],
    anchors: sat,
    behind: () => chair() + column(-34, 144),
    top: (p) => lever([-34, 140], p.near.hand),
    timeline: reps(
      'Agarres a la mitad del pecho.',
      'Empuja al frente hasta estirar.',
      'La espalda no se despega.',
      'Regresa lento.',
    ),
  },
  fx_Machine_Bench_Press: {
    box: SEATBOX,
    pose: chestMachine,
    muscles: ['pecho', 'triceps'],
    anchors: sat,
    behind: () => chair() + column(-34, 60),
    top: (p) => lever([8, 14], p.near.hand),
    timeline: reps(
      'Espalda apoyada, agarres a la altura del pecho.',
      'Empuja hasta estirar los brazos.',
      'Hombros abajo.',
      'Regresa hasta sentir que el pecho se estira.',
    ),
  },
  fx_Leverage_Incline_Chest_Press: {
    box: SEATBOX,
    pose: inclineMachine,
    muscles: ['pecho', 'hombro'],
    anchors: sat,
    behind: () => chair(102) + column(-42, 146),
    top: (p) => lever([-42, 142], p.near.hand, 30),
    timeline: reps(
      'Agarres en la parte alta del pecho.',
      'Empuja hacia arriba y al frente.',
      'La espalda no se despega.',
      'Regresa lento.',
    ),
  },
  fx_Leverage_Shoulder_Press: {
    box: [-76, -176, 172, 186],
    pose: shoulderMachine,
    muscles: ['hombro', 'triceps'],
    anchors: sat,
    behind: () => chair() + column(-40, 122),
    top: (p) => lever([-40, 118], p.near.hand, 0),
    timeline: reps(
      'Agarres a la altura de los hombros.',
      'Empuja hasta estirar los brazos.',
      'Espalda apoyada.',
      'Baja lento.',
    ),
  },
  fx_Dip_Machine: {
    box: SEATBOX,
    pose: dipMachine,
    muscles: ['triceps', 'pecho'],
    anchors: sat,
    behind: () => chair(92) + column(-38, 76),
    top: (p) => lever([-38, 72], p.near.hand, 0),
    timeline: reps(
      'Codos doblados, pegados al cuerpo.',
      'Empuja hacia abajo hasta estirar.',
      'Hombros lejos de las orejas.',
      'Sube lento hasta el ángulo recto.',
    ),
  },
  fx_Leverage_High_Row: {
    box: [-76, -176, 172, 186],
    pose: highRow,
    muscles: ['espalda'],
    anchors: sat,
    behind: () =>
      floor(-62, 84) +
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
          [70, 2],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [-16, 38],
          [26, 38],
        ],
        'pad',
        7,
      ) +
      column(66, 160),
    top: (p) => round([28, 70], 6, 'pad') + lever([66, 156], p.near.hand, 0),
    timeline: reps(
      'Rodillos en los muslos, brazos estirados arriba.',
      'Jala hacia el torso.',
      'Junta los omóplatos.',
      'Regresa lento hasta estirar.',
    ),
  },
  fx_Leverage_Iso_Row: {
    box: SEATBOX,
    pose: isoRow,
    muscles: ['espalda'],
    anchors: sat,
    behind: () =>
      floor(-62, 84) +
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
          [74, 2],
        ],
        'gear',
        5,
      ) +
      line(
        [
          [-16, 38],
          [26, 38],
        ],
        'pad',
        7,
      ) +
      line(
        [
          [15, 68],
          [15, 92],
        ],
        'pad',
        7,
      ) +
      line(
        [
          [15, 76],
          [70, 60],
        ],
        'gear',
        4,
      ) +
      column(70, 64),
    top: (p) => lever([70, 40], p.near.hand),
    timeline: reps(
      'Agarres a la altura del pecho.',
      'Jala hacia el torso.',
      'Junta los omóplatos, sin echarte atrás.',
      'Regresa lento.',
    ),
  },
  'fx_Lying_T-Bar_Row': {
    box: [-84, -132, 176, 142],
    pose: chestRow,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    behind: (p) => {
      const d = angle(p.hip, p.sh),
        off = (q: Point) => move(q, d - 90, 14);
      return (
        floor(-76, 88) +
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
        line([[-46, 8], p.near.hand, move(p.near.hand, angle([-46, 8], p.near.hand), 24)], 'steel', 3.4)
      );
    },
    top: (p) => round(p.near.hand, 3.4, 'steel') + plate(move(p.near.hand, angle([-46, 8], p.near.hand), 20), 15),
    timeline: reps(
      'Pecho apoyado y brazos estirados.',
      'Jala juntando los omóplatos.',
      'El pecho no se despega.',
      'Baja lento.',
    ),
  },
  fx_Machine_Bicep_Curl: {
    box: SEATBOX,
    pose: armOnPad(-24, -20, 108),
    muscles: ['biceps'],
    anchors: (p) => [p.hip, p.near.elb],
    behind: () => chair(86) + column(40, 72),
    front: (p) => line([move(p.sh, -50, 17), move(p.near.elb, -100, 11)], 'pad', 7),
    top: (p) =>
      line([p.near.elb, p.near.hand], 'steel', 2.4) + handle(p.near.hand, angle(p.near.elb, p.near.hand) + 90),
    timeline: reps(
      'Brazos apoyados en las almohadillas.',
      'Acerca los agarres a los hombros.',
      'Aprieta el bíceps.',
      'Baja lento, casi estirando.',
      [0.6, 1.2, 0.4, 1.7],
    ),
  },
  fx_Machine_Preacher_Curls: {
    box: SEATBOX,
    pose: armOnPad(-46, -42, 86, 80),
    muscles: ['biceps'],
    anchors: (p) => [p.hip, p.near.elb],
    behind: () =>
      floor(-62, 84) +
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
      ),
    front: (p) => line([move(p.sh, -88, 15), move(p.near.elb, -120, 12)], 'pad', 7),
    top: (p) =>
      line([p.near.elb, p.near.hand], 'steel', 2.4) + handle(p.near.hand, angle(p.near.elb, p.near.hand) + 90),
    timeline: reps(
      'Brazos en la almohadilla, palmas arriba.',
      'Sube sin despegar los brazos.',
      'Aprieta el bíceps.',
      'Baja lento.',
      [0.6, 1.2, 0.4, 1.7],
    ),
  },
  fx_Machine_Triceps_Extension: {
    box: SEATBOX,
    pose: armOnPad(-30, 88, -26),
    muscles: ['triceps'],
    anchors: (p) => [p.hip, p.near.elb],
    behind: () => chair(86) + column(40, 70),
    front: (p) => line([move(p.sh, -58, 17), move(p.near.elb, -106, 11)], 'pad', 7),
    top: (p) =>
      line([p.near.elb, p.near.hand], 'steel', 2.4) + handle(p.near.hand, angle(p.near.elb, p.near.hand) + 90),
    timeline: reps(
      'Brazos apoyados y codos doblados.',
      'Estira los codos hasta el final.',
      'Los brazos no se despegan.',
      'Regresa lento.',
      [0.6, 1.2, 0.5, 1.6],
    ),
  },
  fx_Ab_Crunch_Machine: {
    box: SEATBOX,
    pose: abMachine,
    muscles: ['abdomen'],
    anchors: sat,
    behind: (p) => {
      const d = angle(p.hip, p.sh),
        c = move(move(p.sh, d, 2), d + 90, 15);
      return (
        floor(-62, 84) +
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
            [60, 2],
          ],
          'gear',
          5,
        ) +
        line(
          [
            [-10, 38],
            [26, 38],
          ],
          'pad',
          7,
        ) +
        line([[-18, 54], move(c, d, -14)], 'steel', 3.4) +
        line([move(c, d, -14), move(c, d, 12)], 'pad', 7) +
        line(
          [
            [58, 2],
            [56, 22],
          ],
          'gear',
          4,
        )
      );
    },
    top: (p) => round([56, 23], 6, 'pad') + handle(p.near.hand, angle(p.hip, p.sh)),
    timeline: reps(
      'Pies bajo los rodillos y agarres arriba.',
      'Acerca el pecho a las rodillas.',
      'Jala con el abdomen, no con los brazos.',
      'Regresa lento.',
      [0.6, 1.3, 0.5, 1.7],
    ),
  },
  'fx_V-Bar_Pullup': {
    box: [-84, -240, 168, 248],
    pose: pullup,
    muscles: ['espalda', 'biceps'],
    anchors: (p) => [p.near.hand],
    behind: () => rig,
    top: () =>
      line(
        [
          [GRIP[0] - 13, GRIP[1]],
          [GRIP[0] + 13, GRIP[1]],
        ],
        'steel',
        5,
      ),
    timeline: reps(
      'Palmas enfrentadas y brazos estirados.',
      'Baja los hombros y jala.',
      'La barbilla pasa las manos.',
      'Baja lento, sin balancearte.',
      [0.7, 1.4, 0.5, 1.9],
    ),
  },
  'fx_Band_Assisted_Pull-Up': {
    box: [-84, -240, 168, 248],
    muscles: ['espalda'],
    anchors: (p) => [p.near.hand],
    top: grip,
    pose: (s) => {
      const p = pullup(s);
      return {
        ...p,
        near: { ...p.near, ...legAt(p.hip, mix(-66, -60, s), mix(-158, -154, s)) },
        far: { ...p.far, ...legAt(p.hip, -88, -104) },
      };
    },
    behind: (p) => rig + line([GRIP, move(p.near.knee, 20, 6), move(p.near.knee, -110, 8)], 'band', 3.4),
    front: (p) => line([GRIP, move(p.near.knee, 170, 9), move(p.near.knee, -110, 8)], 'band', 3.4),
    timeline: reps(
      'Una rodilla en la liga, brazos estirados.',
      'Jala hasta pasar la barbilla.',
      'Liga más gruesa, más ayuda.',
      'Baja lento.',
      [0.7, 1.4, 0.5, 1.9],
    ),
  },
  ex_fondos: {
    box: [-72, -202, 144, 210],
    pose: bars(68, [22, 138]),
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.near.hand],
    behind: dipBars,
    timeline: reps(
      'Brazos estirados sobre las barras.',
      'Inclina el torso y baja.',
      'Codos en ángulo recto.',
      'Empuja sin encoger los hombros.',
      [0.6, 1.7, 0.4, 1.3],
    ),
  },
  'fx_Dips_-_Triceps_Version': {
    box: [-72, -202, 144, 210],
    pose: bars(86, [14, 142]),
    muscles: ['triceps'],
    anchors: (p) => [p.near.hand],
    behind: dipBars,
    timeline: reps(
      'Brazos estirados y torso recto.',
      'Baja con los codos pegados.',
      'Hasta el ángulo recto, torso recto.',
      'Sube sin encoger los hombros.',
      [0.6, 1.7, 0.4, 1.3],
    ),
  },
  ex_elev_piernas: {
    box: [-84, -224, 176, 232],
    pose: hangLegs([-88, -1], [-92, -3], 0.5),
    muscles: ['abdomen'],
    anchors: (p) => [p.near.hand],
    behind: () => floor(-60, 80) + block(0, 209, 51, 4),
    top: grip,
    timeline: reps(
      'Cuelga con las piernas juntas.',
      'Sube las piernas hasta la cadera.',
      'Sin balancearte.',
      'Baja lento. Si cuesta, dobla las rodillas.',
      [0.6, 1.5, 0.4, 1.9],
    ),
  },
  fx_Hanging_Pike: {
    box: [-84, -240, 176, 248],
    pose: hangLegs([-58, 66], [-128, 66], 1),
    muscles: ['abdomen'],
    anchors: (p) => [p.near.hand],
    behind: () => floor(-60, 80) + block(0, 209, 51, 4),
    top: grip,
    timeline: reps(
      'Cuelga con las rodillas dobladas.',
      'Sube y estira las piernas.',
      'Acerca los pies a la barra.',
      'Baja lento, sin balancearte.',
      [0.6, 2.2, 0.4, 2.4],
    ),
  },
  ex_peso_muerto: {
    box: STANDING,
    pose: floorPull([-26, 50], 33),
    muscles: ['femoral', 'gluteo', 'lumbar'],
    anchors: feet,
    hold: true,
    behind: () => floor(-60, 70),
    front: (p) => plate(p.near.hand),
    timeline: [
      [0.6, 0, 0, 'Barra pegada a las espinillas, espalda recta.'],
      [1.1, 0, 1, 'Empuja el piso con los pies.'],
      [1, 1, 2, 'Levántate con la barra pegada.'],
      [0.5, 2, 2, 'De pie, sin echarte hacia atrás.'],
      [1.2, 2, 1, 'Baja llevando la cadera atrás.'],
      [1.1, 1, 0, 'Luego dobla las rodillas.'],
    ],
  },
  ex_curl_biceps: {
    box: STANDING,
    pose: standCurl,
    muscles: ['biceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    behind: () => floor(-60, 70),
    top: (p) => plate(p.near.hand, 15),
    timeline: reps(
      'Palmas hacia delante y codos pegados.',
      'Sube la barra sin mover los codos.',
      'Aprieta el bíceps.',
      'Baja lento, sin balancearte.',
      [0.6, 1.2, 0.4, 1.6],
    ),
  },
  'fx_Straight-Arm_Pulldown': {
    box: [-72, -192, 158, 200],
    pose: straightPull,
    muscles: ['espalda'],
    anchors: feet,
    behind: (p) =>
      floor(-60, 78) +
      column(76, 184) +
      line(
        [
          [76, 182],
          [66, 182],
        ],
        'gear',
        5,
      ) +
      line([[66, 178], p.near.hand], 'steel', 1.4) +
      round([66, 178], 5, 'steel'),
    top: (p) => round(p.near.hand, 3.4, 'steel'),
    timeline: reps(
      'Frente a la polea, brazos casi rectos.',
      'Lleva la barra en arco a los muslos.',
      'Sin doblar los codos.',
      'Sube lento hasta los hombros.',
    ),
  },
  fx_Smith_Machine_Squat: squat(smithSquat, 'Pies un poco adelante de la barra.', {
    box: [-72, -198, 154, 206],
    behind: () => rail(-8),
    front: (p) => plate(backBar(p)),
    timeline: [
      [0.6, 0, 0, 'Pies un poco adelante de la barra.'],
      [2, 0, 1, 'Baja con la espalda recta.'],
      [0.5, 1, 1, 'Muslos paralelos al piso.'],
      [1.4, 1, 0, 'Sube empujando con todo el pie.'],
    ],
  }),
  fx_Smith_Machine_Bench_Press: {
    box: [-54, -152, 170, 162],
    pose: smithBench,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    behind: () => floor(-46, 108) + rail(11, 148) + bench(-32, 43, 92),
    front: (p) => plate(p.near.hand),
    timeline: reps(
      'Gira la barra para soltarla.',
      'Baja a la mitad del pecho.',
      'Pies firmes en el piso.',
      'Empuja. Al terminar, engancha la barra.',
      [0.6, 1.8, 0.4, 1.2],
    ),
  },
  fx_Smith_Machine_Incline_Bench_Press: {
    box: [-58, -166, 164, 176],
    pose: smithIncline,
    muscles: ['pecho', 'hombro'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    behind: (p) => rail(p.sh[0] + 14, 160) + inclinePad(p),
    front: (p) => plate(p.near.hand),
    timeline: reps(
      'Gira la barra para soltarla.',
      'Baja a la parte alta del pecho.',
      'Pies firmes y espalda en el banco.',
      'Empuja. Al terminar, engancha la barra.',
      [0.6, 1.8, 0.4, 1.2],
    ),
  },
  fx_Barbell_Glute_Bridge: {
    box: [-46, -88, 160, 98],
    pose: barBridge,
    muscles: ['gluteo'],
    anchors: (p) => [p.sh, p.near.ank],
    behind: () => mat(-38, 104),
    front: (p) => plate(move(p.hip, 90, 14)),
    timeline: reps(
      'Barra acolchada sobre la cadera.',
      'Sube la cadera con los talones.',
      'Aprieta los glúteos un segundo.',
      'Baja con control.',
      [0.6, 1.2, 0.9, 1.5],
    ),
  },
  fx_Walking_Treadmill: {
    box: [-80, -204, 172, 212],
    pose: gait(WALK, DECK),
    muscles: ['pantorrilla', 'cuadriceps'],
    anchors: still,
    behind: (_, s) => treadmill(WALK, s),
    ...loop(1.5, [
      'Ponte el seguro y empieza cómodo.',
      'Torso recto y brazos sueltos.',
      'Sin sujetarte de las barras.',
      'Sube la inclinación para exigirte más.',
    ]),
  },
  fx_Running_Treadmill: {
    box: [-80, -204, 172, 212],
    pose: gait(RUN, DECK),
    muscles: ['cuadriceps', 'pantorrilla'],
    anchors: still,
    behind: (_, s) => treadmill(RUN, s),
    ...loop(0.95, [
      'Ponte el seguro y calienta caminando.',
      'Ponte el seguro y calienta caminando.',
      'Pasos cortos, hombros sueltos.',
      'Pasos cortos, hombros sueltos.',
      'Sin sujetarte de las barras.',
      'Termina caminando.',
    ]),
  },
  fx_Stairmaster: {
    box: [-80, -204, 172, 212],
    pose: stairs,
    muscles: ['cuadriceps', 'gluteo'],
    anchors: still,
    behind: (_, s) => floor(-70, 84) + steps(s),
    ...loop(1.7, [
      'Apoya todo el pie en cada escalón.',
      'Torso recto.',
      'Sin cargar tu peso en las barras.',
      'Sube la velocidad solo con buena postura.',
    ]),
  },
};

/* ── De frente o en diagonal ── */

export const g = { front: V(66, 14), back: V(-58, 18), legs: V(66, 24), cross: V(66, 12) };
export const seatArms =
  (frame: Frame, from: number, to: number, elbow = 8, drop = 0.05) =>
  (s: number): Pose3 =>
    build(frame, seatLeg, (sh, k) => {
      const deg = mix(from, to, s),
        dir = (d: number): Vec => [cos(d), -drop, sin(d) * k];
      return armDir(sh, dir(deg + elbow), dir(deg - elbow));
    });
export const seat3 = (view: TurnMove['view'], back = true): Piece[] => [
  solid(
    [
      [[-14, 42, 10], 3],
      [[-14, 42, -10], 3],
      [[22, 42, 10], 3],
      [[22, 42, -10], 3],
    ],
    view,
    'pad',
    -12,
  ),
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
  ...(back
    ? [
        solid(
          [
            [[-16, 48, 10], 3],
            [[-16, 48, -10], 3],
            [[-22, 100, 10], 3],
            [[-22, 100, -10], 3],
          ],
          view,
          'pad',
          -26,
        ),
      ]
    : []),
];
/** Agarre vertical colgado de una palanca que sale de lo alto del respaldo. */
const flyLever = (hand: Vec, pivot: Vec, view: TurnMove['view']): Piece[] => [
  cord([pivot, add(hand, UP, 24), add(hand, UP, -9)], view, 'steel', 3.2, 5),
];
const UPSEAT: Frame = { ...SEAT, chest: [2, 103, 0], top: UP };
const thighs =
  (from: number, to: number) =>
  (s: number): Pose3 =>
    build(
      SEAT,
      (hip, k) => {
        const a = mix(from, to, s);
        return legBy(hip, [cos(a), 0.02, sin(a) * k], [0.12 * cos(a), -1, 0.1 * sin(a) * k], [cos(a), 0, sin(a) * k]);
      },
      (sh, k) => arm3(sh, [4, 46, 19 * k], [-0.6, -0.1, k]),
    );
const thighPads = (p: Pose3, out: 1 | -1, view: TurnMove['view']): Piece[] =>
  (['R', 'L'] as const).flatMap((x) => {
    const k = K[x] * out,
      c = add(p[x].knee, [-4, 0, 10 * k]);
    return [
      solid(
        [
          [add(c, UP, 8), 4],
          [add(c, UP, -8), 4],
        ],
        view,
        'pad',
        out > 0 ? 6 : 2,
      ),
      cord([[2, 36, 5 * K[x]], add(c, UP, -10)], view, 'steel', 3, -14),
    ];
  });
/** Mismo dibujo, con cable de polea en lugar de liga. */
export const asCable = (m: TurnMove): TurnMove => ({
  ...m,
  props: (p, s) => (m.props?.(p, s) ?? []).map((x) => ({ ...x, svg: x.svg.replaceAll('--anim-band', '--anim-steel') })),
});
/** Dos poleas a los lados, a la altura `y`; con `crossed` cada mano toma la del lado contrario. */
export const twin =
  (x: number, y: number, z: number, view: TurnMove['view'], crossed = false) =>
  (p: Pose3): Piece[] =>
    (['R', 'L'] as const).flatMap((side) => {
      const k = K[side],
        from: Vec = [x, y, z * k * (crossed ? -1 : 1)];
      return [
        cord(
          [
            [x, 1, z * k],
            [x, Math.max(y, 60) + 6, z * k],
          ],
          view,
          'gear',
          5,
          -30,
        ),
        cord([from, p[side].hand], view, 'steel', 1.6, 4),
        solid([[from, 3.4]], view, 'steel', 1),
      ];
    });
export const WIDEBOX: TurnMove['box'] = [-126, -196, 252, 216];
export const reaching =
  (start: Vec, end: Vec, pole: Vec, frame: Frame = STAND, leg: Parameters<typeof build>[1] = standLeg) =>
  (s: number): Pose3 =>
    build(frame, leg, (sh, k) => {
      const h = mixVec(start, end, s);
      return arm3(sh, [h[0], h[1], h[2] * k], [pole[0], pole[1], pole[2] * k]);
    });
/** Brazos rectos que van de una dirección a otra, iguales en los dos lados. */
export const sweep =
  (from: Vec, to: Vec, frame: Frame, leg: Parameters<typeof build>[1]) =>
  (s: number): Pose3 =>
    build(frame, leg, (sh, k) => {
      const d: Vec = [mix(from[0], to[0], s), mix(from[1], to[1], s), mix(from[2], to[2], s) * k],
        u = unit(d);
      return armDir(sh, unit(add(u, [-0.08, -0.04, 0.05 * k])), unit(add(u, [0.1, 0.02, -0.04 * k])));
    });
export const stride3 = (hip: Vec, k: 1 | -1) => legBy2(hip, k);
const legBy2 = (hip: Vec, k: 1 | -1) => {
  const ank: Vec = k === 1 ? [22, 7, 10] : [-22, 7, -10],
    knee = legTo([hip[0], hip[1]], [ank[0], ank[1]]).knee;
  return { knee: [knee[0], knee[1], (hip[2] + ank[2]) / 2] as Vec, ank, toe: [1, 0, 0.2 * k] as Vec };
};

export const GYM_TURN: Record<string, TurnMove> = {
  fx_Butterfly: {
    box: [-104, -166, 208, 186],
    view: g.front,
    pose: seatArms(SEAT, 84, 6, 10),
    muscles: ['pecho'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 36, g.front),
    timeline: reps(
      'Agarres a la altura del pecho.',
      'Junta los agarres al frente.',
      'Aprieta el pecho.',
      'Abre lento, con un estiramiento suave.',
    ),
    props: (p) => [
      ...seat3(g.front),
      cord(
        [
          [-24, 100, 0],
          [-24, 140, 0],
        ],
        g.front,
        'gear',
        5,
        -30,
      ),
      ...flyLever(p.R.hand, [-24, 138, 6], g.front),
      ...flyLever(p.L.hand, [-24, 138, -6], g.front),
    ],
  },
  fx_Reverse_Machine_Flyes: {
    box: [-104, -166, 208, 186],
    view: g.back,
    pose: seatArms(UPSEAT, 4, 88, 6),
    muscles: ['hombros', 'espalda'],
    anchors: feet3,
    ground: shadow(16, 0, 44, 36, g.back),
    timeline: reps(
      'Pecho en el respaldo, brazos al frente.',
      'Abre los brazos hacia atrás.',
      'Junta los omóplatos.',
      'Regresa lento.',
    ),
    props: (p) => [
      ...seat3(g.back, false),
      solid(
        [
          [[17, 66, 9], 3],
          [[17, 66, -9], 3],
          [[17, 100, 9], 3],
          [[17, 100, -9], 3],
        ],
        g.back,
        'pad',
        -20,
      ),
      cord(
        [
          [24, 1, 0],
          [24, 142, 0],
        ],
        g.back,
        'gear',
        5,
        -30,
      ),
      ...flyLever(p.R.hand, [24, 140, 6], g.back),
      ...flyLever(p.L.hand, [24, 140, -6], g.back),
    ],
  },
  fx_Thigh_Abductor: {
    box: [-88, -140, 176, 176],
    view: g.legs,
    pose: thighs(8, 42),
    muscles: ['gluteos'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(16, 0, 46, 40, g.legs),
    props: (p) => [...seat3(g.legs), ...thighPads(p, 1, g.legs)],
    timeline: reps(
      'Almohadillas por fuera de las rodillas.',
      'Abre las piernas contra la resistencia.',
      'El torso no se mueve.',
      'Regresa lento, sin soltar el peso.',
    ),
  },
  fx_Thigh_Adductor: {
    box: [-88, -140, 176, 176],
    view: g.legs,
    pose: thighs(42, 10),
    muscles: ['aductor-der', 'aductor-izq'],
    anchors: (p) => [p.pelvis, p.chest],
    ground: shadow(16, 0, 46, 40, g.legs),
    props: (p) => [...seat3(g.legs), ...thighPads(p, -1, g.legs)],
    timeline: reps(
      'Almohadillas por dentro de las rodillas.',
      'Junta las piernas contra la resistencia.',
      'Aprieta un momento.',
      'Abre lento, con un estiramiento suave.',
    ),
  },
  fx_Cable_Internal_Rotation: asCable(
    rotation(46, -58, 74, [
      [0.6, 0, 0, 'Codo pegado al cuerpo, en ángulo recto.'],
      [1.2, 0, 1, 'Gira el antebrazo hacia el abdomen.'],
      [0.5, 1, 1, 'El codo no se mueve.'],
      [1.6, 1, 0, 'Regresa lento. Luego cambia de brazo.'],
    ]),
  ),
  fx_Cable_Crossover: {
    box: WIDEBOX,
    view: g.cross,
    pose: sweep(
      [-0.16, 0.17, 1],
      [0.6, -0.77, -0.3],
      { ...STAND, pelvis: [2, 88, 0], chest: add([2, 88, 0], [sin(12), cos(12), 0], BONES.torso) },
      stride3,
    ),
    muscles: ['pecho'],
    anchors: feet3,
    ground: shadow(4, 0, 40, 40, g.cross),
    timeline: reps(
      'Entre las poleas altas, un paso al frente.',
      'Junta las manos frente al cuerpo.',
      'Aprieta el pecho.',
      'Abre lento, codos un poco doblados.',
      [0.6, 1.7, 0.6, 1.9],
    ),
    props: twin(-14, 172, 104, g.cross),
  },
};
