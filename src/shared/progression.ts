import { sameKg } from './home-gear';
import { isMobility } from './exercise-meta';
import { KG_PER_LB, weightIn } from './units';

export type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
export type RepRange = { min: number; max: number; sets: number; rir: number; rest_s: number };

export const GOAL_RANGES: Record<Goal, RepRange> = {
  perder: { min: 12, max: 15, sets: 3, rir: 2, rest_s: 45 },
  mantener: { min: 8, max: 12, sets: 3, rir: 2, rest_s: 75 },
  recomposicion: { min: 6, max: 10, sets: 4, rir: 2, rest_s: 90 },
  ganar: { min: 6, max: 12, sets: 4, rir: 2, rest_s: 90 },
  rendimiento: { min: 6, max: 10, sets: 3, rir: 2, rest_s: 90 },
};

export type LoggedSet = { reps: number | null; weight_kg: number | null; rir: number | null };
export type GymPrescription = {
  sets: number;
  reps: number;
  rir: number;
  rest_s: number;
  weight_kg: number | null;
  progression_note: string | null;
  upgrade_ready?: boolean;
  /** Con los pesos que hay en casa ya no se puede avanzar: toca comprar uno. */
  capped?: true;
};

/** Salto entre un peso y el siguiente, por equipo (kg). */
export const WEIGHT_STEP: Record<string, number> = {
  barra: 2.5,
  maquinas: 5,
  poleas: 2.5,
  mancuernas: 2,
  kettlebell: 2,
};
/** Lo mismo en libras, por equipo. */
const WEIGHT_STEP_LB: Record<string, number> = { barra: 5, maquinas: 10, poleas: 5, mancuernas: 5, kettlebell: 5 };

const multiple = (x: number, of: number) => Math.abs(x / of - Math.round(x / of)) < 1e-6;
/** ¿Este peso se anotó en libras? Se guarda en kilos con dos decimales: 95 lb queda en 43.09. */
export function isLb(kg: number): boolean {
  if (!(kg > 0) || multiple(kg, 1) || multiple(kg, 1.25)) return false;
  const lb = kg / KG_PER_LB;
  // Medios kilos: solo si caen en un disco de libras (140 lb son 63.50 kg); 43 lb también darían 19.5.
  const typed = multiple(kg, 0.5) ? [Math.round(lb / 5) * 5] : [Math.round(lb), Math.round(lb / 2.5) * 2.5];
  return typed.some((v) => v > 0 && Math.abs(weightIn(v, 'imperial') - kg) < 0.006);
}

/**
 * Pesos que existen alrededor de `now`, en la unidad en que se anotó. En kilos, quien usa libras recibiría escalones que no
 * tiene: 9.07 kg (20 lb) bajaría a 8 kg, que no es ninguna mancuerna de libras. undefined sin saltos definidos.
 */
export function weightGrid(
  place: string,
  now: number | null,
): { step: number; down: (kg: number) => number; up: (kg: number) => number; bar: number } | undefined {
  const kgStep = WEIGHT_STEP[place];
  if (kgStep === undefined) return undefined;
  if (now == null || !isLb(now))
    return {
      step: kgStep,
      down: (kg) => Math.floor(kg / kgStep + 1e-6) * kgStep,
      up: (kg) => kg + kgStep,
      bar: EMPTY_BAR_KG,
    };
  const lb = WEIGHT_STEP_LB[place]!;
  const out = (v: number) => weightIn(v, 'imperial');
  return {
    step: lb * KG_PER_LB,
    down: (kg) => out(Math.floor(kg / KG_PER_LB / lb + 3e-3) * lb),
    up: (kg) => out(Math.round((kg / KG_PER_LB) * 10) / 10 + lb),
    bar: out(45),
  };
}

export const BODYWEIGHT_UPGRADE: Record<string, string> = {
  'fx_Incline_Push-Up': 'ex_lagartijas',
  ex_lagartijas: 'fx_Push-Ups_With_Feet_Elevated',
  fx_Butt_Lift_Bridge: 'fx_Single_Leg_Glute_Bridge',
  fx_Bodyweight_Squat: 'ex_zancadas',
};
const MAX_BODYWEIGHT_REPS = 25;

export const foldMuscle = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Isométricos por tiempo (planchas) y estiramientos: sus "reps" son segundos y no siguen la doble progresión. */
export function isTimedExercise(ex: { id: string; name: string }): boolean {
  const name = fold(ex.name);
  return name.includes('plancha') || name.includes('colgarse') || isMobility(ex.id);
}

/** «3×10», o «3×35 s» si se mide por tiempo. */
export const doseText = (ex: { exercise_id: string; name: string; sets: number; reps: number }): string =>
  `${ex.sets}×${ex.reps}${isTimedExercise({ id: ex.exercise_id, name: ex.name }) ? ' s' : ''}`;

const fmt = (n: number) => String(Math.round(n * 100) / 100);

type RealSet = LoggedSet & { reps: number };
const EMPTY_BAR_KG = 20;

/*
 * Pesos de casa. `avail` son los que hay, del más ligero al más pesado; sin ellos, los saltos son los de siempre.
 * Con pocos pesos un salto puede ser enorme, así que se aceptan más repeticiones antes y menos después.
 */
/** Repeticiones mínimas con un peso nuevo cuando el salto es grande. */
export const MIN_HOME_REPS = 6;
/** Hasta aquí suben las repeticiones mientras el siguiente peso queda lejos. */
const MAX_HOME_REPS = 30;

const heavierThan = (kg: number, avail: readonly number[]) => avail.find((a) => a > kg && !sameKg(a, kg));
/** El que hay igual o menor; si todos pesan más, el más ligero. */
export const atMost = (kg: number, avail: readonly number[]) =>
  avail.findLast((a) => a < kg || sameKg(a, kg)) ?? avail[0]!;

/** Repeticiones con `from` kg para pasar a `to`, y las que se piden al llegar. `null`: queda demasiado lejos. */
function homeJump(
  from: number,
  to: number,
  range: RepRange,
): { at: number; reps: (done: number) => number; big: boolean } | null {
  const ratio = to / from;
  const normal = Math.ceil(ratio * (30 + range.min) - 30 - range.rir - 1e-6);
  if (normal <= MAX_BODYWEIGHT_REPS) return { at: Math.max(range.max, normal), reps: () => range.min, big: false };
  const big = Math.ceil(ratio * (30 + MIN_HOME_REPS + range.rir) - 30 - range.rir - 1e-6);
  if (big > MAX_HOME_REPS) return null;
  const reps = (done: number) => Math.floor((30 + done + range.rir) / ratio + 1e-6) - 30 - range.rir;
  return {
    at: Math.max(range.max, big),
    reps: (d) => Math.min(range.max, Math.max(MIN_HOME_REPS, reps(d))),
    big: true,
  };
}

/** ¿Se llega de un peso a otro subiendo antes las repeticiones? */
export const canReach = (from: number, to: number, rir: number): boolean =>
  homeJump(from, to, { min: MIN_HOME_REPS, max: MIN_HOME_REPS, sets: 1, rir, rest_s: 0 }) != null;

/** Rango con el mínimo rebajado si es el peso más ligero que hay o si solo se llega a él con un salto grande. */
function homeRange(range: RepRange, kg: number, avail: readonly number[]): RepRange {
  const before = avail.findLast((a) => a < kg && !sameKg(a, kg));
  const low = before == null || homeJump(before, kg, range)?.big !== false;
  return low ? { ...range, min: Math.min(range.min, MIN_HOME_REPS) } : range;
}

/** Repeticiones que saldrían con `kg`, sin pasar de las que harían falta para el siguiente peso. */
export function homeReps(oneRm: number, kg: number, range: RepRange, avail: readonly number[]): number {
  const next = heavierThan(kg, avail);
  const top = next == null ? range.max : (homeJump(kg, next, range)?.at ?? range.max);
  const reps = Math.floor(30 * (oneRm / kg - 1) - range.rir - 1);
  return Math.min(top, Math.max(homeRange(range, kg, avail).min, reps));
}

/** Series con el peso más alto de la sesión; sin peso, todas. `best` son las repeticiones de la mejor. */
export function mainSets(sets: readonly LoggedSet[]): { sets: RealSet[]; weight: number | null; best: number } {
  const logged = sets.filter((s): s is RealSet => s.reps != null && Number.isFinite(s.reps) && s.reps > 0);
  const weights = logged.map((s) => s.weight_kg).filter((w): w is number => w != null && Number.isFinite(w) && w > 0);
  const weight = weights.length ? Math.max(...weights) : null;
  const work = weight == null ? logged : logged.filter((s) => s.weight_kg === weight);
  return { sets: work, weight, best: Math.max(0, ...work.map((s) => s.reps)) };
}

/** Series que hacen falta para dar la sesión por cumplida: con media hora se receta una menos. */
const neededSets = (range: RepRange) => Math.max(2, range.sets - 1);

const evenReps = (work: readonly RealSet[]) => work.length > 0 && work.every((s) => s.reps === work[0]!.reps);

/** Todas iguales, o todas en el tope del rango o más: hacer 15, 13 y 12 con meta de 12 también es cumplir. */
const allDone = (work: readonly RealSet[], range: RepRange) =>
  evenReps(work) || (work.length > 0 && work.every((s) => s.reps >= range.max));

/** Todas las series cumplidas y, en promedio, con la reserva pedida: que la última cueste más es fatiga normal. */
function isCompleted(work: readonly RealSet[], range: RepRange): boolean {
  if (work.length < neededSets(range) || !allDone(work, range)) return false;
  const known = work.map((s) => s.rir).filter((r): r is number => r != null);
  return !known.length || known.reduce((a, b) => a + b, 0) / known.length >= range.rir - 0.5;
}

/** Hizo las repeticiones con menos margen del pedido, sin llegar al fallo. Dos sesiones así seguidas también bastan para avanzar. */
const isHeavyButDone = (work: readonly RealSet[], range: RepRange) =>
  work.length >= 2 && evenReps(work) && work.every((s) => s.rir == null || s.rir >= range.rir - 1);

/** Muy por debajo de la meta, contando lo que le quedaba en reserva. Una repetición de margen es entrenar normal. */
export function isTooHeavy(sets: readonly LoggedSet[], range: RepRange, avail?: readonly number[]): boolean {
  const { sets: work, weight } = mainSets(sets);
  if (weight != null && avail?.length) range = homeRange(range, weight, avail);
  return weight != null && work.reduce((sum, s) => sum + s.reps + (s.rir ?? 0), 0) / work.length < range.min - 1;
}

/** ¿Logró las repeticiones en todas las series de trabajo, aunque fueran menos series? */
export const didReps = (sets: readonly LoggedSet[], range: RepRange): boolean =>
  isHeavyButDone(mainSets(sets).sets, range);

/** Peso de la semana de descarga: 10 % menos, a un peso que exista, y con la barra nunca menos que la barra vacía. null sin saltos definidos. */
export function deloadWeight(kg: number, place: string, avail?: readonly number[]): number | null {
  if (avail?.length && kg > 0) return Math.min(kg, atMost(kg * 0.9, avail));
  const grid = weightGrid(place, kg);
  if (!grid || kg <= 0) return null;
  const down = grid.down(kg * 0.9);
  return place === 'barra' && kg >= grid.bar ? Math.max(grid.bar, down) : down;
}

/** Repeticiones que hacen falta con `now` kg para no quedarse corto al subir un escalón. */
function repsBeforeJump(now: number, step: number, range: RepRange): number {
  const reps = Math.ceil((1 + step / now) * (30 + range.min) - 30 - range.rir - 1e-6);
  return Math.min(MAX_BODYWEIGHT_REPS, Math.max(range.max, reps));
}

/** El peso que exista más cercano por debajo de `target`, al menos un escalón menos; el mismo si no se puede bajar. */
export function lighterWeight(target: number, now: number, place: string, avail?: readonly number[]): number {
  if (avail?.length) {
    const less = avail.filter((a) => a < now && !sameKg(a, now));
    return less.length ? atMost(target, less) : now;
  }
  const grid = weightGrid(place, now);
  if (!grid) return now;
  const kg = Math.min(grid.down(target), grid.down(now - grid.step * 1e-2));
  const floor = place === 'barra' && now >= grid.bar ? grid.bar : grid.down(grid.step);
  return Math.min(now, Math.max(floor, kg));
}

export function nextGymPrescription(args: {
  goal: Goal;
  place: string;
  last: LoggedSet[] | null;
  holdProgress: boolean;
  deload?: boolean;
  /** La sesión anterior a `last`. */
  prev?: LoggedSet[] | null;
  /** Rango del ejercicio; por defecto, el del objetivo. */
  range?: RepRange;
  /** No pasar del tope del rango (preventivos y core). */
  capReps?: boolean;
  /** Pesos que hay en casa para este ejercicio. */
  avail?: readonly number[];
}): GymPrescription {
  const avail = args.avail?.length ? args.avail : undefined;
  let range = args.range ?? GOAL_RANGES[args.goal];
  const base = { sets: range.sets, rir: range.rir, rest_s: range.rest_s };
  const logged = (args.last ?? []).filter(
    (s): s is LoggedSet & { reps: number } => s.reps != null && Number.isFinite(s.reps) && s.reps > 0,
  );
  if (logged.length === 0) {
    return { ...base, reps: range.min, weight_kg: null, progression_note: null };
  }

  const weights =
    WEIGHT_STEP[args.place] !== undefined
      ? logged.map((s) => s.weight_kg).filter((w): w is number => w != null && Number.isFinite(w) && w > 0)
      : [];
  const logged0 = weights.length > 0 ? Math.max(...weights) : null;
  // El mismo peso anotado en libras puede variar un par de gramos: se usa el del inventario.
  const weight0 = (logged0 != null && avail?.find((a) => sameKg(a, logged0))) || logged0;
  const wide = range;
  if (avail && weight0 != null) range = homeRange(range, weight0, avail);
  const grid = weightGrid(args.place, weight0);
  const step = grid?.step;
  const workingSets = logged0 != null ? logged.filter((s) => s.weight_kg === logged0) : logged;
  // Con repeticiones de más en alguna serie cuenta la que hizo en todas; si no cumplió, la mejor es la meta a repetir.
  const next0 = avail && weight0 != null ? heavierThan(weight0, avail) : null;
  // En casa el tope es lo que pide el siguiente peso, que puede quedar muy por encima del rango.
  const doneRange =
    next0 === null ? range : { ...range, max: (next0 && homeJump(weight0!, next0, range)?.at) || Infinity };
  const reps0 = (allDone(workingSets, doneRange) ? Math.min : Math.max)(...workingSets.map((s) => s.reps));

  // Muy por debajo de la meta: el peso era demasiado. Bajar no es progresar, así que no espera a un buen día.
  const tooHeavy = weight0 != null && isTooHeavy(logged, range);
  const mean1rm = workingSets.reduce((sum, s) => sum + e1rmWithRir(s), 0) / workingSets.length;
  /** Repeticiones para el peso rebajado: cerca de lo que ya logra, dentro del rango. */
  const fairReps = (kg: number) =>
    avail
      ? homeReps(mean1rm, kg, wide, avail)
      : Math.min(range.max, Math.max(range.min, Math.floor(30 * (mean1rm / kg - 1) - range.rir - 1)));
  const fair = tooHeavy
    ? lighterWeight(mean1rm / (1 + (range.min + range.rir) / 30), weight0, args.place, avail)
    : null;
  // Con peso, la meta nunca baja del rango; si ni bajando alcanza, se queda en lo que pudo.
  const reps1 = weight0 != null && !tooHeavy ? Math.max(reps0, range.min) : reps0;
  const repeat: GymPrescription = { ...base, reps: reps1, weight_kg: weight0, progression_note: null };
  if (args.deload) {
    // 36 kg en barra se queda en 35: siempre hacia abajo, a un peso que exista y nunca a 0
    // (mancuerna de 2 kg con paso de 2 se queda en 2; ahí la descarga son las series y el RIR).
    const down = weight0 != null ? deloadWeight(weight0, args.place, avail) : null;
    const eased = down != null && down > 0 ? down : weight0;
    const light = eased != null && fair != null ? Math.min(eased, fair) : eased;
    const lighter = light != null && weight0 != null && light < weight0;
    return {
      ...repeat,
      ...(fair != null && fair < weight0! ? { reps: fairReps(fair) } : {}),
      weight_kg: light,
      progression_note: lighter
        ? 'Semana de descarga: menos peso y series para recuperar'
        : 'Semana de descarga: menos series y más reserva para recuperar',
    };
  }
  if (fair != null && fair < weight0!) {
    return {
      ...base,
      reps: fairReps(fair),
      weight_kg: fair,
      progression_note: `La vez pasada ${workingSets.length}×${reps0} con ${fmt(weight0!)} kg → ${fmt(fair)} kg, para llegar a ${fairReps(fair)} reps`,
    };
  }
  if (avail && weight0 != null && !avail.includes(weight0)) {
    // Lo hizo con un peso que no hay en casa, por ejemplo en el gimnasio.
    const kg = atMost(weight0, avail);
    return {
      ...base,
      reps: fairReps(kg),
      weight_kg: kg,
      progression_note: `La vez pasada ${workingSets.length}×${reps0} con ${fmt(weight0)} kg → ${fmt(kg)} kg, el que tienes en casa`,
    };
  }
  if (args.holdProgress) return repeat;
  const before = mainSets(args.prev ?? []);
  const twice =
    isHeavyButDone(workingSets, range) &&
    isHeavyButDone(before.sets, range) &&
    // Con el inventario, la misma pesa pudo anotarse una vez en kilos y otra en libras.
    (before.weight === weight0 ||
      (avail != null && before.weight != null && weight0 != null && sameKg(before.weight, weight0))) &&
    before.best === reps0;
  if (!isCompleted(workingSets, doneRange) && !twice) return repeat;

  const withW = step !== undefined && weight0 != null ? ` con ${fmt(weight0)} kg` : '';
  const prefix = `La vez pasada ${workingSets.length}×${reps0}${withW}`;

  if (step === undefined) {
    // Peso corporal / sin peso: sube reps hasta el máximo absoluto.
    if (args.capReps && reps0 >= range.max) return { ...repeat, reps: range.max };
    if (reps0 >= MAX_BODYWEIGHT_REPS) return { ...repeat, weight_kg: null, upgrade_ready: true };
    const reps = reps0 + 1;
    return { ...base, reps, weight_kg: null, progression_note: `${prefix} → ${reps} reps` };
  }
  if (reps0 >= range.max) {
    if (weight0 == null) return { ...base, reps: range.max, weight_kg: null, progression_note: null };
    if (avail) {
      const next = heavierThan(weight0, avail);
      const jump = next == null ? null : homeJump(weight0, next, wide);
      // Los de cuidado se quedan en su tope: ni saltos grandes ni más repeticiones.
      if (args.capReps && (!jump || jump.big || reps0 < jump.at)) return { ...repeat, reps: range.max };
      if (next == null || !jump) {
        return {
          ...base,
          reps: Math.min(MAX_HOME_REPS, reps0 + 1),
          weight_kg: weight0,
          progression_note: `${prefix}. Este peso ya te quedó chico`,
          capped: true,
        };
      }
      if (reps0 < jump.at)
        return {
          ...base,
          reps: reps0 + 1,
          weight_kg: weight0,
          progression_note: `${prefix} → ${reps0 + 1} reps: el siguiente peso aún queda lejos`,
        };
      return {
        ...base,
        reps: jump.reps(reps0),
        weight_kg: next,
        progression_note: `${prefix} → ${fmt(next)} kg`,
      };
    }
    if (reps0 < repsBeforeJump(weight0, step, range)) {
      if (args.capReps) return { ...repeat, reps: range.max };
      return {
        ...base,
        reps: reps0 + 1,
        weight_kg: weight0,
        progression_note: `${prefix} → ${reps0 + 1} reps: el siguiente peso aún queda lejos`,
      };
    }
    const w = grid!.up(weight0);
    const rirs = workingSets.map((s) => s.rir).filter((r): r is number => r != null);
    const spare = rirs.length ? ` y te sobraron ${Math.min(...rirs)}` : '';
    return { ...base, reps: range.min, weight_kg: w, progression_note: `${prefix}${spare} → ${fmt(w)} kg` };
  }
  const reps = reps0 + 1;
  return { ...base, reps, weight_kg: weight0, progression_note: `${prefix} → ${reps} reps` };
}

const round5 = (n: number) => Math.round(n / 5) * 5;

export function nextWalkMinutes(args: {
  goal: Goal;
  dayMinutes: number;
  lastWalks: { duration_min: number; rpe: number | null }[];
  holdProgress: boolean;
}): { minutes: number; pace: 'suave' | 'ligero' | 'rapido'; note: string | null } {
  const defaultPace: 'suave' | 'ligero' = args.goal === 'ganar' || args.goal === 'rendimiento' ? 'suave' : 'ligero';
  if (!args.lastWalks.length) {
    const start = args.goal === 'perder' ? 40 : args.goal === 'mantener' || args.goal === 'recomposicion' ? 30 : 20;
    return { minutes: Math.min(start, args.dayMinutes), pace: defaultPace, note: null };
  }
  const avg = args.lastWalks.reduce((a, w) => a + w.duration_min, 0) / args.lastWalks.length;
  const baseRounded = round5(avg);
  const lastWalk = args.lastWalks[args.lastWalks.length - 1];
  const tooHard = lastWalk?.rpe != null && lastWalk.rpe >= 7;
  const hold = args.holdProgress || tooHard;
  const grown = hold ? baseRounded : Math.max(round5(avg * 1.1), baseRounded);
  const minutes = Math.min(args.dayMinutes, grown);
  const lastTwo = args.lastWalks.slice(-2);
  const rapido = !hold && lastTwo.length === 2 && lastTwo.every((w) => w.rpe != null && w.rpe <= 4);
  const note = minutes > baseRounded ? `Subimos de ${baseRounded} a ${minutes} min` : null;
  return { minutes, pace: rapido ? 'rapido' : defaultPace, note };
}

/** Escala el volumen de referencia de natación (la última sesión sin entrenador cuando existe). */
export function swimVolumeFactor(args: {
  last: { distance_m: number; rpe: number | null; target_rpe: number } | null;
  holdProgress: boolean;
}): number {
  const l = args.last;
  if (args.holdProgress || !l || l.rpe == null) return 1;
  return l.rpe <= l.target_rpe ? 1.05 : 1;
}

/** Carga semanal (sRPE) a partir de la cual una semana cuenta como alta por sí sola. */
const HIGH_WEEK_LOAD = 1500;

/**
 * ¿Toca descarga? Las 3 últimas semanas completas fueron de carga alta: ≥ 1500 u.a.,
 * o ≥ 1.15 × la media de las semanas anteriores (con una base mínima de 600).
 * `weeklyLoads` va de la más antigua a la más reciente.
 */
export function needsDeload(weeklyLoads: number[]): boolean {
  if (weeklyLoads.length < 3) return false;
  const prior = weeklyLoads.slice(0, -3).slice(-4);
  const base = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
  return weeklyLoads.slice(-3).every((l) => l >= HIGH_WEEK_LOAD || (base >= 600 && l >= base * 1.15));
}

/**
 * 1RM estimado (Epley) ajustado por RIR: `weight * (1 + (reps + rir) / 30)` cuando hay RIR.
 * Sin peso, devuelve repeticiones efectivas (`reps + rir`).
 */
export function e1rmWithRir(set: LoggedSet): number {
  const reps = set.reps != null && Number.isFinite(set.reps) && set.reps > 0 ? set.reps : 0;
  if (reps <= 0) return 0;
  const rir = set.rir != null && Number.isFinite(set.rir) ? Math.max(0, Math.min(10, set.rir)) : 0;
  const effReps = reps + rir;
  if (set.weight_kg != null && Number.isFinite(set.weight_kg) && set.weight_kg > 0) {
    return set.weight_kg * (1 + effReps / 30);
  }
  return effReps;
}

/**
 * Cuatro sesiones seguidas con el mismo peso, las tres últimas sin lograr las repeticiones y sin mejorar a la cuarta.
 * Subir de peso, hacer menos series o repetir porque la app lo pidió no cuenta. `sessions` va de la más reciente a la más antigua.
 */
export function isStalled(sessions: LoggedSet[][], range: RepRange = GOAL_RANGES.mantener): boolean {
  if (sessions.length < 4) return false;
  const last = sessions.slice(0, 4).map(mainSets);
  if (last.some((s) => !s.sets.length || s.weight !== last[0]!.weight)) return false;
  const score = (s: { sets: RealSet[] }) =>
    s.sets.reduce((sum, x) => sum + x.reps + (x.rir ?? range.rir), 0) / s.sets.length;
  return last.slice(0, 3).every((s) => !isHeavyButDone(s.sets, range) && score(s) <= score(last[3]!));
}

export type EffectiveSetEntry = {
  muscle_groups: string[];
  sets?: number;
  rir?: number | null;
  rpe?: number | null;
};

/** Serie efectiva (estimulante): RIR ≤ 4 (o RPE ≥ 6 si falta RIR; sin ambos se cuenta como efectiva). */
export function isEffectiveSet(entry: { rir?: number | null; rpe?: number | null }): boolean {
  if (entry.rir != null && Number.isFinite(entry.rir)) return entry.rir <= 4;
  if (entry.rpe != null && Number.isFinite(entry.rpe)) return entry.rpe >= 6;
  return true;
}

/** Cuenta series efectivas semanales (RIR ≤ 4) agregadas por grupo muscular normalizado. */
export function weeklyEffectiveSetsByMuscle(entries: EffectiveSetEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of entries) {
    if (!isEffectiveSet(e)) continue;
    const sets = e.sets != null && Number.isFinite(e.sets) && e.sets > 0 ? e.sets : 1;
    const uniqueMuscles = new Set(e.muscle_groups.map((m) => fold(m.trim())).filter(Boolean));
    for (const m of uniqueMuscles) {
      counts[m] = (counts[m] ?? 0) + sets;
    }
  }
  return counts;
}
