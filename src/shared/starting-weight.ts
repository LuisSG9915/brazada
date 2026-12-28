import { addDays } from './dates';
import { weightsFor, type ResolvedGear } from './home-gear';
import { MIN_HOME_REPS, WEIGHT_STEP, e1rmWithRir, isTimedExercise, type LoggedSet } from './progression';
import { shouldHoldProgress, type DerivedConstraints, type ReadinessSummary } from './readiness';
import { MAX_REPS_E1RM } from './strength';
import type { SuggestedGymExercise, SuggestedWorkout } from './workout-templates';

/** Qué cuenta el número: cada mancuerna, una sola pieza, barra con discos o lo que marca la máquina o polea. */
export type LoadUnit = 'cada_una' | 'una' | 'total_barra' | 'maquina';
/** Última sesión registrada de un ejercicio. */
export type LiftLog = { exercise_id: string; date: string; sets: LoggedSet[] };
export type StartingContext = {
  date: string;
  lifts: LiftLog[];
  bodyKg: number | null;
  sex: 'M' | 'F' | null;
  beginner: boolean;
  reduce: { hold: boolean; pain: boolean; shortSleep: boolean; deload: boolean; careful?: boolean };
  /** Equipo de casa; solo se manda si la sesión es en casa. */
  gear?: ResolvedGear;
};
type Load = { family: string; ratio: number; equip: string; load: LoadUnit };

const UNIT = {
  barra: 'total_barra',
  cada: 'cada_una',
  una: 'una',
  maquinas: 'maquina',
  poleas: 'maquina',
  kb: 'una',
  kb2: 'cada_una',
} as const;
const EQUIP = {
  barra: 'barra',
  cada: 'mancuernas',
  una: 'mancuernas',
  maquinas: 'maquinas',
  poleas: 'poleas',
  kb: 'kettlebell',
  kb2: 'kettlebell',
} as const;

/**
 * 1RM ÷ peso corporal de un hombre principiante, en la unidad que se muestra.
 * Guía propia y prudente, no una tabla validada. Lo que no está aquí se queda sin número:
 * Smith, hack y barra T (no se sabe cuánto pesa la guía), kettlebell técnicos, rotaciones, muñeca y abdomen.
 */
const TABLE: Record<string, Partial<Record<keyof typeof UNIT, Record<string, number>>>> = {
  pecho: {
    barra: {
      ex_press_banca: 0.6,
      'fx_Barbell_Incline_Bench_Press_-_Medium_Grip': 0.5,
      'fx_Close-Grip_Barbell_Bench_Press': 0.52,
    },
    cada: {
      ex_press_inclinado: 0.2,
      fx_Dumbbell_Bench_Press: 0.22,
      fx_Dumbbell_Floor_Press: 0.22,
      fx_Decline_Dumbbell_Bench_Press: 0.22,
      fx_Dumbbell_Bench_Press_with_Neutral_Grip: 0.22,
      fx_Hammer_Grip_Incline_DB_Bench_Press: 0.2,
    },
    una: { fx_One_Arm_Dumbbell_Bench_Press: 0.18, 'fx_Close-Grip_Dumbbell_Press': 0.25 },
    maquinas: {
      fx_Leverage_Chest_Press: 0.55,
      fx_Machine_Bench_Press: 0.55,
      fx_Leverage_Incline_Chest_Press: 0.48,
      fx_Dip_Machine: 0.55,
    },
    poleas: { fx_Cable_Chest_Press: 0.2 },
  },
  hombro: {
    barra: { ex_press_militar: 0.38, fx_Barbell_Shoulder_Press: 0.38 },
    cada: {
      fx_Dumbbell_Shoulder_Press: 0.15,
      fx_Arnold_Dumbbell_Press: 0.13,
      fx_Seated_Dumbbell_Press: 0.15,
      'fx_Standing_Palms-In_Dumbbell_Press': 0.15,
    },
    una: { 'fx_Dumbbell_One-Arm_Shoulder_Press': 0.14 },
    maquinas: { fx_Leverage_Shoulder_Press: 0.35 },
    poleas: { fx_Cable_Shoulder_Press: 0.14 },
    kb2: { 'fx_Two-Arm_Kettlebell_Military_Press': 0.14 },
  },
  jalon: {
    barra: { ex_remo_barra: 0.5, 'fx_Reverse_Grip_Bent-Over_Rows': 0.5 },
    cada: {
      'fx_Bent_Over_Two-Dumbbell_Row': 0.2,
      'fx_Bent_Over_Two-Dumbbell_Row_With_Palms_In': 0.2,
      fx_Dumbbell_Incline_Row: 0.18,
    },
    una: { ex_remo_mancuerna: 0.3 },
    maquinas: { fx_Leverage_High_Row: 0.5, fx_Leverage_Iso_Row: 0.5 },
    poleas: {
      ex_jalon_pecho: 0.6,
      ex_remo_sentado: 0.55,
      'fx_Close-Grip_Front_Lat_Pulldown': 0.6,
      fx_Underhand_Cable_Pulldowns: 0.6,
      fx_Kneeling_High_Pulley_Row: 0.45,
      fx_One_Arm_Lat_Pulldown: 0.28,
      'fx_Seated_One-arm_Cable_Pulley_Rows': 0.25,
    },
    kb2: { 'fx_Two-Arm_Kettlebell_Row': 0.2 },
  },
  rodilla: {
    barra: { ex_sentadilla: 0.75, fx_Front_Barbell_Squat: 0.6, fx_Barbell_Lunge: 0.42 },
    cada: {
      fx_Dumbbell_Squat: 0.22,
      fx_Dumbbell_Squat_To_A_Bench: 0.22,
      ex_sentadilla_bulgara: 0.14,
      fx_Dumbbell_Lunges: 0.14,
      fx_Dumbbell_Rear_Lunge: 0.14,
      fx_Dumbbell_Step_Ups: 0.12,
    },
    una: { fx_Plie_Dumbbell_Squat: 0.3 },
    maquinas: { ex_prensa: 1.3 },
    kb: { ex_sentadilla_goblet: 0.3 },
  },
  cadera: {
    barra: {
      ex_peso_muerto: 0.9,
      ex_peso_muerto_rumano: 0.7,
      ex_hip_thrust: 0.9,
      fx_Barbell_Glute_Bridge: 0.9,
      'fx_Stiff-Legged_Barbell_Deadlift': 0.65,
      fx_Trap_Bar_Deadlift: 0.95,
    },
    cada: { 'fx_Stiff-Legged_Dumbbell_Deadlift': 0.28 },
    poleas: { fx_Pull_Through: 0.4 },
    kb: { ex_kettlebell_swing: 0.25, 'fx_Kettlebell_One-Legged_Deadlift': 0.2 },
  },
  biceps: {
    barra: { ex_curl_biceps: 0.28 },
    cada: {
      ex_curl_martillo: 0.13,
      fx_Dumbbell_Bicep_Curl: 0.13,
      fx_Alternate_Hammer_Curl: 0.13,
      fx_Dumbbell_Alternate_Bicep_Curl: 0.13,
      fx_Seated_Dumbbell_Curl: 0.13,
      fx_Cross_Body_Hammer_Curl: 0.13,
      fx_Alternate_Incline_Dumbbell_Curl: 0.11,
      fx_Incline_Dumbbell_Curl: 0.11,
      fx_Incline_Hammer_Curls: 0.11,
      fx_Zottman_Curl: 0.1,
    },
    una: { fx_Concentration_Curls: 0.11, fx_One_Arm_Dumbbell_Preacher_Curl: 0.11 },
    maquinas: { fx_Machine_Bicep_Curl: 0.28, fx_Machine_Preacher_Curls: 0.25 },
    poleas: {
      fx_Standing_Biceps_Cable_Curl: 0.28,
      'fx_Cable_Hammer_Curls_-_Rope_Attachment': 0.25,
      fx_Cable_Preacher_Curl: 0.22,
    },
  },
  triceps: {
    cada: { ex_press_frances: 0.09, fx_Tricep_Dumbbell_Kickback: 0.06 },
    una: { fx_Standing_Dumbbell_Triceps_Extension: 0.15, 'fx_Dumbbell_One-Arm_Triceps_Extension': 0.07 },
    maquinas: { fx_Machine_Triceps_Extension: 0.3 },
    poleas: {
      ex_ext_triceps: 0.3,
      'fx_Triceps_Pushdown_-_Rope_Attachment': 0.27,
      fx_Reverse_Grip_Triceps_Pushdown: 0.22,
      fx_Cable_Rope_Overhead_Triceps_Extension: 0.22,
      fx_Cable_One_Arm_Tricep_Extension: 0.11,
    },
  },
  hombro_aislado: {
    cada: {
      ex_elev_laterales: 0.07,
      ex_pajaros: 0.07,
      fx_Seated_Side_Lateral_Raise: 0.07,
      fx_Front_Dumbbell_Raise: 0.07,
      fx_Alternating_Deltoid_Raise: 0.07,
      fx_Dumbbell_Scaption: 0.06,
      fx_Reverse_Flyes: 0.07,
      fx_Reverse_Flyes_With_External_Rotation: 0.05,
      fx_Lying_Rear_Delt_Raise: 0.06,
    },
    una: { 'fx_One-Arm_Side_Laterals': 0.07 },
    maquinas: { fx_Reverse_Machine_Flyes: 0.25 },
    poleas: {
      ex_face_pull: 0.2,
      fx_Front_Cable_Raise: 0.1,
      fx_Cable_Seated_Lateral_Raise: 0.06,
      fx_Cable_Rear_Delt_Fly: 0.06,
    },
  },
  pecho_aislado: {
    cada: { ex_aperturas: 0.11, fx_Incline_Dumbbell_Flyes: 0.1 },
    maquinas: { fx_Butterfly: 0.4 },
    poleas: { fx_Cable_Crossover: 0.15, fx_Low_Cable_Crossover: 0.1 },
  },
  pullover: {
    una: { 'fx_Straight-Arm_Dumbbell_Pullover': 0.2, 'fx_Bent-Arm_Dumbbell_Pullover': 0.22 },
    poleas: { ex_pullover: 0.28, 'fx_Straight-Arm_Pulldown': 0.28 },
  },
  trapecio: { barra: { fx_Barbell_Shrug: 0.75 }, cada: { fx_Dumbbell_Shrug: 0.3 } },
  cuadriceps: { maquinas: { ex_ext_cuadriceps: 0.5, 'fx_Single-Leg_Leg_Extension': 0.22 } },
  femoral: { maquinas: { ex_curl_femoral: 0.4, fx_Seated_Leg_Curl: 0.42, fx_Standing_Leg_Curl: 0.18 } },
  cadera_lateral: {
    maquinas: { fx_Thigh_Abductor: 0.5, fx_Thigh_Adductor: 0.5 },
    poleas: { fx_Cable_Hip_Adduction: 0.14 },
  },
  gluteo: { poleas: { 'fx_One-Legged_Cable_Kickback': 0.14 } },
  pantorrilla: {
    maquinas: { ex_pantorrilla: 0.8, fx_Calf_Press_On_The_Leg_Press_Machine: 0.9, fx_Seated_Calf_Raise: 0.5 },
    cada: { fx_Standing_Dumbbell_Calf_Raise: 0.22 },
  },
};
const LOWER = new Set(['rodilla', 'cadera', 'cuadriceps', 'femoral', 'cadera_lateral', 'gluteo', 'pantorrilla']);

export const LOAD: Record<string, Load> = Object.fromEntries(
  Object.entries(TABLE).flatMap(([family, kinds]) =>
    Object.entries(kinds).flatMap(([k, ids]) => {
      const kind = k as keyof typeof UNIT;
      return Object.entries(ids!).map(([id, ratio]) => [id, { family, ratio, equip: EQUIP[kind], load: UNIT[kind] }]);
    }),
  ),
);

/** Se anotan por mancuerna, pero cada repetición sube una sola. */
export const ONE_AT_A_TIME: readonly string[] = [
  'fx_Alternate_Hammer_Curl',
  'fx_Dumbbell_Alternate_Bicep_Curl',
  'fx_Alternate_Incline_Dumbbell_Curl',
  'fx_Cross_Body_Hammer_Curl',
];
/** Suben las dos mancuernas a la vez, pero no tienen carga de referencia en `LOAD`. */
const TWO_WITHOUT_LOAD = new Set([
  'fx_Cuban_Press',
  'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
  'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench',
]);
/** Piezas del peso anotado que se mueven en cada repetición. Sin saberlo, una: mejor quedarse corto. */
export const piecesPerRep = (id: string): 1 | 2 =>
  TWO_WITHOUT_LOAD.has(id) || (Object.hasOwn(LOAD, id) && LOAD[id]!.load === 'cada_una' && !ONE_AT_A_TIME.includes(id))
    ? 2
    : 1;

/** Días sin hacer un ejercicio a partir de los cuales su último peso ya no se da por vigente. */
const RECENT_DAYS = 56;
const OLD_OWN = 0.85;
const SIMILAR = 0.8;
const SIMILAR_CAP = 1.5;
const EMPTY_BAR_KG = 20;
/** La fuerza no crece en proporción con pesos corporales altos: a partir de aquí ya no suma. */
const MAX_BODY_KG = 100;
/** Por edad o salud, la fórmula pensada para un adulto joven se queda alta. */
const CAREFUL_BODY = 0.8;

export function startingReductions(
  constraints: DerivedConstraints,
  readiness: ReadinessSummary,
): StartingContext['reduce'] {
  return {
    hold: shouldHoldProgress(constraints),
    pain: readiness.pain.length > 0,
    shortSleep: readiness.sleep_h != null && readiness.sleep_h < 6,
    deload: constraints.codes.includes('descarga'),
    ...(constraints.codes.some((c) => c === 'intensidad_moderada' || c === 'progresivo') ? { careful: true } : {}),
  };
}

/** Explosivo: su peso no dice cuánto se levanta en los demás. */
const NOT_A_REFERENCE = new Set(['ex_kettlebell_swing']);
const isOld = (l: LiftLog, date: string) => l.date < addDays(date, -RECENT_DAYS);
const sameKind = (a: Load, b: Load) => a.equip === b.equip && a.load === b.load;
const maxWeight = (sets: LoggedSet[]) => Math.max(0, ...sets.map((s) => (s.reps ? (s.weight_kg ?? 0) : 0)));
const best1rm = (sets: LoggedSet[]) => Math.max(0, ...sets.filter((s) => (s.weight_kg ?? 0) > 0).map(e1rmWithRir));

function from1rmOfBody(l: Load, ctx: StartingContext): number | null {
  if (!ctx.bodyKg || ctx.bodyKg <= 0) return null;
  const sex = ctx.sex === 'M' ? 1 : LOWER.has(l.family) ? 0.75 : 0.6;
  return (
    Math.min(ctx.bodyKg, MAX_BODY_KG) *
    l.ratio *
    sex *
    (ctx.beginner ? 1 : 1.15) *
    (ctx.reduce.careful ? CAREFUL_BODY : 1)
  );
}

/** Lo que daría un ejercicio parecido (1RM). Las series largas cuentan como de 12: con más, la fórmula infla el resultado. */
function convert(l: LiftLog, target: Load, date: string): number {
  const sets = l.sets.map((s) => {
    const reps = Math.min(s.reps ?? 0, MAX_REPS_E1RM);
    return { ...s, reps, rir: Math.min(s.rir ?? 0, MAX_REPS_E1RM - reps) };
  });
  return best1rm(sets) * (target.ratio / LOAD[l.exercise_id].ratio) * SIMILAR * (isOld(l, date) ? OLD_OWN : 1);
}

type Estimate = { kg: number; fromLog: boolean; reps?: number };
/** `last`: el peso de su último registro, que la estimación no pasa. */
type Strength = { oneRm: number; care: number; own: { last: number; age: number } | null };

/** 1RM estimado con lo que se sabe de la persona, sin contar cómo llega hoy (`care`). */
function strengthOf(id: string, ctx: StartingContext): Strength | null {
  const target = LOAD[id];
  if (!target) return null;
  // `careful` no cuenta aquí: solo corrige la fórmula por peso corporal, no lo que ya levanta.
  const { careful: _careful, ...today } = ctx.reduce;
  const active = Object.values(today).filter(Boolean).length;
  const care = Math.max(0.7, 0.9 ** active);
  const own = ctx.lifts.find((l) => l.exercise_id === id);
  if (own) {
    // Lo hizo sin anotar peso: no se sabe con cuánto, y adivinar contradiría su registro.
    const last = maxWeight(own.sets);
    if (last <= 0) return null;
    return { oneRm: best1rm(own.sets), care, own: { last, age: isOld(own, ctx.date) ? OLD_OWN : 1 } };
  }

  const byBody = from1rmOfBody(target, ctx);
  const similar = ctx.lifts
    .filter((l) => {
      const ref = LOAD[l.exercise_id];
      if (ref?.family !== target.family || NOT_A_REFERENCE.has(l.exercise_id) || maxWeight(l.sets) <= 0) return false;
      // Sin peso corporal no hay con qué acotar la conversión; con dos mancuernas, ni se sabe si anotó una o la suma.
      return byBody != null || (sameKind(ref, target) && ref.load !== 'cada_una');
    })
    // Mismo día: desempate fijo, para que servidor y teléfono elijan igual aunque lean en otro orden.
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        Number(sameKind(LOAD[b.exercise_id], target)) - Number(sameKind(LOAD[a.exercise_id], target)) ||
        convert(a, target, ctx.date) - convert(b, target, ctx.date) ||
        a.exercise_id.localeCompare(b.exercise_id),
    )[0];
  let oneRm = byBody;
  if (similar) {
    // De máquina o mancuernas a barra libre cambia la técnica: ahí no se pasa de lo que daría el peso corporal.
    const cap = target.equip === 'barra' && LOAD[similar.exercise_id].equip !== 'barra' ? 1 : SIMILAR_CAP;
    oneRm = Math.min(convert(similar, target, ctx.date), byBody != null ? byBody * cap : Infinity);
  }
  return oneRm ? { oneRm, care, own: null } : null;
}

/** Lo que podría levantar hoy una vez, en la unidad que se anota. */
export function estimated1rm(id: string, ctx: StartingContext): number | null {
  const s = strengthOf(id, ctx);
  return s && s.oneRm * s.care * (s.own?.age ?? 1);
}
/** Repeticiones que salen con `kg` dejando `rir` en reserva. */
export const repsWith = (oneRm: number, kg: number, rir: number): number =>
  Math.floor(30 * (oneRm / kg - 1) - rir + 1e-6);

function estimate(ex: SuggestedGymExercise, ctx: StartingContext, keepReps: boolean): Estimate | null {
  const target = LOAD[ex.exercise_id];
  if (!target || ex.weight_kg != null || isTimedExercise({ id: ex.exercise_id, name: ex.name })) return null;
  const s = strengthOf(ex.exercise_id, ctx);
  if (!s) return null;
  const { oneRm, care, own } = s;
  const at = (rm: number) => rm / (1 + (ex.reps + ex.rir) / 30);

  const avail = ctx.gear && weightsFor({ id: ex.exercise_id, place: target.equip }, ctx.gear);
  if (avail) {
    const max = (own ? Math.min(at(oneRm), own.last) * own.age : at(oneRm)) * care;
    // El margen cubre el redondeo de las libras.
    const fits = avail.findLast((a) => a <= max + 0.03);
    if (fits != null) return { kg: fits, fromLog: own != null };
    if (avail[0] == null) return null;
    const reps = repsWith(oneRm * care * (own?.age ?? 1), avail[0], ex.rir);
    if (reps < MIN_HOME_REPS) return null;
    return { kg: avail[0], fromLog: own != null, ...(keepReps || reps >= ex.reps ? {} : { reps }) };
  }

  const step = WEIGHT_STEP[target.equip];
  // El margen evita que 7.9999 baje un escalón completo.
  const down = (kg: number) => Math.floor(kg / step + 1e-6) * step;
  if (own) {
    const kg = Math.min(at(oneRm), own.last) * own.age * care;
    // Sin nada que bajar se deja tal cual: ese peso existe, aunque no caiga en un escalón (10 lb, barra ligera).
    const rounded = kg >= own.last - 1e-6 ? own.last : down(kg);
    return rounded > 0 ? { kg: rounded, fromLog: true } : null;
  }
  const kg = down(at(oneRm) * care);
  return kg > 0 && (target.equip !== 'barra' || kg >= EMPTY_BAR_KG) ? { kg, fromLog: false } : null;
}

/**
 * Pone un peso inicial estimado a los ejercicios con carga que quedaron sin peso; vuelve a calcular los que ya lo tenían.
 * Con pocos pesos en casa puede bajar las repeticiones para que alcance el más ligero; `keepReps` lo evita en rutinas propias.
 */
export function withStartingWeights(
  w: SuggestedWorkout,
  ctx: StartingContext,
  { keepReps = false }: { keepReps?: boolean } = {},
): SuggestedWorkout {
  if (!w.gym_exercises?.length) return w;
  return {
    ...w,
    gym_exercises: w.gym_exercises.map(({ est_weight_kg: _kg, est_from_log: _from, reps_before_est, ...prev }) => {
      // Se parte siempre de las repeticiones originales: así, recalcular no las sigue bajando.
      const ex = reps_before_est == null ? prev : { ...prev, reps: reps_before_est };
      const est = estimate(ex, ctx, keepReps);
      if (est == null) return ex;
      const exact = ctx.gear && weightsFor({ id: ex.exercise_id, place: LOAD[ex.exercise_id]!.equip }, ctx.gear);
      return {
        ...ex,
        est_weight_kg: est.kg,
        ...(est.fromLog ? { est_from_log: true } : {}),
        ...(exact ? { exact_weight: true as const } : {}),
        ...(est.reps != null ? { reps: est.reps, reps_before_est: ex.reps } : {}),
      };
    }),
  };
}
