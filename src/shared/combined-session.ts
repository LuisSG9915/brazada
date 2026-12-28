import { shouldHoldProgress, type DerivedConstraints, type ReadinessSummary } from './readiness';
import { isMobility, levelOf } from './exercise-meta';
import { isTimedExercise } from './progression';
import type { Combine, DayPlanEntry } from './training-profile';
import {
  estimateGymMinutes,
  isCardioExercise,
  isExerciseAllowed,
  isJumpExercise,
  type CardioBlock,
  type CatalogExercise,
  type ShoulderCare,
  type GymPlace,
  type SuggestedWorkout,
  type SuggestPrefs,
  type TimedExercise,
  type WarmupBlock,
} from './workout-templates';

/** Calentamiento + pesas + cardio por intervalos. Reglas fijas: la IA solo elige las pesas. */

/** Intervalos registrados de un ejercicio de cardio en un entreno; las listas van de la más reciente a la más antigua. */
export type CardioSession = {
  exercise_id: string;
  duration_min: number;
  rpe: number | null;
  seconds: number[];
  /** Rondas recetadas; sin el dato se estiman por la duración del entreno. */
  rounds?: number | null;
};

/** Agrupa filas de intervalos ya ordenadas del entreno más reciente al más antiguo. */
export function groupCardioSessions(
  rows: {
    workout_id: string;
    exercise_id: string;
    duration_s: number | null;
    duration_min: number;
    rpe: number | null;
    rounds?: number | null;
  }[],
): CardioSession[] {
  const map = new Map<string, CardioSession>();
  for (const r of rows) {
    // Cardio seguido anotado a mano: no es un intervalo y no dice nada del nivel.
    if (r.duration_s != null && r.duration_s >= ROUND_S) continue;
    const key = `${r.workout_id}|${r.exercise_id}`;
    let s = map.get(key);
    if (!s)
      map.set(
        key,
        (s = { exercise_id: r.exercise_id, duration_min: r.duration_min, rpe: r.rpe, rounds: r.rounds, seconds: [] }),
      );
    if (r.duration_s != null) s.seconds.push(r.duration_s);
  }
  return [...map.values()];
}

export const COMBINE_MIN_MINUTES = 30;
/** Trabajo por nivel; el descanso completa el minuto. */
const WORK_S = [20, 25, 30, 35, 40];
const ROUND_S = 60;
const WARMUP_WORK_S = 50;
const WARMUP_CHANGE_S = 10;
const ROPE = 'fx_Rope_Jumping';
export const BIKE = 'fx_Bicycling_Stationary';
export const WARMUP_IDS = [
  'fx_Band_Pull_Apart',
  'ex_rot_externa',
  'fx_Hip_Circles_prone',
  'fx_Inchworm',
  'fx_Bodyweight_Squat',
  'fx_Butt_Lift_Bridge',
  'fx_Dead_Bug',
  'fx_Glute_Kickback',
  'fx_Monster_Walk',
];
const NOT_REAL_CARDIO = 'Sin máquinas, esto no es cardio real: mantiene el movimiento sin impacto.';
const FATIGUE_CODES = [
  'solo_recuperacion',
  'acwr_alto',
  'descarga',
  'deuda_sueno',
  'recarga_carbs',
  'sugerir_descanso',
] as const;

const roundsFor = (durationMin: number): number => (durationMin >= 60 ? 10 : durationMin >= 45 ? 8 : 6);

export function combineBudget(
  durationMin: number,
  combine?: Combine,
): { warmupMin: number; rounds: number; strengthMin: number } {
  if (durationMin < COMBINE_MIN_MINUTES) return { warmupMin: 0, rounds: 0, strengthMin: durationMin };
  const warmupMin = durationMin >= 60 ? 7 : 5;
  const rounds = combine ? roundsFor(durationMin) : 0;
  return { warmupMin, rounds, strengthMin: Math.max(15, durationMin - warmupMin - rounds) };
}

export function resolveCombine(a: {
  requested?: Combine | 'ninguno';
  plan: DayPlanEntry | null;
  targetKind: SuggestPrefs['mode'];
  coach: boolean;
}): Combine | undefined {
  if (a.coach || (a.targetKind !== 'gym' && a.targetKind !== 'casa') || a.requested === 'ninguno') return undefined;
  if (a.requested) return a.requested;
  return a.plan?.activity === (a.targetKind === 'gym' ? 'gimnasio' : 'casa') ? a.plan.combine : undefined;
}

/** Lugares que abarca la opción elegida cuando no hay perfil de entrenamiento; undefined = todo el catálogo. */
export function placesFor(place: GymPlace): Set<string> | undefined {
  if (place === 'cualquiera') return undefined;
  return new Set(place === 'gimnasio' ? ['casa', 'gimnasio', 'barra', 'maquinas', 'poleas'] : ['casa', place]);
}

/** Final del resumen corto de una sesión: « + cuerda», « + cardio» o nada. */
export const combineSuffix = (w: SuggestedWorkout): string =>
  w.cardio_block ? (w.cardio_block.impact ? ' + cuerda' : ' + cardio') : '';

const hasPain = (r: ReadinessSummary, prefix: string, min = 1) =>
  r.pain.some((p) => p.region.startsWith(prefix) && p.level >= min);
const hasLegPain = (r: ReadinessSummary) => ['rodilla', 'tobillo', 'pantorrilla', 'cadera'].some((x) => hasPain(r, x));

/** Entrenos de pesas en 28 días a partir de los que se sugieren ejercicios de experto. */
const BEGINNER_BELOW = 8;
/** Quien vuelve después de una pausa larga también cuenta como principiante. */
export const isBeginner = (workouts28d: { kind: string }[]): boolean =>
  workouts28d.filter((w) => w.kind === 'gym').length < BEGINNER_BELOW;

/** Ejercicios que pueden ir entre las pesas: sin cardio ni estiramientos; sin saltos si hoy no convienen; sin los de experto si es principiante. */
export function strengthCatalog(
  catalog: CatalogExercise[],
  r: ReadinessSummary,
  c: DerivedConstraints,
  beginner = false,
): CatalogExercise[] {
  const noJumps = needsLowImpact(r, c) != null;
  return catalog.filter(
    (e) =>
      !isCardioExercise(e) &&
      !isMobility(e.id) &&
      !(noJumps && isJumpExercise(e)) &&
      !(beginner && levelOf(e.id) === 'experto'),
  );
}

/** Motivo para cambiar los saltos por algo sin impacto. Cualquier dolor de pierna basta, aunque sea leve. */
export function needsLowImpact(
  r: ReadinessSummary,
  c: DerivedConstraints,
): 'dolor_pierna' | 'dolor_espalda' | 'dolor' | 'salud' | 'fatiga' | null {
  if (hasLegPain(r)) return 'dolor_pierna';
  if (hasPain(r, 'espalda_baja', 4)) return 'dolor_espalda';
  if (c.codes.includes('cuidar_cuello') || c.codes.includes('dolor_general')) return 'dolor';
  if (c.codes.includes('bajo_impacto') || c.codes.includes('intensidad_moderada')) return 'salud';
  return isFatigued(c) ? 'fatiga' : null;
}

function isFatigued(c: DerivedConstraints): boolean {
  return FATIGUE_CODES.some((x) => c.codes.includes(x)) || c.volume_factor < 0.85 || c.rpe_max <= 6;
}

function readSession(s: CardioSession): { level: number; complete: boolean } {
  const longest = Math.max(0, ...s.seconds);
  const level = Math.max(0, WORK_S.filter((w) => w <= longest).length - 1);
  const done = s.seconds.filter((x) => x >= WORK_S[level] * 0.8).length;
  return { level, complete: done >= (s.rounds ?? roundsFor(s.duration_min)) };
}

/** `sessions` es de un solo ejercicio, de la más reciente a la más antigua. */
export function nextCardioLevel(a: { sessions: CardioSession[]; holdProgress: boolean }): number {
  const [last, prev] = a.sessions;
  if (!last) return 0;
  const cur = readSession(last);
  if (!cur.complete || (last.rpe != null && last.rpe >= 9)) return Math.max(0, cur.level - 1);
  const easy = (s: CardioSession) => s.rpe != null && s.rpe <= 7;
  if (a.holdProgress || !prev || !easy(last) || !easy(prev)) return cur.level;
  const before = readSession(prev);
  return before.complete && before.level === cur.level ? Math.min(WORK_S.length - 1, cur.level + 1) : cur.level;
}

type Args = {
  combine?: Combine;
  durationMin: number;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  catalog: CatalogExercise[];
  allowedPlaces?: Set<string>;
  sessions: CardioSession[];
  holdProgress: boolean;
  beginner?: boolean;
};

function timed(ex: CatalogExercise, work_s: number, rest_s: number, notes?: string): TimedExercise {
  return {
    exercise_id: ex.id,
    name: ex.name,
    images: ex.images,
    place: ex.place,
    work_s,
    rest_s,
    ...(notes ? { notes } : {}),
  };
}

function buildWarmup(
  minutes: number,
  used: Set<string>,
  a: Args,
  find: (id: string) => CatalogExercise | undefined,
): WarmupBlock | undefined {
  const leg = hasLegPain(a.readiness);
  const skip = new Set(used);
  if (leg) skip.add('fx_Bodyweight_Squat');
  if (['hombro', 'tobillo', 'pantorrilla'].some((x) => hasPain(a.readiness, x))) skip.add('fx_Inchworm');
  const exercises: TimedExercise[] = [];
  let left = minutes;
  const bike = skip.has(BIKE) ? undefined : find(BIKE);
  if (bike) {
    exercises.push(timed(bike, 2 * ROUND_S - WARMUP_CHANGE_S, WARMUP_CHANGE_S, 'Suave, para entrar en calor.'));
    left -= 2;
  }
  for (const id of WARMUP_IDS) {
    if (left <= 0) break;
    const ex = skip.has(id) ? undefined : find(id);
    if (!ex) continue;
    exercises.push(timed(ex, WARMUP_WORK_S, WARMUP_CHANGE_S, 'Lento y sin forzar.'));
    left -= 1;
  }
  return exercises.length ? { duration_min: minutes - left, exercises } : undefined;
}

function buildCardio(
  combine: Combine,
  rounds: number,
  a: Args,
  find: (id: string) => CatalogExercise | undefined,
): CardioBlock | undefined {
  const reason = needsLowImpact(a.readiness, a.constraints);
  const jump = combine === 'cuerda' && !reason ? find(ROPE) : undefined;
  const leg = hasLegPain(a.readiness);
  const back = hasPain(a.readiness, 'espalda_baja');
  const lowImpact = [
    BIKE,
    ...(leg ? [] : ['fx_Elliptical_Trainer']),
    ...(leg || back ? [] : ['fx_Rowing_Stationary']),
    ...(back ? [] : ['fx_Air_Bike']),
    'fx_Butt_Lift_Bridge',
  ];
  const ex = jump ?? lowImpact.map(find).find(Boolean);
  if (!ex) return undefined;

  const sessions = a.sessions.filter((s) => s.exercise_id === ex.id);
  const fatigued = isFatigued(a.constraints);
  const level = fatigued
    ? 0
    : nextCardioLevel({ sessions, holdProgress: a.holdProgress || shouldHoldProgress(a.constraints) });
  const work_s = WORK_S[level];
  const before = sessions.length ? readSession(sessions[0]).level : level;
  const note =
    fatigued || level === before
      ? undefined
      : level > before
        ? `Subes a ${work_s} s: completaste dos sesiones con buen esfuerzo.`
        : `Bajas a ${work_s} s: la última sesión quedó incompleta o muy pesada.`;
  const floor = ex.id === 'fx_Air_Bike' || ex.id === 'fx_Butt_Lift_Bridge';
  return {
    ...timed(ex, work_s, ROUND_S - work_s, floor ? NOT_REAL_CARDIO : undefined),
    duration_min: rounds,
    rounds,
    level,
    impact: Boolean(jump),
    ...(combine === 'cuerda' && !jump ? { substitution: reason ?? 'sin_cuerda' } : {}),
    ...(note ? { progression_note: note } : {}),
  };
}

function finder(a: Args) {
  const byId = new Map(a.catalog.map((e) => [e.id, e]));
  return (id: string) => {
    const ex = byId.get(id);
    return ex && ex.images.length > 0 && isExerciseAllowed(ex, a.constraints, 'cualquiera', false, a.allowedPlaces)
      ? ex
      : undefined;
  };
}

/** Agrega calentamiento y cardio a una rutina de pesas ya elegida. */
export function applyCombination(w: SuggestedWorkout, a: Args): SuggestedWorkout {
  if (w.kind !== 'gym' || !w.gym_exercises?.length || a.durationMin < COMBINE_MIN_MINUTES) return w;
  const { warmupMin, rounds, strengthMin } = combineBudget(a.durationMin, a.combine);
  const find = finder(a);
  const warmup = buildWarmup(warmupMin, new Set(w.gym_exercises.map((e) => e.exercise_id)), a, find);
  const cardio = a.combine ? buildCardio(a.combine, rounds, a, find) : undefined;
  if (!warmup && !cardio) return w;

  const gym = [...w.gym_exercises];
  while (gym.length > 3 && estimateGymMinutes(gym, a.durationMin) > strengthMin + 5) gym.pop();
  return {
    ...w,
    gym_exercises: gym,
    estimated_duration_min:
      (warmup?.duration_min ?? 0) + estimateGymMinutes(gym, a.durationMin) + (cardio?.duration_min ?? 0),
    // El RPE se registra por la sesión completa: con saltos se espera algo más que solo con pesas.
    target_rpe: cardio?.impact ? Math.min(a.constraints.rpe_max, Math.max(w.target_rpe, 7)) : w.target_rpe,
    ...(warmup ? { warmup_block: warmup } : {}),
    ...(cardio ? { combine: a.combine, cardio_block: cardio } : {}),
  };
}

/**
 * Una rutina guardada puede ser anterior al dolor o la fatiga de hoy: se le cambian los saltos sin rehacer lo demás.
 * Devuelve el mismo objeto si no hay nada que cambiar.
 */
export function withoutUnsafeJumps(
  w: SuggestedWorkout,
  a: Args & { protectShoulders?: ShoulderCare },
): SuggestedWorkout {
  if (w.kind !== 'gym') return w;
  const leg = hasLegPain(a.readiness);
  if (!needsLowImpact(a.readiness, a.constraints)) return w;
  const isJump = (e: { exercise_id: string; name: string }) => isJumpExercise({ id: e.exercise_id, name: e.name });
  const jumps = Boolean(w.gym_exercises?.some(isJump));
  const impact = Boolean(w.cardio_block?.impact);
  if (!jumps && !impact) return w;

  const find = finder(a);
  const safe = strengthCatalog(a.catalog, a.readiness, a.constraints, a.beginner).filter(
    (e) =>
      find(e.id) &&
      !isTimedExercise(e) &&
      isExerciseAllowed(e, a.constraints, 'cualquiera', false, a.allowedPlaces, a.protectShoulders),
  );
  const used = new Set((w.gym_exercises ?? []).map((e) => e.exercise_id));
  // Cada salto se cambia por otro del mismo músculo o, si no hay, por uno de glúteo, core o cualquiera permitido.
  const gym = w.gym_exercises?.flatMap((e) => {
    if (!isJump(e)) return [e];
    const muscle = a.catalog.find((x) => x.id === e.exercise_id)?.muscle_groups[0];
    const free = safe.filter((x) => !used.has(x.id));
    const ex =
      [muscle, 'glúteo', 'core'].map((m) => free.find((x) => x.muscle_groups[0] === m)).find(Boolean) ?? free[0];
    if (!ex) return [];
    used.add(ex.id);
    return [
      {
        exercise_id: ex.id,
        name: ex.name,
        images: ex.images,
        place: ex.place,
        sets: e.sets,
        reps: e.reps,
        rir: e.rir,
        rest_s: e.rest_s,
        weight_kg: null,
      },
    ];
  });
  const next: SuggestedWorkout = { ...w, gym_exercises: gym };
  if (impact) {
    const cardio = buildCardio('cuerda', w.cardio_block!.rounds, a, find);
    if (cardio) next.cardio_block = cardio;
    else {
      delete next.cardio_block;
      delete next.combine;
    }
  }
  if (leg && w.warmup_block) {
    next.warmup_block = buildWarmup(
      w.warmup_block.duration_min,
      new Set((gym ?? []).map((e) => e.exercise_id)),
      a,
      find,
    );
    if (!next.warmup_block) delete next.warmup_block;
  }
  next.target_rpe = Math.min(w.target_rpe, a.constraints.rpe_max);
  next.estimated_duration_min =
    (next.warmup_block?.duration_min ?? 0) +
    estimateGymMinutes(gym ?? [], a.durationMin) +
    (next.cardio_block?.duration_min ?? 0);
  return next;
}
