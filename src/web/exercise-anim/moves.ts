import {
  ARM,
  BONES,
  angle,
  armAt,
  armTo,
  at,
  distance,
  legAt,
  legTo,
  mix,
  mixPoint,
  move,
  type Muscle,
  type Point,
  type Pose,
  type Side,
} from './body';

/** Fase: segundos, avance inicial, avance final y texto. El avance va de 0 (inicio) a 1 (final); -1 es el otro lado. */
type Phase = [number, number, number, string];
export type BaseMove = {
  /** Encuadre del SVG: x, y, ancho y alto, con y hacia abajo. */
  box: [number, number, number, number];
  timeline: Phase[];
  /** Postura que se aguanta: el músculo se marca todo el tiempo. */
  hold?: boolean;
  /** Segundo del bucle que se queda fijo mientras corre el tiempo de la serie. */
  steadyAt?: number;
  /** Encuadre cerrado a la parte que se mueve: el resto del cuerpo puede quedar fuera. */
  closeUp?: boolean;
  /** Velocidad pareja en cada fase, como al pedalear. */
  steady?: boolean;
};
/** Movimiento que se entiende de perfil. */
export type Move = BaseMove & {
  pose: (s: number) => Pose;
  muscles: Muscle[];
  /** Puntos que no deben moverse: apoyos y agarres fijos. */
  anchors: (p: Pose) => Point[];
  /** Pierna que trabaja, si cambia con el lado. */
  working?: (s: number) => 'near' | 'far';
  behind?: (p: Pose, s: number) => string;
  front?: (p: Pose, s: number) => string;
  top?: (p: Pose, s: number) => string;
};

/* ── Piso y equipo ── */

export const line = (ps: Point[], color: string, w: number, extra = '') =>
  `<path d="M${ps.map(at).join('L')}" fill="none" stroke="var(--anim-${color})" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
export const floor = (a: number, b: number) =>
  line(
    [
      [a, -1],
      [b, -1],
    ],
    'floor',
    2,
  );
export const block = (x: number, top: number, w: number, h: number, color = 'gear') =>
  `<rect x="${x}" y="${-top}" width="${w}" height="${h}" rx="2.5" fill="var(--anim-${color})"/>`;
export const bench = (x: number, top: number, w: number) =>
  block(x + 7, top - 5, 4, top - 5) + block(x + w - 11, top - 5, 4, top - 5) + block(x, top, w, 7, 'pad');
/** Disco de perfil: transparente para no tapar el cuerpo. */
export const plate = (p: Point, r = 22) =>
  `<g transform="translate(${at(p)})"><circle r="${r}" fill="var(--anim-steel)" fill-opacity=".14" stroke="var(--anim-steel)" stroke-width="2"/><circle r="3" fill="var(--anim-steel)"/></g>`;
export const dumbbell = (p: Point, turn = 0) =>
  `<g transform="translate(${at(p)}) rotate(${turn})" fill="var(--anim-steel)"><rect x="-11" y="-1.8" width="22" height="3.6"/><rect x="-15" y="-6" width="7" height="12" rx="2"/><rect x="8" y="-6" width="7" height="12" rx="2"/></g>`;
export const dumbbellEnd = (p: Point) =>
  `<g transform="translate(${at(p)})"><circle r="8" fill="var(--anim-steel)" fill-opacity=".45" stroke="var(--anim-steel)" stroke-width="2"/></g>`;
/** Recorrido de un punto del cuerpo, en línea de puntos. */
const trail = (point: (s: number) => Point, from = 0, to = 1) =>
  line(
    Array.from({ length: 17 }, (_, i) => point(mix(from, to, i / 16))),
    'muscle',
    1.4,
    'stroke-dasharray="1 4" opacity=".75"',
  );

export const both = (side: Side) => ({ near: side, far: side });
export const feet = (p: Pose): Point[] => [p.near.ank, p.far.ank];
export const STANDING: Move['box'] = [-72, -186, 154, 194];

/* ── De pie: sentadillas y peso muerto ── */

/** Pies fijos; `shin` y `thigh` son la inclinación de espinilla y muslo desde la vertical. */
export function legs(shin: number, thigh: number, ank: Point = [0, 7]) {
  const knee = move(ank, 90 - shin, BONES.shin);
  return { knee, ank, foot: -90, hip: move(knee, 90 + thigh, BONES.thigh) };
}
/** Sentadilla: el torso se inclina lo justo para mantener los hombros sobre los pies. */
function squatBase(s: number, shoulderX: number) {
  const { hip, ...leg } = legs(mix(2, 31, s), mix(3, 87, s));
  const x = mix(1, shoulderX, s);
  const sh: Point = [x, hip[1] + Math.sqrt(BONES.torso ** 2 - (x - hip[0]) ** 2)];
  return { hip, sh, leg, head: mix(0, 20, s), lean: angle(hip, sh) };
}
export const squatWith =
  (shoulderX: number, arm: (b: ReturnType<typeof squatBase>, s: number) => { elb: Point; hand: Point }) =>
  (s: number): Pose => {
    const b = squatBase(s, shoulderX);
    return { hip: b.hip, sh: b.sh, head: b.head, ...both({ ...b.leg, ...arm(b, s) }) };
  };
export const squat = (pose: Move['pose'], start: string, extra: Partial<Move> = {}): Move => ({
  box: STANDING,
  pose,
  muscles: ['cuadriceps', 'gluteo'],
  anchors: feet,
  timeline: [
    [0.6, 0, 0, start],
    [2, 0, 1, 'Baja la cadera hacia atrás, con el pecho arriba.'],
    [0.6, 1, 1, 'Muslos casi paralelos al piso y talones apoyados.'],
    [1.4, 1, 0, 'Sube empujando el piso con los talones.'],
  ],
  ...extra,
  behind: (p, s) =>
    floor(-60, 70) +
    trail((u) => {
      const h = pose(u).hip;
      return [h[0] - 15, h[1]];
    }) +
    (extra.behind?.(p, s) ?? ''),
});
/** La barra va sobre la espalda alta, detrás del cuello. */
export const backBar = (p: Pose): Point => move(move(p.sh, angle(p.hip, p.sh) + 90, 9), angle(p.hip, p.sh), 3);
export const backSquat = squatWith(12, (b) => armTo(b.sh, move(move(b.sh, b.lean + 90, 9), b.lean, 3), true));
const chestWeight = (sh: Point, lean: number): Point => move(move(sh, lean - 90, 17), lean, -9);

/** Frente de la pierna a la altura `y`: por ahí baja el peso, pegado al cuerpo. */
function shinFront(hip: Point, knee: Point, ank: Point, y: number): number {
  const [a, b] = y < knee[1] ? [ank, knee] : [knee, hip];
  return mix(a[0], b[0], (y - a[1]) / (b[1] - a[1])) + mix(9.2, 11.5, Math.max(0, Math.min(1, (y - 40) / 45)));
}
export const hinge =
  (lean: number, thigh: number, shin = 3) =>
  (s: number): Pose => {
    const { hip, ...leg } = legs(mix(4, shin, s), mix(6, thigh, s));
    const sh = move(hip, 90 - mix(1, lean, s), BONES.torso);
    // Con los brazos rectos, la altura de las manos sale del largo del brazo.
    let y = 70;
    for (let i = 0; i < 60; i++) {
      const dx = shinFront(hip, leg.knee, leg.ank, y) - sh[0];
      y = mix(y, sh[1] - Math.sqrt(ARM ** 2 - dx * dx), 0.5);
    }
    return {
      hip,
      sh,
      head: mix(0, 14, s),
      ...both({ ...leg, ...armAt(sh, angle(sh, [shinFront(hip, leg.knee, leg.ank, y), y])) }),
    };
  };
export const deadlift = (pose: Move['pose'], start: string, weight: (p: Point) => string): Move => ({
  box: STANDING,
  pose,
  muscles: ['femoral', 'gluteo'],
  anchors: feet,
  timeline: [
    [0.6, 0, 0, start],
    [2.2, 0, 1, 'Lleva la cadera hacia atrás, con la espalda recta.'],
    [0.6, 1, 1, 'Detente al sentir el estiramiento atrás del muslo.'],
    [1.5, 1, 0, 'Empuja la cadera al frente y aprieta los glúteos.'],
  ],
  behind: () =>
    floor(-60, 70) +
    trail((u) => {
      const h = pose(u).hip;
      return [h[0] - 14, h[1]];
    }),
  front: (p) => weight(p.near.hand),
});

/* ── Zancada ── */

/** Tobillo al levantar el talón `lift` grados con la punta del pie fija en `toe`. */
export const onToes = (toe: Point, lift: number) => ({ ank: move(toe, 157.6 - lift, 18.4), foot: -90 - lift });
export const toeOf = (l: Side): Point => move(move(l.ank, l.foot, 7), l.foot + 90, 17);
/** Zancada con la pierna cercana; con `s` negativo, con la otra. */
export const lunge = (side: number): Pose => {
  const s = Math.abs(side);
  const step = Math.min(1, s * 2),
    drop = Math.max(0, s * 2 - 1);
  const hip = s < 0.5 ? mixPoint([-23, 90], [15, 76.5], step) : mixPoint([15, 76.5], [23, 51], drop);
  const sh = move(hip, 88, BONES.torso);
  const arm = armAt(sh, -93, -84);
  const front: Point = [mix(-26, 62, step), 7 + 9 * Math.sin(Math.PI * step)];
  const back = onToes([-9, 0], mix(0, 35, step) + 25 * drop);
  const lead = { ...legTo(hip, front), ...arm },
    rear = { ...legTo(hip, back.ank, back.foot), ...arm };
  return { hip, sh, head: 0, near: side < 0 ? rear : lead, far: side < 0 ? lead : rear };
};

/* ── Puentes y hip thrust: boca arriba, cabeza a la izquierda ── */

export const bridge = (s: number, raised = false): Pose => {
  const sh: Point = [0, 10];
  const hip = move(sh, mix(0, 24.8, s), BONES.torso);
  const arm = armAt(sh, -6);
  const planted = { ...legTo(hip, [84.4, 7]), ...arm };
  return { hip, sh, head: mix(0, -24, s), near: planted, far: raised ? { ...legAt(hip, 62, 60), ...arm } : planted };
};
export const mat = (a: number, b: number) =>
  `<rect x="${a}" y="0" width="${b - a}" height="4" rx="2" fill="var(--anim-pad)" opacity=".6"/>`;
const bridgeMove = (extra: Partial<Move> = {}, raised = false): Move => ({
  box: [-40, -76, 158, 90],
  pose: (s) => bridge(s, raised),
  muscles: ['gluteo', 'femoral'],
  anchors: (p) => [p.sh, p.near.ank],
  timeline: [
    [0.6, 0, 0, 'Boca arriba, con los pies apoyados en el piso.'],
    [1.4, 0, 1, 'Sube la cadera apretando los glúteos.'],
    [1, 1, 1, 'Forma una línea de rodillas a hombros.'],
    [1.6, 1, 0, 'Baja lento.'],
  ],
  behind: () => mat(-34, 112),
  ...extra,
});
const thrust = (s: number): Pose => {
  const sh: Point = [0, 46];
  const hip = move(sh, mix(-36, 0, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(-30, -22, s),
    ...both({ ...legTo(hip, [93, 7]), ...armTo(sh, move(hip, angle(hip, sh) - 90, 12)) }),
  };
};

/* ── En cuatro puntos ── */

export const KNEE_HIP: Point = [0, 50];
export const KNEE_SH: Point = move(KNEE_HIP, 10.3, BONES.torso);
export const kneeling = legAt(KNEE_HIP, -90, -180, 90);
export const support = armAt(KNEE_SH, -90);
const kickback = (s: number): Pose => ({
  hip: KNEE_HIP,
  sh: KNEE_SH,
  head: 4,
  near: { ...legAt(KNEE_HIP, mix(-90, -172, s), mix(-180, -262, s), mix(-270, -262, s)), ...support },
  far: { ...kneeling, ...support },
});
const reach = (leg: number, arm: number): Side => ({
  ...legAt(KNEE_HIP, mix(-90, -180, leg), -180, mix(-270, -180, leg)),
  ...armAt(KNEE_SH, mix(-90, 10, arm)),
});
const birdDog = (s: number): Pose => ({
  hip: KNEE_HIP,
  sh: KNEE_SH,
  head: 4,
  near: reach(Math.max(0, -s), Math.max(0, s)),
  far: reach(Math.max(0, s), Math.max(0, -s)),
});
const deadBug = (s: number): Pose => {
  const hip: Point = [0, 11],
    sh: Point = [-50, 11];
  const side = (arm: number, leg: number): Side => ({
    ...legAt(hip, mix(90, 7, leg), mix(0, 3, leg)),
    ...armAt(sh, mix(90, 171, arm), mix(90, 173, arm)),
  });
  const a = Math.max(0, s),
    b = Math.max(0, -s);
  return { hip, sh, head: 0, near: side(a, b), far: side(b, a) };
};

/* ── Boca abajo ── */

/** Tobillo con el pie apoyado en las puntas. */
export const TOES: Point = [7, 17.5];
const pushup = (s: number): Pose => {
  const d = mix(18, 0, s);
  const hip = move(TOES, d, BONES.shin + BONES.thigh);
  const sh = move(hip, d, BONES.torso);
  return {
    hip,
    sh,
    head: 6,
    ...both({ knee: move(TOES, d, BONES.shin), ank: TOES, foot: 180, ...armTo(sh, [134, 3.4]) }),
  };
};
const plank = (s: number): Pose => {
  const elb: Point = [140, 5];
  const x = mix(136.6, 140, s);
  const sh: Point = [x, 5 + Math.sqrt(BONES.upper ** 2 - (x - 140) ** 2)];
  // De las rodillas apoyadas al cuerpo en línea.
  const line = angle(TOES, sh);
  const knee = move(TOES, mix(-14, line, s), BONES.shin);
  const d = distance(knee, sh);
  const bend =
    Math.acos(Math.min(1, (BONES.thigh ** 2 + d * d - BONES.torso ** 2) / (2 * BONES.thigh * d))) * (180 / Math.PI);
  const hip = move(knee, angle(knee, sh) + bend, BONES.thigh);
  return { hip, sh, head: 6, ...both({ knee, ank: TOES, foot: 180, elb, hand: move(elb, -1, BONES.fore) }) };
};
const superman = (s: number): Pose => {
  const hip: Point = [0, 11];
  const sh = move(hip, mix(0, 14, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(4, 0, s),
    ...both({ ...legAt(hip, mix(183, 169, s), mix(183, 164, s), mix(92, 76, s)), ...armAt(sh, mix(-5, 21, s)) }),
  };
};

/* ── Barra, polea y mancuerna ── */

export const benchPress = (s: number): Pose => {
  const sh: Point = [0, 54],
    hip: Point = [50, 54];
  return { hip, sh, head: 0, ...both({ ...legTo(hip, [84, 7]), ...armTo(sh, mixPoint([2, 109], [16, 69], s)) }) };
};
export const pushdown = (s: number): Pose => {
  const { hip, ...leg } = legs(6, 8);
  const sh = move(hip, 82, BONES.torso);
  return { hip, sh, head: 4, ...both({ ...leg, ...armAt(sh, -98, mix(12, -92, s)) }) };
};
export const PULLEY: Point = [40, 172];
export const barRow = (s: number): Pose => {
  const { hip, ...leg } = legs(8, 30);
  const sh = move(hip, 38, BONES.torso);
  return {
    hip,
    sh,
    head: 16,
    ...both({ ...leg, ...armTo(sh, mixPoint([sh[0] - 1, sh[1] - 55.9], move(move(hip, 38, 19), -52, 14), s)) }),
  };
};
const oneArmRow = (s: number): Pose => {
  const hip: Point = [-2, 91];
  const sh = move(hip, 11, BONES.torso);
  return {
    hip,
    sh,
    head: 8,
    near: { ...legTo(hip, [-6, 7]), ...armTo(sh, mixPoint([sh[0] - 1, sh[1] - 55.9], [19, 87], s)) },
    far: { ...legAt(hip, -90, -180, 90), ...armAt(sh, -90) },
  };
};
export const pulldown = (s: number): Pose => {
  const hip: Point = [0, 55];
  const sh = move(hip, mix(95, 104, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(4, -4, s),
    ...both({ ...legTo(hip, [41, 7]), ...armTo(sh, mixPoint([8, 158], [6, 104], s)) }),
  };
};
export const GRIP: Point = [0, 206];
export const pullup = (s: number): Pose => {
  const sh = mixPoint([-3, 150.2], [-14, 203], s);
  const hip = move(sh, mix(-91, -84, s), BONES.torso);
  return {
    hip,
    sh,
    head: mix(4, 6, s),
    ...both({ ...legAt(hip, mix(-90, -84, s), mix(-108, -116, s)), ...armTo(sh, GRIP) }),
  };
};
const calfRaise = (s: number): Pose => {
  const { ank, foot } = onToes([17, 14], mix(-16, 34, s));
  const { hip, knee } = legs(2, 3, ank);
  const sh = move(hip, 90, BONES.torso);
  return { hip, sh, head: 0, ...both({ knee, ank, foot, ...armTo(sh, [sh[0] + 15, sh[1] + 2]) }) };
};

export const FIRST_MOVES: Record<string, Move> = {
  fx_Bodyweight_Squat: squat(
    squatWith(7, (b, s) => armAt(b.sh, mix(-88, 0, s), mix(-82, 5, s))),
    'De pie, con los pies al ancho de los hombros.',
  ),
  ex_sentadilla: squat(backSquat, 'De pie, con la barra en la espalda alta.', {
    box: [-72, -192, 154, 200],
    front: (p) => plate(backBar(p)),
  }),
  ex_sentadilla_goblet: squat(
    squatWith(3, (b) => armTo(b.sh, chestWeight(b.sh, b.lean))),
    'De pie, con el peso pegado al pecho.',
    { front: (p) => dumbbell(p.near.hand, 90 - (angle(p.hip, p.sh) - 90)) },
  ),
  fx_Dumbbell_Squat: squat(
    squatWith(9, (b) => armAt(b.sh, -90)),
    'De pie, con una mancuerna en cada mano.',
    { behind: (p) => dumbbell([p.far.hand[0] + 4, p.far.hand[1] + 2]), top: (p) => dumbbell(p.near.hand) },
  ),
  ex_zancadas: {
    box: [-72, -186, 166, 194],
    pose: lunge,
    muscles: ['cuadriceps', 'gluteo'],
    working: (s) => (s < 0 ? 'far' : 'near'),
    // La punta del pie de atrás.
    anchors: (p) => [toeOf(p.near.ank[0] < p.far.ank[0] ? p.near : p.far)],
    timeline: [
      [0.6, 0, 0, 'De pie, con el torso recto.'],
      [1.2, 0, 0.5, 'Da un paso largo hacia delante.'],
      [1.3, 0.5, 1, 'Baja la rodilla de atrás cerca del piso.'],
      [0.5, 1, 1, 'La rodilla de adelante queda sobre el pie.'],
      [1.8, 1, 0, 'Empuja con el pie de adelante para subir.'],
      [0.4, 0, 0, 'Cambia de pierna.'],
      [1.2, 0, -0.5, 'Da el paso con la otra pierna.'],
      [1.3, -0.5, -1, 'Baja la rodilla de atrás cerca del piso.'],
      [0.5, -1, -1, 'La rodilla de adelante queda sobre el pie.'],
      [1.8, -1, 0, 'Empuja con el pie de adelante para subir.'],
    ],
    behind: () => floor(-60, 86),
  },
  ex_peso_muerto_rumano: deadlift(hinge(65, 33), 'De pie, con la barra pegada a los muslos.', (p) => plate(p)),
  'fx_Stiff-Legged_Dumbbell_Deadlift': deadlift(
    hinge(70, 34),
    'De pie, con las mancuernas frente a los muslos.',
    dumbbellEnd,
  ),
  ex_hip_thrust: {
    box: [-48, -86, 174, 96],
    pose: thrust,
    muscles: ['gluteo', 'femoral'],
    anchors: (p) => [p.sh, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Espalda alta en el banco y barra sobre la cadera.'],
      [1.3, 0, 1, 'Sube la cadera apretando los glúteos.'],
      [1, 1, 1, 'Queda recto de rodillas a hombros.'],
      [1.7, 1, 0, 'Baja con control, sin arquear la espalda.'],
    ],
    behind: () => floor(-44, 120) + bench(-40, 37, 46),
    front: (p) => plate(p.near.hand),
  },
  fx_Butt_Lift_Bridge: bridgeMove(),
  fx_Single_Leg_Glute_Bridge: bridgeMove(
    {
      box: [-46, -130, 170, 142],
      timeline: [
        [0.6, 0, 0, 'Un pie en el piso y la otra pierna levantada.'],
        [1.4, 0, 1, 'Sube la cadera empujando con el talón.'],
        [1, 1, 1, 'Mantén la cadera pareja, sin girarla.'],
        [1.6, 1, 0, 'Baja lento. Al terminar, cambia de pierna.'],
      ],
    },
    true,
  ),
  fx_Hip_Lift_with_Band: bridgeMove({
    timeline: [
      [0.6, 0, 0, 'Boca arriba, con la liga sobre la cadera.'],
      [1.4, 0, 1, 'Sube la cadera contra la liga.'],
      [1, 1, 1, 'Aprieta los glúteos un segundo.'],
      [1.6, 1, 0, 'Baja lento, sin soltar la tensión.'],
    ],
    front: ({ hip }) =>
      line(
        [
          [hip[0] - 9, 0],
          [hip[0] - 7, hip[1] + 8],
          [hip[0], hip[1] + 12],
          [hip[0] + 7, hip[1] + 9],
          [hip[0] + 9, 0],
        ],
        'band',
        3.4,
      ),
  }),
  fx_Glute_Kickback: {
    box: [-66, -112, 158, 122],
    pose: kickback,
    muscles: ['gluteo'],
    anchors: (p) => [p.far.knee, p.near.hand],
    timeline: [
      [0.6, 0, 0, 'En cuatro puntos, con la espalda recta.'],
      [1.3, 0, 1, 'Empuja el pie hacia atrás y arriba.'],
      [0.6, 1, 1, 'Aprieta el glúteo sin arquear la espalda.'],
      [1.5, 1, 0, 'Baja lento. A la mitad, cambia de pierna.'],
    ],
    behind: () => mat(-58, 84),
  },
  ex_pantorrilla: {
    box: [-72, -200, 154, 208],
    pose: calfRaise,
    muscles: ['pantorrilla'],
    anchors: (p) => [toeOf(p.near)],
    timeline: [
      [0.7, 0, 0, 'Talones abajo, con la pantorrilla estirada.'],
      [1.2, 0, 1, 'Sube los talones lo más alto que puedas.'],
      [1, 1, 1, 'Aguanta un segundo arriba.'],
      [1.6, 1, 0, 'Baja lento hasta estirar.'],
    ],
    behind: ({ sh }) =>
      floor(-60, 70) +
      block(7, 14, 28, 14) +
      block(58, 176, 6, 176) +
      line(
        [
          [61, sh[1] + 9],
          [sh[0] + 6, sh[1] + 9],
        ],
        'gear',
        4,
      ),
    top: ({ sh }) => block(sh[0] - 9, sh[1] + 11, 17, 6, 'pad'),
  },
  ex_lagartijas: {
    box: [-14, -88, 194, 98],
    pose: pushup,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.near.hand, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Cuerpo recto de cabeza a talones.'],
      [1.6, 0, 1, 'Baja el pecho con los codos hacia atrás.'],
      [0.4, 1, 1, 'El pecho queda casi en el piso.'],
      [1.2, 1, 0, 'Empuja sin dejar caer la cadera.'],
    ],
    behind: () => floor(-8, 172),
  },
  ex_press_banca: {
    box: [-54, -140, 170, 150],
    pose: benchPress,
    muscles: ['pecho', 'triceps'],
    anchors: (p) => [p.sh, p.hip, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Brazos estirados, con la barra sobre los hombros.'],
      [1.8, 0, 1, 'Baja la barra a la mitad del pecho.'],
      [0.4, 1, 1, 'Pies firmes y cadera pegada al banco.'],
      [1.2, 1, 0, 'Empuja hasta estirar los brazos.'],
    ],
    behind: () => floor(-46, 108) + bench(-32, 43, 92),
    front: (p) => plate(p.near.hand),
  },
  ex_ext_triceps: {
    box: STANDING,
    pose: pushdown,
    muscles: ['triceps'],
    anchors: (p) => [p.near.elb, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Codos pegados al cuerpo y antebrazos arriba.'],
      [1.2, 0, 1, 'Empuja hacia abajo sin mover los codos.'],
      [0.6, 1, 1, 'Estira los brazos por completo.'],
      [1.5, 1, 0, 'Sube lento hasta la altura del codo.'],
    ],
    behind: (p) =>
      floor(-60, 74) +
      block(62, 180, 6, 180) +
      block(38, 180, 28, 5) +
      line([PULLEY, p.near.hand], 'steel', 1.4) +
      `<circle cx="${PULLEY[0]}" cy="${-PULLEY[1]}" r="5" fill="var(--anim-steel)"/>`,
    top: (p) =>
      `<circle cx="${p.near.hand[0].toFixed(1)}" cy="${(-p.near.hand[1]).toFixed(1)}" r="3" fill="var(--anim-steel)"/>`,
  },
  ex_remo_barra: {
    box: [-72, -164, 154, 172],
    pose: barRow,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Torso inclinado, espalda recta y barra colgando.'],
      [1.2, 0, 1, 'Jala la barra hacia el abdomen.'],
      [0.6, 1, 1, 'Junta los omóplatos.'],
      [1.6, 1, 0, 'Baja con control, sin mover la espalda.'],
    ],
    behind: () => floor(-60, 70),
    front: (p) => plate(p.near.hand),
  },
  ex_remo_mancuerna: {
    box: [-66, -140, 164, 148],
    pose: oneArmRow,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.sh, p.far.hand, p.far.knee, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Rodilla y mano en el banco, espalda recta.'],
      [1.2, 0, 1, 'Jala la mancuerna hacia la cadera.'],
      [0.6, 1, 1, 'El codo sube pegado al cuerpo.'],
      [1.6, 1, 0, 'Baja lento sin girar el torso.'],
    ],
    behind: () => floor(-60, 90) + bench(-54, 44, 124),
    top: (p) => dumbbell(p.near.hand),
  },
  ex_jalon_pecho: {
    box: [-72, -202, 154, 210],
    pose: pulldown,
    muscles: ['espalda'],
    anchors: (p) => [p.hip, p.near.ank],
    timeline: [
      [0.6, 0, 0, 'Sentado, con los brazos estirados arriba.'],
      [1.3, 0, 1, 'Jala la barra hacia la parte alta del pecho.'],
      [0.6, 1, 1, 'Codos hacia abajo y pecho arriba.'],
      [1.7, 1, 0, 'Sube lento hasta estirar los brazos.'],
    ],
    behind: (p) =>
      floor(-60, 74) +
      block(-18, 44, 36, 6, 'pad') +
      block(-3, 38, 6, 38) +
      block(62, 196, 6, 196) +
      block(4, 196, 62, 5) +
      line([[8, 192], p.near.hand], 'steel', 1.4) +
      line(
        [
          [65, 74],
          [30, 74],
        ],
        'gear',
        4,
      ),
    top: (p) =>
      `<circle cx="28" cy="-71" r="6" fill="var(--anim-pad)"/><circle cx="${p.near.hand[0].toFixed(1)}" cy="${(-p.near.hand[1]).toFixed(1)}" r="3" fill="var(--anim-steel)"/>`,
  },
  ex_dominadas: {
    box: [-84, -240, 168, 248],
    pose: pullup,
    muscles: ['espalda'],
    anchors: (p) => [p.near.hand],
    timeline: [
      [0.7, 0, 0, 'Cuelga de la barra con los brazos estirados.'],
      [1.4, 0, 1, 'Baja los hombros y jala con la espalda.'],
      [0.5, 1, 1, 'La barbilla pasa la barra.'],
      [1.9, 1, 0, 'Baja lento, sin balancearte.'],
    ],
    behind: () => floor(-60, 60) + block(46, 212, 5, 212) + block(0, 209, 51, 4),
    top: () => `<circle cx="${GRIP[0]}" cy="${-GRIP[1]}" r="3.4" fill="var(--anim-steel)"/>`,
  },
  ex_plancha: {
    box: [-14, -76, 200, 86],
    pose: plank,
    muscles: ['abdomen'],
    anchors: (p) => [p.near.elb, p.near.ank],
    hold: true,
    steadyAt: 3,
    timeline: [
      [0.8, 0, 0, 'Codos debajo de los hombros y rodillas apoyadas.'],
      [1.3, 0, 1, 'Sube las rodillas hasta quedar recto.'],
      [3.2, 1, 1, 'Aprieta abdomen y glúteos, y respira.'],
      [1.2, 1, 0, 'Al terminar, apoya las rodillas.'],
    ],
    behind: () => mat(-6, 178),
  },
  ex_bird_dog: {
    box: [-108, -92, 232, 102],
    pose: birdDog,
    muscles: ['lumbar', 'gluteo'],
    working: (s) => (s > 0 ? 'far' : 'near'),
    anchors: (p) => [p.hip, p.sh],
    timeline: [
      [0.6, 0, 0, 'En cuatro puntos, con la espalda recta.'],
      [1.4, 0, 1, 'Estira un brazo y la pierna contraria.'],
      [1, 1, 1, 'Aguanta sin girar la cadera.'],
      [1.2, 1, 0, 'Regresa lento al centro.'],
      [0.4, 0, 0, 'Cambia de lado.'],
      [1.4, 0, -1, 'Ahora el otro brazo y la otra pierna.'],
      [1, -1, -1, 'Aguanta sin girar la cadera.'],
      [1.2, -1, 0, 'Regresa lento al centro.'],
    ],
    behind: () => mat(-62, 90),
  },
  fx_Dead_Bug: {
    box: [-122, -92, 226, 104],
    pose: deadBug,
    muscles: ['abdomen'],
    anchors: (p) => [p.hip, p.sh],
    hold: true,
    timeline: [
      [0.5, 0, 0, 'Boca arriba, brazos al techo y rodillas dobladas.'],
      [1.7, 0, 1, 'Estira un brazo atrás y la pierna contraria.'],
      [0.5, 1, 1, 'La espalda baja sigue pegada al piso.'],
      [1.3, 1, 0, 'Regresa al centro.'],
      [0.4, 0, 0, 'Cambia de lado.'],
      [1.7, 0, -1, 'Ahora el otro brazo y la otra pierna.'],
      [0.5, -1, -1, 'La espalda baja sigue pegada al piso.'],
      [1.3, -1, 0, 'Regresa al centro.'],
    ],
    behind: () => mat(-112, 100),
  },
  ex_superman: {
    box: [-112, -72, 234, 84],
    pose: superman,
    muscles: ['lumbar', 'gluteo'],
    anchors: (p) => [p.hip],
    timeline: [
      [0.7, 0, 0, 'Boca abajo, con los brazos al frente.'],
      [1.2, 0, 1, 'Sube brazos, pecho y piernas a la vez.'],
      [2, 1, 1, 'Aguanta mirando al piso.'],
      [1.4, 1, 0, 'Baja lento.'],
    ],
    behind: () => mat(-102, 114),
  },
};
