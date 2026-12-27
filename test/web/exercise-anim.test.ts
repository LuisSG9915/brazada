import { describe, expect, it } from 'vitest';
import { howTo } from '../../src/shared/exercise-howto';
import { BONES, angle, type Point, type Pose } from '../../src/web/exercise-anim/body';
import { MOVES, SIDE_MOVES, TURN_MOVES, animationOf, frame, sample, totalSeconds } from '../../src/web/exercise-anim';
import {
  frontOf,
  hipOf,
  project,
  shoulderOf,
  size,
  sub,
  dot,
  upOf,
  type Pose3,
  type Vec,
} from '../../src/web/exercise-anim/body3';

const FIRST_BATCH = [
  'fx_Bodyweight_Squat',
  'ex_sentadilla',
  'ex_sentadilla_goblet',
  'fx_Dumbbell_Squat',
  'ex_zancadas',
  'ex_peso_muerto_rumano',
  'fx_Stiff-Legged_Dumbbell_Deadlift',
  'ex_hip_thrust',
  'fx_Butt_Lift_Bridge',
  'fx_Single_Leg_Glute_Bridge',
  'fx_Hip_Lift_with_Band',
  'fx_Glute_Kickback',
  'ex_pantorrilla',
  'ex_lagartijas',
  'ex_press_banca',
  'ex_ext_triceps',
  'ex_remo_barra',
  'ex_remo_mancuerna',
  'ex_jalon_pecho',
  'ex_dominadas',
  'ex_plancha',
  'ex_bird_dog',
  'fx_Dead_Bug',
  'ex_superman',
];
const THIRD_BATCH = [
  'fx_Overhead_Slam',
  'fx_Medicine_Ball_Chest_Pass',
  'fx_Exercise_Ball_Pull-In',
  'fx_Exercise_Ball_Crunch',
  'fx_Physioball_Hip_Bridge',
  'fx_Ball_Leg_Curl',
  'fx_Two-Arm_Kettlebell_Row',
  'fx_Bent_Over_Two-Dumbbell_Row',
  'ex_remo_sentado',
  'fx_Alternating_Renegade_Row',
  'ex_pullover',
  'ex_ligas_streamline',
  'fx_Straight-Arm_Dumbbell_Pullover',
  'fx_Dumbbell_Bench_Press',
  'ex_press_inclinado',
  'fx_Dumbbell_Floor_Press',
  'ex_press_frances',
  'fx_Speed_Band_Overhead_Triceps',
  'fx_Tricep_Dumbbell_Kickback',
  'fx_Kettlebell_One-Legged_Deadlift',
  'fx_Band_Good_Morning',
  'fx_Dumbbell_Lunges',
  'fx_Standing_Dumbbell_Calf_Raise',
  'fx_Bicycling_Stationary',
  'fx_Inchworm',
  'ex_colgarse',
  'ex_dominada_escapular',
  'ex_remo_invertido',
  'ex_dominada_negativa',
  'fx_Chin-Up',
  'fx_Elliptical_Trainer',
  'fx_Rowing_Stationary',
];
const SIDE_STRETCH_IDS = [
  'fx_90_90_Hamstring',
  'fx_Calf_Stretch_Hands_Against_Wall',
  'fx_Calf_Stretch_Elbows_Against_Wall',
  'fx_Cat_Stretch',
  'fx_Childs_Pose',
  'fx_Chin_To_Chest_Stretch',
  'fx_Dynamic_Back_Stretch',
  'fx_Front_Leg_Raises',
  'fx_Standing_Toe_Touches',
  'fx_Hug_Knees_To_Chest',
  'fx_One_Knee_To_Chest',
  'fx_Leg-Up_Hamstring_Stretch',
  'fx_Kneeling_Forearm_Stretch',
  'fx_Kneeling_Hip_Flexor',
  'fx_One_Arm_Against_Wall',
  'fx_Pelvic_Tilt_Into_Bridge',
  'fx_Runners_Stretch',
  'fx_Seated_Calf_Stretch',
  'fx_Shoulder_Circles',
  'fx_Standing_Hip_Flexors',
  'fx_Standing_Soleus_And_Achilles_Stretch',
  'fx_Upper_Back_Stretch',
  'fx_Worlds_Greatest_Stretch',
];
const TURN_STRETCH_IDS = [
  'fx_Ankle_Circles',
  'fx_Ankle_On_The_Knee',
  'fx_Arm_Circles',
  'fx_Dancers_Stretch',
  'fx_Dynamic_Chest_Stretch',
  'fx_Knee_Across_The_Body',
  'fx_Middle_Back_Stretch',
  'fx_On_Your_Side_Quad_Stretch',
  'fx_Seated_Floor_Hamstring_Stretch',
  'fx_Shoulder_Stretch',
  'fx_Side-Lying_Floor_Stretch',
  'fx_Side_Neck_Stretch',
  'fx_Side_Lying_Groin_Stretch',
  'fx_Standing_Hip_Circles',
  'fx_Standing_Lateral_Stretch',
  'fx_Triceps_Stretch',
  'fx_Wrist_Circles',
];
const DUMBBELL_SIDE_IDS = [
  'ex_curl_martillo',
  'fx_Dumbbell_Bicep_Curl',
  'fx_Alternate_Hammer_Curl',
  'fx_Dumbbell_Alternate_Bicep_Curl',
  'fx_Zottman_Curl',
  'fx_Seated_Dumbbell_Curl',
  'fx_Incline_Dumbbell_Curl',
  'fx_Incline_Hammer_Curls',
  'fx_Alternate_Incline_Dumbbell_Curl',
  'fx_Concentration_Curls',
  'fx_One_Arm_Dumbbell_Preacher_Curl',
  'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Front_Dumbbell_Raise',
  'fx_Dumbbell_Shrug',
  'fx_Standing_Dumbbell_Triceps_Extension',
  'fx_Dumbbell_One-Arm_Triceps_Extension',
  'fx_Dumbbell_Bench_Press_with_Neutral_Grip',
  'fx_One_Arm_Dumbbell_Bench_Press',
  'fx_Close-Grip_Dumbbell_Press',
  'fx_Decline_Dumbbell_Bench_Press',
  'fx_Bent-Arm_Dumbbell_Pullover',
  'fx_Hammer_Grip_Incline_DB_Bench_Press',
  'fx_Dumbbell_Incline_Row',
  'fx_Bent_Over_Two-Dumbbell_Row_With_Palms_In',
  'fx_Dumbbell_Rear_Lunge',
  'fx_Dumbbell_Step_Ups',
  'ex_sentadilla_bulgara',
  'fx_Dumbbell_Squat_To_A_Bench',
  'fx_Dumbbell_Seated_One-Leg_Calf_Raise',
];
const DUMBBELL_TURN_IDS = [
  'ex_elev_laterales',
  'fx_Seated_Side_Lateral_Raise',
  'fx_One-Arm_Side_Laterals',
  'fx_Alternating_Deltoid_Raise',
  'fx_Dumbbell_Scaption',
  'fx_Cuban_Press',
  'fx_Arnold_Dumbbell_Press',
  'fx_Seated_Dumbbell_Press',
  'fx_Dumbbell_One-Arm_Shoulder_Press',
  'fx_Standing_Palms-In_Dumbbell_Press',
  'fx_Dumbbell_Side_Bend',
  'fx_Cross_Body_Hammer_Curl',
  'fx_Plie_Dumbbell_Squat',
  'ex_aperturas',
  'fx_Incline_Dumbbell_Flyes',
  'fx_Lying_Rear_Delt_Raise',
];
const HOME_SIDE_IDS = [
  'ex_burpees',
  'ex_crunch',
  'fx_Tuck_Crunch',
  'fx_Crunch_-_Hands_Overhead',
  'fx_Sit-Up',
  'fx_3_4_Sit-Up',
  'fx_Jackknife_Sit-Up',
  'fx_Cocoons',
  'fx_Reverse_Crunch',
  'fx_Bent-Knee_Hip_Raise',
  'fx_Bottoms_Up',
  'fx_Leg_Pull-In',
  'fx_Scissor_Kick',
  'fx_Flat_Bench_Leg_Pull-In',
  'fx_Flat_Bench_Lying_Leg_Raise',
  'fx_Seated_Leg_Tucks',
  'fx_Hyperextensions_With_No_Hyperextension_Bench',
  'fx_Flutter_Kicks',
  'fx_Bench_Dips',
  'fx_Incline_Push-Up',
  'fx_Push-Ups_With_Feet_Elevated',
  'fx_Plyo_Push-up',
  'fx_Mountain_Climbers',
  'fx_Butt-Ups',
  'fx_Handstand_Push-Ups',
  'fx_Natural_Glute_Ham_Raise',
  'ex_rueda',
  'fx_Leg_Lift',
  'fx_Wind_Sprints',
  'fx_Step-up_with_Knee_Raise',
  'fx_Freehand_Jump_Squat',
  'fx_Knee_Tuck_Jump',
  'fx_Double_Leg_Butt_Kick',
  'fx_Split_Jump',
  'fx_Standing_Long_Jump',
  'ex_salto_cajon',
  'fx_Fast_Skipping',
  'fx_Trail_Running_Walking',
  'fx_Bicycling',
];
const HOME_TURN_IDS = [
  'fx_Push-Up_Wide',
  'fx_Push-Ups_-_Close_Triceps_Position',
  'fx_Pushups_Close_and_Wide_Hand_Positions',
  'fx_Incline_Push-Up_Close-Grip',
  'fx_Incline_Push-Up_Wide',
  'fx_Push_Up_to_Side_Plank',
  'fx_Isometric_Wipers',
  'fx_Spider_Crawl',
  'fx_Russian_Twist',
  'fx_Oblique_Crunches_-_On_The_Floor',
  'fx_Elbow_to_Knee',
  'fx_Frog_Sit-Ups',
  'fx_Cross-Body_Crunch',
  'fx_Alternate_Heel_Touchers',
  'fx_Star_Jump',
  'fx_Lateral_Bound',
  'fx_Isometric_Chest_Squeezes',
];
const GYM_SIDE_IDS = [
  'ex_prensa',
  'fx_Calf_Press_On_The_Leg_Press_Machine',
  'fx_Hack_Squat',
  'ex_ext_cuadriceps',
  'fx_Single-Leg_Leg_Extension',
  'fx_Seated_Leg_Curl',
  'ex_curl_femoral',
  'fx_Standing_Leg_Curl',
  'fx_Seated_Calf_Raise',
  'fx_Leverage_Chest_Press',
  'fx_Machine_Bench_Press',
  'fx_Leverage_Incline_Chest_Press',
  'fx_Leverage_Shoulder_Press',
  'fx_Dip_Machine',
  'fx_Leverage_High_Row',
  'fx_Leverage_Iso_Row',
  'fx_Lying_T-Bar_Row',
  'fx_Machine_Bicep_Curl',
  'fx_Machine_Preacher_Curls',
  'fx_Machine_Triceps_Extension',
  'fx_Ab_Crunch_Machine',
  'fx_V-Bar_Pullup',
  'fx_Band_Assisted_Pull-Up',
  'ex_fondos',
  'fx_Dips_-_Triceps_Version',
  'ex_elev_piernas',
  'fx_Hanging_Pike',
  'ex_peso_muerto',
  'ex_curl_biceps',
  'fx_Straight-Arm_Pulldown',
  'fx_Smith_Machine_Squat',
  'fx_Smith_Machine_Bench_Press',
  'fx_Smith_Machine_Incline_Bench_Press',
  'fx_Barbell_Glute_Bridge',
  'fx_Walking_Treadmill',
  'fx_Running_Treadmill',
  'fx_Stairmaster',
];
const GYM_TURN_IDS = [
  'fx_Butterfly',
  'fx_Reverse_Machine_Flyes',
  'fx_Thigh_Abductor',
  'fx_Thigh_Adductor',
  'fx_Cable_Internal_Rotation',
  'fx_Cable_Crossover',
];
const CABLE_SIDE_IDS = [
  'fx_Cable_Chest_Press',
  'fx_Cable_Crunch',
  'fx_Cable_Hammer_Curls_-_Rope_Attachment',
  'fx_Standing_Biceps_Cable_Curl',
  'fx_Cable_Preacher_Curl',
  'fx_Cable_One_Arm_Tricep_Extension',
  'fx_Reverse_Grip_Triceps_Pushdown',
  'fx_Triceps_Pushdown_-_Rope_Attachment',
  'fx_Cable_Rope_Overhead_Triceps_Extension',
  'fx_Close-Grip_Front_Lat_Pulldown',
  'fx_Underhand_Cable_Pulldowns',
  'fx_One_Arm_Lat_Pulldown',
  'fx_Seated_One-arm_Cable_Pulley_Rows',
  'fx_Front_Cable_Raise',
  'fx_Kneeling_High_Pulley_Row',
  'fx_One-Legged_Cable_Kickback',
  'fx_Pull_Through',
  'fx_Body_Tricep_Press',
  'fx_Barbell_Incline_Bench_Press_-_Medium_Grip',
  'fx_Close-Grip_Barbell_Bench_Press',
  'fx_Barbell_Lunge',
  'fx_Barbell_Shrug',
  'fx_Front_Barbell_Squat',
  'fx_Reverse_Grip_Bent-Over_Rows',
  'fx_Stiff-Legged_Barbell_Deadlift',
  'fx_Trap_Bar_Deadlift',
  'fx_Reverse_Barbell_Curl',
  'ex_kettlebell_swing',
  'fx_Kettlebell_Turkish_Get-Up_Squat_style',
  'fx_Kettlebell_Thruster',
];
const CABLE_TURN_IDS = [
  'fx_Cable_Hip_Adduction',
  'fx_Band_Hip_Adductions',
  'fx_Cable_Rear_Delt_Fly',
  'fx_Cable_Seated_Lateral_Raise',
  'fx_Cable_Shoulder_Press',
  'fx_External_Rotation_with_Cable',
  'fx_Low_Cable_Crossover',
  'fx_Standing_Cable_Lift',
  'fx_Standing_Cable_Wood_Chop',
  'fx_Barbell_Shoulder_Press',
  'fx_Kettlebell_Windmill',
  'fx_Lateral_Raise_-_With_Bands',
  'fx_Upright_Row_-_With_Bands',
];
const SIDE_IDS = [
  ...FIRST_BATCH,
  ...THIRD_BATCH,
  ...SIDE_STRETCH_IDS,
  ...DUMBBELL_SIDE_IDS,
  ...HOME_SIDE_IDS,
  ...GYM_SIDE_IDS,
  ...CABLE_SIDE_IDS,
];
/** Codo que baja o sube fuera del plano dibujado: barra en la espalda y codo alto de la brazada. */
const TURNED_ELBOW = [
  'ex_sentadilla',
  'ex_ligas_streamline',
  'fx_Chin_To_Chest_Stretch',
  'fx_Smith_Machine_Squat',
  'fx_Barbell_Lunge',
];
const FAST: Record<string, number> = {
  fx_Overhead_Slam: 30,
  ex_burpees: 24,
  fx_Mountain_Climbers: 22,
  fx_Wind_Sprints: 10,
  fx_Freehand_Jump_Squat: 21,
  fx_Double_Leg_Butt_Kick: 14,
  fx_Split_Jump: 13,
  fx_Standing_Long_Jump: 24,
  ex_salto_cajon: 26,
  fx_Fast_Skipping: 20,
  fx_Trail_Running_Walking: 11,
  fx_Running_Treadmill: 11,
  fx_Star_Jump: 20,
  fx_Push_Up_to_Side_Plank: 17,
  ex_kettlebell_swing: 15,
};
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const turn = (d: number) => ((d + 540) % 360) - 180;
/** Cuadros de todo el bucle, cada 50 ms. */
const poses = (id: string): Pose[] => {
  const m = SIDE_MOVES[id]!;
  return Array.from({ length: Math.ceil(totalSeconds(m) / 0.05) }, (_, i) => m.pose(sample(m, i * 0.05).s));
};

it('las animaciones de perfil son las esperadas y todas tienen pasos escritos', () => {
  expect(Object.keys(SIDE_MOVES).sort()).toEqual([...SIDE_IDS].sort());
  for (const id of SIDE_IDS) expect(howTo(id), id).toBeDefined();
  expect(animationOf('ex_desconocido')).toBeUndefined();
  expect(animationOf('constructor')).toBeUndefined();
});

describe.each(SIDE_IDS)('%s', (id) => {
  it('los huesos no cambian de largo', () => {
    for (const p of poses(id)) {
      expect(dist(p.hip, p.sh)).toBeCloseTo(BONES.torso, 1);
      for (const l of [p.near, p.far]) {
        expect(dist(p.hip, l.knee)).toBeCloseTo(BONES.thigh, 1);
        expect(dist(l.knee, l.ank)).toBeCloseTo(BONES.shin, 1);
        expect(dist(p.armRoot ?? p.sh, l.elb)).toBeCloseTo(BONES.upper, 1);
        expect(dist(l.elb, l.hand)).toBeCloseTo(BONES.fore, 1);
      }
    }
  });

  it('rodillas y codos no se doblan al revés', () => {
    for (const p of poses(id)) {
      for (const l of [p.near, p.far]) {
        expect(turn(angle(p.hip, l.knee) - angle(l.knee, l.ank))).toBeGreaterThan(-2);
        if (!TURNED_ELBOW.includes(id))
          expect(turn(angle(l.elb, l.hand) - angle(p.armRoot ?? p.sh, l.elb))).toBeGreaterThan(-2);
      }
    }
  });

  it('nada atraviesa el piso y los apoyos no se mueven', () => {
    const m = SIDE_MOVES[id]!;
    const first = m.anchors(m.pose(sample(m, 0).s));
    expect(first.length).toBeGreaterThan(0);
    for (const p of poses(id)) {
      for (const l of [p.near, p.far])
        for (const q of [l.knee, l.ank, l.elb, l.hand]) expect(q[1]).toBeGreaterThan(1.5);
      m.anchors(p).forEach((q, i) => expect(dist(q, first[i]!), `apoyo ${i}`).toBeLessThan(0.3));
    }
  });

  it('el movimiento es continuo y el bucle cierra', () => {
    const all = poses(id);
    all.forEach((p, i) => {
      const next = all[(i + 1) % all.length]!;
      for (const [a, b] of [
        [p.hip, next.hip],
        [p.near.hand, next.near.hand],
        [p.near.knee, next.near.knee],
        [p.far.ank, next.far.ank],
      ] as const) {
        expect(dist(a, b)).toBeLessThan(FAST[id] ?? 9);
      }
    });
  });

  it('dibuja números válidos dentro del cuadro y un texto por fase', () => {
    const m = SIDE_MOVES[id]!;
    const [x, y, w, h] = m.box;
    for (const t of [0, 0.25, 0.5, 0.75])
      expect(frame(m, t * totalSeconds(m)).svg).not.toMatch(/NaN|undefined|Infinity/);
    if (!m.closeUp)
      for (const p of poses(id)) {
        for (const l of [p.near, p.far])
          for (const q of [l.ank, l.hand, l.knee, p.sh]) {
            expect(q[0]).toBeGreaterThan(x + 4);
            expect(q[0]).toBeLessThan(x + w - 4);
            expect(-q[1]).toBeGreaterThan(y + 4);
            expect(-q[1]).toBeLessThan(y + h);
          }
      }
    for (const k of m.timeline) expect(k[3]).toMatch(/^\p{Lu}.{8,70}\.$/u);
  });
});

it('el músculo resaltado no queda tapado por el brazo', () => {
  const m = SIDE_MOVES.ex_ext_triceps!;
  const svg = frame(m, 2).svg;
  expect(svg.lastIndexOf('--anim-muscle')).toBeGreaterThan(svg.lastIndexOf('--anim-shirt)'));
});

it('las zancadas alternan la pierna de adelante', () => {
  const m = SIDE_MOVES.ex_zancadas!;
  const right = m.pose(1),
    left = m.pose(-1);
  expect(right.near.ank[0]).toBeGreaterThan(right.far.ank[0]);
  expect(left.far.ank[0]).toBeGreaterThan(left.near.ank[0]);
  expect(m.timeline.some((k) => k[2] === -1)).toBe(true);
});

const SECOND_BATCH = [
  'ex_rot_externa',
  'fx_Internal_Rotation_with_Band',
  'fx_Band_Pull_Apart',
  'ex_plancha_lateral',
  'fx_Monster_Walk',
  'ex_pajaros',
  'fx_Reverse_Flyes',
  'fx_Reverse_Flyes_With_External_Rotation',
  'fx_Back_Flyes_-_With_Bands',
  'fx_Cross_Over_-_With_Bands',
  'ex_face_pull',
  'ex_pallof',
  'ex_press_militar',
  'fx_Dumbbell_Shoulder_Press',
  'fx_Shoulder_Press_-_With_Bands',
  'fx_Two-Arm_Kettlebell_Military_Press',
  'fx_Squats_-_With_Bands',
  'fx_Calf_Raises_-_With_Bands',
  'fx_External_Rotation',
  'fx_Hip_Circles_prone',
  'fx_Medicine_Ball_Full_Twist',
  'fx_Kettlebell_Figure_8',
  'fx_Rope_Jumping',
  'fx_Air_Bike',
];
const poses3 = (id: string): Pose3[] => {
  const m = TURN_MOVES[id]!;
  return Array.from({ length: Math.ceil(totalSeconds(m) / 0.05) }, (_, i) => m.pose(sample(m, i * 0.05).s));
};
const far = (a: Vec, b: Vec) => size(sub(a, b));

it('las de frente son las esperadas y ninguna repite ejercicio', () => {
  expect(Object.keys(TURN_MOVES).sort()).toEqual(
    [
      ...SECOND_BATCH,
      ...TURN_STRETCH_IDS,
      ...DUMBBELL_TURN_IDS,
      ...HOME_TURN_IDS,
      ...GYM_TURN_IDS,
      ...CABLE_TURN_IDS,
    ].sort(),
  );
  expect(Object.keys(MOVES)).toHaveLength(308);
  for (const id of SECOND_BATCH) expect(howTo(id), id).toBeDefined();
});

describe.each([
  ...SECOND_BATCH,
  ...TURN_STRETCH_IDS,
  ...DUMBBELL_TURN_IDS,
  ...HOME_TURN_IDS,
  ...GYM_TURN_IDS,
  ...CABLE_TURN_IDS,
])('%s', (id) => {
  it('los huesos no cambian de largo y el cuerpo queda recto', () => {
    for (const p of poses3(id)) {
      expect(far(p.pelvis, p.chest)).toBeCloseTo(BONES.torso, 1);
      expect(size(p.right)).toBeCloseTo(1, 3);
      expect(Math.abs(dot(p.right, upOf(p)))).toBeLessThan(0.02);
      for (const side of ['R', 'L'] as const) {
        const l = p[side];
        expect(far(hipOf(p, side), l.knee)).toBeCloseTo(BONES.thigh, 1);
        expect(far(l.knee, l.ank)).toBeCloseTo(BONES.shin, 1);
        expect(far(shoulderOf(p, side), l.elb)).toBeCloseTo(BONES.upper, 1);
        expect(far(l.elb, l.hand)).toBeCloseTo(BONES.fore, 1);
      }
    }
  });

  it('las rodillas se doblan hacia el frente y nada atraviesa el piso', () => {
    for (const p of poses3(id)) {
      const front = frontOf(p);
      for (const side of ['R', 'L'] as const) {
        const l = p[side],
          hip = hipOf(p, side);
        const axis = sub(l.ank, hip);
        const along = dot(sub(l.knee, hip), axis) / dot(axis, axis);
        const out: Vec = [0, 1, 2].map((i) => l.knee[i]! - hip[i]! - axis[i]! * along) as Vec;
        // Sentado con el torso inclinado, el frente de las piernas es el del pie y no el del pecho.
        expect(Math.max(dot(out, front), dot(out, l.toe))).toBeGreaterThan(-1.5);
        for (const q of [l.knee, l.ank, l.elb, l.hand]) expect(q[1]).toBeGreaterThan(1.5);
      }
    }
  });

  it('los apoyos no se mueven y el bucle no salta', () => {
    const m = TURN_MOVES[id]!,
      all = poses3(id);
    const first = m.anchors(all[0]!);
    expect(first.length).toBeGreaterThan(0);
    all.forEach((p, i) => {
      m.anchors(p).forEach((q, k) => expect(far(q, first[k]!), `apoyo ${k}`).toBeLessThan(0.3));
      const next = all[(i + 1) % all.length]!;
      for (const [a, b] of [
        [p.pelvis, next.pelvis],
        [p.R.hand, next.R.hand],
        [p.L.hand, next.L.hand],
        [p.R.ank, next.R.ank],
        [p.R.knee, next.R.knee],
      ] as const)
        expect(far(a, b)).toBeLessThan(FAST[id] ?? 9);
    });
  });

  it('queda dentro del cuadro, con números válidos y un texto por fase', () => {
    const m = TURN_MOVES[id]!;
    const [x, y, w, h] = m.box;
    for (const t of [0, 0.25, 0.5, 0.75])
      expect(frame(m, t * totalSeconds(m)).svg).not.toMatch(/NaN|undefined|Infinity/);
    if (!m.closeUp)
      for (const p of poses3(id)) {
        for (const q of [p.chest, p.R.hand, p.L.hand, p.R.ank, p.L.ank, p.R.elb, p.L.elb, p.R.knee, p.L.knee]) {
          const { at } = project(q, m.view);
          expect(at[0]).toBeGreaterThan(x + 5);
          expect(at[0]).toBeLessThan(x + w - 5);
          expect(-at[1]).toBeGreaterThan(y + 5);
          expect(-at[1]).toBeLessThan(y + h - 1);
        }
      }
    for (const k of m.timeline) expect(k[3]).toMatch(/^\p{Lu}.{8,70}\.$/u);
  });
});

it('en la bicicleta abdominal el codo se acerca a la rodilla contraria', () => {
  const p = TURN_MOVES.fx_Air_Bike!.pose(1),
    q = TURN_MOVES.fx_Air_Bike!.pose(-1);
  expect(far(p.L.elb, p.R.knee)).toBeLessThan(far(q.L.elb, q.R.knee) - 20);
  expect(far(q.R.elb, q.L.knee)).toBeLessThan(far(p.R.elb, p.L.knee) - 20);
});

it('la cuerda pasa por debajo cuando los pies están en el aire', () => {
  const jump = TURN_MOVES.fx_Rope_Jumping!;
  const lowest = (s: number) => Math.min(...jump.pose(s).R.ank.slice(1, 2));
  expect(lowest(0.5)).toBeGreaterThan(lowest(0) + 5);
});

it('al bajar los hombros colgado de la barra, el cuerpo sube', () => {
  for (const id of ['ex_colgarse', 'ex_dominada_escapular']) {
    const m = SIDE_MOVES[id]!;
    expect(m.pose(1).sh[1], id).toBeGreaterThan(m.pose(0).sh[1] + 5);
  }
});

it('los hombros giran adelante, arriba, atrás y abajo', () => {
  const root = (s: number) => {
    const p = SIDE_MOVES.fx_Shoulder_Circles!.pose(s);
    return [p.armRoot![0] - p.sh[0], p.armRoot![1] - p.sh[1]];
  };
  expect(root(0)[0]).toBeGreaterThan(4);
  expect(root(0.25)[1]).toBeGreaterThan(3);
  expect(root(0.5)[0]).toBeLessThan(-4);
});

it.each(['ex_aperturas', 'fx_Incline_Dumbbell_Flyes'])('%s: abajo, las manos quedan más altas que los codos', (id) => {
  const p = TURN_MOVES[id]!.pose(1);
  for (const side of ['R', 'L'] as const) expect(p[side].hand[1]).toBeGreaterThan(p[side].elb[1]);
});

const bendOf = (a: number[], b: number[], c: number[]) => {
  const u = a.map((v, i) => v - b[i]!),
    w = c.map((v, i) => v - b[i]!);
  return (Math.acos(u.reduce((t, v, i) => t + v * w[i]!, 0) / (Math.hypot(...u) * Math.hypot(...w))) * 180) / Math.PI;
};
it.each([
  ['fx_Bench_Dips', 1],
  ['ex_fondos', 1],
  ['fx_Dips_-_Triceps_Version', 1],
  ['fx_Dip_Machine', 0],
  ['fx_Cable_Chest_Press', 0],
] as const)('%s llega al ángulo recto en el codo', (id, s) => {
  const p = SIDE_MOVES[id]!.pose(s),
    a = bendOf(p.sh, p.near.elb, p.near.hand);
  expect(a).toBeGreaterThan(85);
  expect(a).toBeLessThan(95);
});
it('en la prensa las rodillas llegan al ángulo recto', () => {
  const p = SIDE_MOVES.ex_prensa!.pose(1),
    a = bendOf(p.hip, p.near.knee, p.near.ank);
  expect(a).toBeGreaterThan(85);
  expect(a).toBeLessThan(95);
});
it.each(['fx_Cable_Crossover', 'fx_Low_Cable_Crossover'])('%s: los codos siguen casi rectos en todo el arco', (id) => {
  for (const p of poses3(id)) expect(far(shoulderOf(p, 'R'), p.R.hand)).toBeGreaterThan(50);
});
it.each([...HOME_SIDE_IDS, ...GYM_SIDE_IDS, ...CABLE_SIDE_IDS])('%s: la cabeza no atraviesa el piso', (id) => {
  for (const p of poses(id)) {
    const d = angle(p.hip, p.sh),
      rad = Math.PI / 180;
    expect(p.sh[1] + 9 * Math.sin((d + p.head * 0.4) * rad) + 10 * Math.sin((d + p.head) * rad)).toBeGreaterThan(8.8);
  }
});
it('el peso muerto con piernas rígidas no cambia el ángulo de las rodillas', () => {
  const pose = SIDE_MOVES['fx_Stiff-Legged_Barbell_Deadlift']!.pose,
    a = [0, 0.5, 1].map((s) => {
      const p = pose(s);
      return bendOf(p.hip, p.near.knee, p.near.ank);
    });
  for (const v of a) expect(Math.abs(v - a[0]!)).toBeLessThan(2);
});
