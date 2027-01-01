import { asSuggested, fillGym, pickFill, shortNote, type HomeFill } from '../../shared/fill-gym';
import { homeCatalog } from '../../shared/home-catalog';
import { resolveGear, type ResolvedGear } from '../../shared/home-gear';
import { muscleOf, type MuscleGroup } from '../../shared/muscle-group';
import {
  activePlan,
  planDose,
  REST_FROM_PLAN,
  weekEntry,
  withPlanDose,
  type PlanDose,
  type PlanRow,
} from '../../shared/plan';
import { recentLoad } from '../../shared/recent-load';
import { easeUpperBody, hasUpperWork, shoulderCare } from '../../shared/shoulder-care';
import { hasCheckinData, withCarriedPain } from '../../shared/pain';
import { parseConditions } from '../../shared/clinical';
import { withProfileCare, withTodayTraining } from '../../shared/day-limits';
import { ageFromBirthDate } from '../../shared/safety';
import { DAY_COMPLETE_SQL } from '../day/complete';
import { isMobility } from '../../shared/exercise-meta';
import {
  applyCombination,
  combineBudget,
  combineSuffix,
  groupCardioSessions,
  isBeginner,
  placesFor,
  resolveCombine,
  strengthCatalog,
  withoutUnsafeJumps,
  type CardioSession,
} from '../../shared/combined-session';
import { acceptanceNote, loadSuggestionFeedback, rpeAdjustment, rpeBias } from './feedback';
import { mondayOf } from '../../shared/tdee';
import { z } from 'zod';
import type { Env } from '../env';
import type { AiProvider } from '../ai/provider';
import { runAi } from '../ai/run';
import { scoped } from '../db/scoped';
import { searchExercises } from '../exercises/routes';
import { addDays, isLocalDate, localDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import {
  chooseAutoKind,
  deriveReadinessAndConstraints,
  shouldHoldProgress,
  type DerivedConstraints,
  type EnergyBalanceDay,
  type ReadinessSummary,
  type SleepHistoryEntry,
  type WorkoutHistoryRow,
} from '../../shared/readiness';
import type { ShoulderGymEntry, ShoulderSwimEntry } from '../../shared/load';
import { parseSleepStages, personalRange, scoreAll, stageTotals } from '../../shared/sleep';
import { estimateSeriesDuration, possibleSendOffS } from '../../shared/swim';
import { loadTrainingProfile } from '../training/routes';
import {
  hasUnsafe,
  isSuggestionDone,
  stateChanged,
  stateWorsened,
  unsafeItems,
  type DayState,
  type UnsafeItems,
} from '../../shared/suggestion-state';
import { applyGymProgression, groupGymSessions, type GymSession, type GymSetRow } from '../../shared/gym-progression';
import { defaultAutoKind, isMovementProfile, type AutoKind } from '../../shared/movement-profile';
import {
  COMBINE_OPTIONS,
  SPORT_ACTIVITIES,
  allowedPlaces,
  planForDate,
  type Activity,
  type Combine,
  type DayActivity,
  type DayPlanEntry,
  type SportActivity,
  type TrainingProfile,
} from '../../shared/training-profile';
import {
  needsDeload,
  GOAL_RANGES,
  swimVolumeFactor,
  foldMuscle,
  weeklyEffectiveSetsByMuscle,
  type EffectiveSetEntry,
  type Goal,
  type LoggedSet,
} from '../../shared/progression';
import {
  startingReductions,
  withStartingWeights,
  type LiftLog,
  type StartingContext,
} from '../../shared/starting-weight';
import { swimZones } from '../../shared/css';
import { loadCssHistory, loadSwimAnalyticsSessions } from '../benchmarks/css';
import { carbReloadKcal, plannedKcal } from '../../shared/targets';
import { estimatePassiveCss, isCssTestStale } from '../../shared/swim-analytics';
import {
  buildCoachFocus,
  buildSportWorkout,
  isSportActivity,
  buildWalkSuggestion,
  tomorrowNote,
} from '../../shared/day-builders';
import {
  buildDeterministicSuggestion,
  buildShoulderPrehabBlock,
  filterGymTemplates,
  filterSwimTemplates,
  GENTLE_CODES,
  isExerciseAllowed,
  minRirFor,
  noShoulderToday,
  scaleGymSets,
  scaleSwimTemplate,
  validateSuggestedWorkout,
  type CatalogExercise,
  type GymPlace,
  type SuggestPrefs,
  type SuggestedGymExercise,
  type SuggestedSwimBlock,
  type SuggestedWorkout,
  buildRationaleEs,
  honestRationale,
} from '../../shared/workout-templates';

const DEFAULT_TZ = 'America/Mexico_City';
const SWIM_EQUIPMENT = ['aletas', 'paletas', 'pull_buoy', 'snorkel', 'tabla'] as const;
const SWIM_FOCUSES = ['auto', 'tecnica', 'aerobico', 'umbral', 'velocidad', 'recuperacion'] as const;
const GYM_PLACES = ['cualquiera', 'casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const;

export const suggestWorkoutInput = z
  .object({
    date: z.string().refine(isLocalDate).optional(),
    mode: z.enum(['auto', 'swim', 'gym', 'casa', 'walk', 'sport', 'rest']).default('auto'),
    /** Deporte pedido; obligatorio con mode 'sport'. */
    activity: z.enum(SPORT_ACTIVITIES).optional(),
    // Sin valor: minutos del día según el perfil de entrenamiento, o 45.
    duration_min: z.number().int().min(15).max(120).multipleOf(15).optional(),
    focus: z.enum(SWIM_FOCUSES).default('auto'),
    equipment: z.array(z.enum(SWIM_EQUIPMENT)).optional(),
    place: z.enum(GYM_PLACES).default('cualquiera'),
    note: z.string().trim().max(200).optional(),
    exclude_template_id: z.string().max(64).optional(),
    /** Cardio al final de las pesas; sin valor se usa el del plan del día. */
    combine: z.enum([...COMBINE_OPTIONS, 'ninguno']).optional(),
  })
  .refine((v) => v.mode !== 'sport' || v.activity !== undefined, { message: 'falta el deporte', path: ['activity'] });
export type SuggestWorkoutInput = z.infer<typeof suggestWorkoutInput>;

/** Se pidió un deporte que la persona no tiene en su perfil de entrenamiento. */
export class SportNotInProfileError extends Error {}

const swimAiOutput = z.object({
  template_id: z.string(),
  title: z.string().min(1).max(80),
  target_rpe: z.number().int().min(1).max(10),
  rationale_es: z.string().min(1).max(280),
  blocks: z
    .array(
      z.object({
        block: z.enum(['calentamiento', 'tecnica', 'principal', 'afloje']),
        reps: z.number().int().min(1).max(40),
        distance_m: z.number().int().min(25).max(1500),
        stroke: z.enum(['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre']),
        rest_s: z.number().int().min(5).max(180).nullable(),
        send_off_s: z.number().int().min(20).max(600).nullable(),
        equipment: z.array(z.enum(SWIM_EQUIPMENT)),
        notes: z.string().max(160).nullable(),
      }),
    )
    .min(1)
    .max(8),
});

const swimAiJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['template_id', 'title', 'target_rpe', 'rationale_es', 'blocks'],
  properties: {
    template_id: { type: 'string' },
    title: { type: 'string' },
    target_rpe: { type: 'integer', minimum: 1, maximum: 10 },
    rationale_es: { type: 'string' },
    blocks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['block', 'reps', 'distance_m', 'stroke', 'rest_s', 'send_off_s', 'equipment', 'notes'],
        properties: {
          block: { type: 'string', enum: ['calentamiento', 'tecnica', 'principal', 'afloje'] },
          reps: { type: 'integer', minimum: 1, maximum: 40 },
          distance_m: { type: 'integer', minimum: 25, maximum: 1500 },
          stroke: {
            type: 'string',
            enum: ['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'],
          },
          rest_s: { type: ['integer', 'null'] },
          send_off_s: { type: ['integer', 'null'] },
          equipment: { type: 'array', items: { type: 'string', enum: [...SWIM_EQUIPMENT] } },
          notes: { type: ['string', 'null'] },
        },
      },
    },
  },
};

const gymAiOutput = z.object({
  template_id: z.string(),
  title: z.string().min(1).max(80),
  target_rpe: z.number().int().min(1).max(10),
  rationale_es: z.string().min(1).max(280),
  exercises: z
    .array(
      z.object({
        exercise_id: z.string(),
        sets: z.number().int().min(1).max(6),
        reps: z.number().int().min(1).max(60),
        rir: z.number().int().min(0).max(6),
        rest_s: z.number().int().min(15).max(240),
        notes: z.string().max(160).nullable(),
      }),
    )
    .min(1)
    .max(8),
});

const gymAiJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['template_id', 'title', 'target_rpe', 'rationale_es', 'exercises'],
  properties: {
    template_id: { type: 'string' },
    title: { type: 'string' },
    target_rpe: { type: 'integer', minimum: 1, maximum: 10 },
    rationale_es: { type: 'string' },
    exercises: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['exercise_id', 'sets', 'reps', 'rir', 'rest_s', 'notes'],
        properties: {
          exercise_id: { type: 'string' },
          sets: { type: 'integer', minimum: 1, maximum: 6 },
          reps: { type: 'integer', minimum: 1, maximum: 60 },
          rir: { type: 'integer', minimum: 0, maximum: 6 },
          rest_s: { type: 'integer', minimum: 15, maximum: 240 },
          notes: { type: ['string', 'null'] },
        },
      },
    },
  },
};

const SYSTEM_SWIM = `Eres un entrenador de natación en alberca. Seleccionas y ajustas una sesión de la lista de plantillas válidas respetando TODAS las restricciones del usuario.
Responde SOLO con JSON válido según el esquema.
Reglas:
- "template_id" debe ser uno de los ids en "templates".
- Toda "distance_m" debe ser múltiplo exacto de "pool_length_m".
- Si "ritmos_100m_s" no es null, "send_off_s" de cada bloque = redondeo de distance_m/100 × ritmo de su zona + rest_s (calentamiento y afloje: "tecnica"; técnica: "tecnica"; principal aeróbico: "aerobico"; principal de umbral: "umbral"). Si es null, send_off_s puede ser null.
- Nunca incluyas "paletas" si "sin_paletas" está en "constraints".
- Nunca uses "mariposa" si "sin_mariposa" está en "constraints".
- Nunca uses "pull" si "pull_limitado" está en "constraints".
- Nunca uses "pecho" si "sin_pecho_patada_fuerte" está en "constraints".
- "target_rpe" debe ser <= "rpe_max".
- La suma de reps * distance_m no debe exceder "volumen_max_m".
- "rationale_es" explica brevemente (1-2 frases en español) por qué se eligió esta sesión según sueño, cansancio, dolor o cuánto ha entrenado. Háblale de tú, como a alguien sin conocimientos técnicos: nada de RPE, RIR, ACWR, strain, monotonía, Hooper, VFC, CSS, carga aguda o crónica, ni sus números. Bien: "Esta semana entrenaste más de lo habitual; hoy conviene algo suave de técnica."
- "entrenos_de_ayer" son los únicos entrenos de ayer. No afirmes que entrenó algo que no esté en los datos.`;

/** Una nota de la IA que propone un peso («usa 20 kg»): el peso lo calcula la app. */
const NAMES_WEIGHT = /\d\s*(kgs?|kilos?|kilogramos?|lbs?|libras?)\b/i;

const gymSystem = (
  swims: boolean,
) => `Eres un preparador físico${swims ? ' para nadadores' : ''}. Seleccionas y ajustas una rutina de ejercicios en seco o gimnasio usando ÚNICAMENTE ejercicios de la lista "allowed_exercises".
Responde SOLO con JSON válido según el esquema.
Reglas:
- "template_id" debe ser uno de los ids en "templates".
- Cada "exercise_id" debe existir exactamente en "allowed_exercises". Nunca inventes IDs.
- "target_rpe" debe ser <= "rpe_max".
- Si "descarga" o alguno de ${GENTLE_CODES.map((c) => `"${c}"`).join(', ')} está en "constraints", usa "rir" >= 3.
- "rationale_es" explica brevemente (1-2 frases en español) por qué se eligió esta sesión según sueño, cansancio, dolor o cuánto ha entrenado. Háblale de tú, como a alguien sin conocimientos técnicos: nada de RPE, RIR, ACWR, strain, monotonía, Hooper, VFC, CSS, carga aguda o crónica, ni sus números. Bien: "Esta semana entrenaste más de lo habitual; hoy conviene algo suave de técnica."
- "entrenos_de_ayer" son los únicos entrenos de ayer. No afirmes que entrenó algo que no esté en los datos.
- Si viene "weekly_effective_sets" (series efectivas por músculo en 7 días), prioriza grupos con < 10 y evita sumar a grupos con >= 20.
- Si viene "light_upper_body_for_tomorrow_swim", mañana nada: máximo dos ejercicios de pecho o espalda, con 2 series y "rir" >= 3; el resto, piernas y core.
- La app agrega el calentamiento y el cardio; no los incluyas.
- La app calcula el peso de cada ejercicio; no menciones kilos ni libras en "notes".`;

export type SuggestionContext = {
  date: string;
  pool_length_m: number;
  goal: string;
  has_checkin: boolean;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  /** Sin contar lo entrenado hoy: para mostrar la rutina que ya se hizo. */
  constraints_before_today: DerivedConstraints;
  /** `kind` de los entrenos de ayer. */
  yesterday_kinds: string[];
  catalog: CatalogExercise[];
  /** Perfil de entrenamiento configurado (con al menos una actividad); null = comportamiento clásico. */
  training: TrainingProfile | null;
  today_plan: DayPlanEntry | null;
  tomorrow_plan: DayPlanEntry | null;
  /** Últimas series por ejercicio (del último entreno donde apareció, ventana de 56 días). */
  gym_history: Map<string, LoggedSet[]>;
  /** Sesiones por ejercicio, de la más reciente a la más antigua. */
  gym_sessions?: Map<string, GymSession[]>;
  /** Intervalos de cardio de los últimos 56 días, del entreno más reciente al más antiguo. */
  cardio_history?: CardioSession[];
  /** Caminatas de los últimos 28 días, de la más antigua a la más reciente. */
  walk_history: { duration_min: number; rpe: number | null }[];
  last_swim: { distance_m: number; rpe: number | null; target_rpe: number } | null;
  /** Ajuste por la semana del plan; aparte de `constraints`, que son avisos de salud. */
  plan_dose?: PlanDose | null;
  /** Ritmo CSS efectivo (s por 100 m): prueba 400/200 reciente o CSS pasiva si la prueba tiene >6 semanas. */
  css_pace_100_s?: number | null;
  /** Series efectivas (RIR ≤ 4) por grupo muscular normalizado en los últimos 7 días. */
  weekly_sets_by_muscle?: Record<string, number>;
  /** Qué sugerir en automático sin semana configurada. */
  auto_base: AutoKind;
  /** Con pocos entrenos de pesas recientes no se sugieren ejercicios de experto. */
  beginner?: boolean;
  /** Para estimar el peso inicial de un ejercicio sin progresión. */
  sex: 'M' | 'F' | null;
  body_kg: number | null;
  /** Última sesión de cada ejercicio, sin límite de antigüedad. */
  lifts: LiftLog[];
};

export type StoredSuggestionPayload = {
  id: string;
  for_date: string;
  accepted: number | null;
  source: 'ai' | 'deterministic';
  ai_run_id: string | null;
  created_at: string;
  workout: SuggestedWorkout;
  /** Minutos y lugar con los que se pidió. */
  duration_min?: number;
  place?: GymPlace;
  /** Combinación que pidió la persona; sin ella manda el plan del día. */
  combine_requested?: Combine | 'ninguno';
  requested?: { mode: SuggestPrefs['mode']; activity?: SportActivity; focus?: SuggestPrefs['focus'] };
  /** El estado cambió después de aceptarla; trae lo que hoy no conviene, si algo. */
  state_change?: UnsafeItems;
};

async function userTz(db: D1Database, userId: string): Promise<string> {
  const u = await db.prepare('SELECT tz FROM users WHERE id = ?').bind(userId).first<{ tz: string }>();
  return u?.tz ?? DEFAULT_TZ;
}

export async function userToday(db: D1Database, userId: string): Promise<string> {
  return localDate(new Date().toISOString(), await userTz(db, userId));
}

export async function loadSuggestionContext(db: D1Database, userId: string, date: string): Promise<SuggestionContext> {
  const q = scoped(db, userId);
  const yesterday = addDays(date, -1);
  const weekAgo = addDays(date, -7);
  const threeDaysAgo = addDays(date, -3);

  const [batchRes, catalogHits, loaded, cssHistory, starting] = await Promise.all([
    db.batch([
      q.stmt(
        'SELECT pool_length_m, goal, sex, movement_profile, birth_date, conditions FROM profiles WHERE user_id = :uid',
      ),
      q.stmt(
        `SELECT local_date, sleep_h, sleep_quality, fatigue, stress, soreness, hooper, pain_regions,
                resting_hr, hrv_ms, mood, bed_time, sleep_stages
           FROM wellness
          WHERE user_id = :uid AND local_date BETWEEN ? AND ? AND deleted_at IS NULL
          ORDER BY local_date ASC`,
        addDays(date, -28),
        date,
      ),
      q.stmt(
        `SELECT id, local_date, kind, activity, duration_min, distance_m, rpe, load_srpe, recovery_h, aerobic_te, hr_zones, stroke
           FROM workouts
          WHERE user_id = :uid AND local_date BETWEEN ? AND ? AND deleted_at IS NULL
          ORDER BY local_date, started_at, id`,
        addDays(date, -28),
        date,
      ),
      q.stmt(
        `SELECT w.local_date, gs.exercise_id, e.muscle_groups, gs.rir
           FROM gym_sets gs
           JOIN workouts w ON w.id = gs.workout_id
           JOIN exercises e ON e.id = gs.exercise_id
          WHERE gs.user_id = :uid AND w.user_id = :uid
            AND gs.deleted_at IS NULL AND w.deleted_at IS NULL AND (gs.block IS NULL OR gs.block = 'principal')
            AND w.local_date BETWEEN ? AND ?`,
        weekAgo,
        yesterday,
      ),
      q.stmt(
        `SELECT ss.workout_id, w.local_date, ss.reps, ss.distance_m, ss.stroke, ss.equipment
           FROM swim_sets ss
           JOIN workouts w ON w.id = ss.workout_id
          WHERE ss.user_id = :uid AND w.user_id = :uid
            AND ss.deleted_at IS NULL AND w.deleted_at IS NULL
            AND w.local_date BETWEEN ? AND ?`,
        weekAgo,
        yesterday,
      ),
      q.stmt(
        `SELECT m.local_date, COALESCE(SUM(mi.kcal), 0) AS intake_kcal, COALESCE(SUM(mi.protein_g), 0) AS intake_protein_g
           FROM meal_items mi
           JOIN meals m ON m.id = mi.meal_id
          WHERE mi.user_id = :uid AND m.user_id = :uid
            AND mi.deleted_at IS NULL AND m.deleted_at IS NULL
            AND m.local_date BETWEEN ? AND ?
            AND ${DAY_COMPLETE_SQL}
          GROUP BY m.local_date`,
        threeDaysAgo,
        yesterday,
      ),
      q.stmt(
        `SELECT local_date, kcal, protein_g, basis
           FROM daily_targets
          WHERE user_id = :uid AND local_date BETWEEN ? AND ?`,
        threeDaysAgo,
        yesterday,
      ),
      // Siempre al final: los resultados anteriores se leen por posición.
      q.stmt(
        `SELECT gs.workout_id, gs.exercise_id, gs.duration_s, gs.rounds, w.duration_min, w.rpe
           FROM gym_sets gs
           JOIN workouts w ON w.id = gs.workout_id
          WHERE gs.user_id = :uid AND w.user_id = :uid
            AND gs.deleted_at IS NULL AND w.deleted_at IS NULL AND gs.block = 'cardio'
            AND w.local_date >= ? AND w.local_date < ?
          ORDER BY w.local_date DESC, w.started_at DESC, w.id DESC, gs.ord ASC`,
        addDays(date, -56),
        date,
      ),
    ]),
    // Los ejercicios propios no entran: su nombre es texto libre y no se sabe si son seguros con dolor o cansancio.
    searchExercises(db, userId, '').then((list) => list.filter((e) => e.owner === 'global')),
    loadTrainingProfile(db, userId),
    loadCssHistory(db, userId, 1),
    loadStartingData(db, userId, date),
  ]);

  const profile =
    (batchRes[0].results[0] as
      | {
          pool_length_m: number | null;
          goal: string | null;
          sex: 'M' | 'F' | null;
          movement_profile: string | null;
          birth_date: string | null;
          conditions: string | null;
        }
      | undefined) ?? null;
  type WellnessRow = {
    local_date: string;
    sleep_h: number | null;
    sleep_quality: number | null;
    fatigue: number | null;
    stress: number | null;
    soreness: number | null;
    hooper: number | null;
    pain_regions: string | null;
    resting_hr: number | null;
    hrv_ms: number | null;
    bed_time: string | null;
    sleep_stages: string | null;
  };
  const wellnessRows = batchRes[1].results as WellnessRow[];
  const wellness = wellnessRows.find((r) => r.local_date === date) ?? null;
  // El reloj puede crear el día sin que la persona haya dicho cómo sigue su dolor.
  const withPain = withCarriedPain(wellness, wellnessRows, date);
  const workouts28d = batchRes[2].results as (WorkoutHistoryRow & { id?: string; activity?: string | null })[];
  const gymSets7dRows = batchRes[3].results as {
    local_date: string;
    exercise_id: string;
    muscle_groups: string;
    rir: number | null;
  }[];
  const swimSets7dRows = batchRes[4].results as {
    workout_id: string;
    local_date: string;
    reps: number;
    distance_m: number;
    stroke: string | null;
    equipment: string | null;
  }[];
  const intake3dRows = batchRes[5].results as { local_date: string; intake_kcal: number; intake_protein_g: number }[];
  const target3dRows = batchRes[6].results as {
    local_date: string;
    kcal: number | null;
    protein_g: number | null;
    basis: string | null;
  }[];

  const priorWellness = wellnessRows.filter((r) => r.local_date < date);
  const hrvRangeRaw = personalRange(priorWellness.map((r) => r.hrv_ms));
  const rhrRangeRaw = personalRange(priorWellness.map((r) => r.resting_hr));
  const sleepRangeRaw = personalRange(priorWellness.map((r) => r.sleep_h));
  const hrvRange = hrvRangeRaw ? { lo: hrvRangeRaw.low, hi: hrvRangeRaw.high } : null;
  const rhrRange = rhrRangeRaw ? { lo: rhrRangeRaw.low, hi: rhrRangeRaw.high } : null;
  const sleepRange = sleepRangeRaw ? { lo: sleepRangeRaw.low, hi: sleepRangeRaw.high } : null;

  const parsedWellnessStages = wellnessRows.map((r) => ({
    row: r,
    stages: parseSleepStages(r.sleep_stages),
  }));
  const sleepScores = scoreAll(
    parsedWellnessStages.map(({ row: r, stages }) => ({
      date: r.local_date,
      sleep_h: r.sleep_h,
      bed_time: r.bed_time,
      stages,
    })),
  );
  const latestSleepScore = sleepScores[date]?.score ?? null;

  const sleepFrom = addDays(date, -6);
  const sleepHistory7d: SleepHistoryEntry[] = parsedWellnessStages
    .filter(({ row }) => row.local_date >= sleepFrom && row.local_date <= date)
    .map(({ row, stages }) => {
      const totals = stages.length > 0 ? stageTotals(stages) : null;
      return {
        local_date: row.local_date,
        sleep_h: row.sleep_h,
        deep_min: totals ? totals.stages.deep.min : null,
        rem_min: totals ? totals.stages.rem.min : null,
      };
    });

  const priorWorkouts = workouts28d
    .filter((w) => w.local_date < date)
    .sort((a, b) => (a.local_date < b.local_date ? 1 : a.local_date > b.local_date ? -1 : 0));
  const lastW = priorWorkouts[0] ?? null;
  let recoveryH: number | null = null;
  let lastAerobicTe: number | null = null;
  if (lastW) {
    const daysAgo = Math.round(
      (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${lastW.local_date}T00:00:00Z`)) / 86_400_000,
    );
    if (daysAgo === 1) {
      recoveryH = lastW.recovery_h ?? null;
      lastAerobicTe = lastW.aerobic_te ?? null;
    } else if (daysAgo === 2 && lastW.recovery_h != null && lastW.recovery_h > 24) {
      recoveryH = lastW.recovery_h - 24;
    }
  }

  const yesterdayGymMuscles: string[] = [];
  const shoulderGymSets: ShoulderGymEntry[] = [];
  const effectiveSetEntries: EffectiveSetEntry[] = [];
  for (const r of gymSets7dRows) {
    if (isMobility(r.exercise_id)) continue; // estirar no es carga de fuerza
    try {
      const parsed = JSON.parse(r.muscle_groups);
      if (Array.isArray(parsed)) {
        const muscles = parsed.filter((m): m is string => typeof m === 'string');
        if (r.local_date === yesterday) {
          for (const m of muscles) yesterdayGymMuscles.push(m);
        }
        if (muscles.length > 0) {
          shoulderGymSets.push({ local_date: r.local_date, sets: 1, muscle_groups: muscles, rir: r.rir });
          effectiveSetEntries.push({ muscle_groups: muscles, sets: 1, rir: r.rir });
        }
      }
    } catch {
      // ignora JSON malformado en ejercicios personales
    }
  }

  const swimWorkoutIdsWithSets = new Set<string>();
  const shoulderSwims: ShoulderSwimEntry[] = [];
  for (const ss of swimSets7dRows) {
    swimWorkoutIdsWithSets.add(ss.workout_id);
    const dist = (ss.reps ?? 0) * (ss.distance_m ?? 0);
    if (dist > 0) {
      shoulderSwims.push({
        local_date: ss.local_date,
        distance_m: dist,
        stroke: ss.stroke,
        equipment: ss.equipment,
      });
    }
  }
  for (const w of workouts28d) {
    if (w.kind !== 'swim' || w.local_date < weekAgo || w.local_date > yesterday) continue;
    if (w.id && swimWorkoutIdsWithSets.has(w.id)) continue;
    if (w.distance_m != null && w.distance_m > 0) {
      shoulderSwims.push({
        local_date: w.local_date,
        distance_m: w.distance_m,
        stroke: w.stroke ?? 'crol',
      });
    }
  }

  const targetByDate = new Map(target3dRows.map((t) => [t.local_date, t]));
  const energyBalance3d: EnergyBalanceDay[] = [];
  for (const row of intake3dRows) {
    const t = targetByDate.get(row.local_date);
    if (!t || t.kcal == null || t.kcal <= 0 || row.intake_kcal <= 0) continue;
    energyBalance3d.push({
      local_date: row.local_date,
      intake_kcal: row.intake_kcal,
      target_kcal:
        t.kcal -
        carbReloadKcal(t.basis) -
        (workouts28d.some((x) => x.local_date === t.local_date) ? 0 : plannedKcal(t.basis)),
      intake_protein_g: row.intake_protein_g,
      target_protein_g: t.protein_g,
    });
  }

  const catalog: CatalogExercise[] = catalogHits.map((x) => ({
    id: x.id,
    name: x.name,
    muscle_groups: x.muscle_groups,
    place: x.place,
    images: x.images,
  }));

  const { readiness, constraints } = deriveReadinessAndConstraints({
    date,
    wellness: withPain,
    workouts28d,
    yesterdayGymMuscles,
    hrv_ms: wellness?.hrv_ms ?? null,
    resting_hr: wellness?.resting_hr ?? null,
    hrv_range: hrvRange,
    rhr_range: rhrRange,
    sleep_score: latestSleepScore,
    recovery_h: recoveryH,
    last_aerobic_te: lastAerobicTe,
    sleepHistory7d,
    sleep_range: sleepRange,
    energyBalance3d,
    shoulderEntries:
      shoulderSwims.length > 0 || shoulderGymSets.length > 0
        ? { swims: shoulderSwims, gymSets: shoulderGymSets }
        : null,
  });

  // Semanas naturales completas (lunes a domingo): la descarga dura toda la semana en curso.
  const monday = mondayOf(date);
  const loadRows = await scoped(db, userId).all<{ local_date: string; load_srpe: number }>(
    `SELECT local_date, load_srpe FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND load_srpe IS NOT NULL AND local_date >= ? AND local_date < ?`,
    addDays(monday, -49),
    monday,
  );
  const weeklyLoads = Array.from({ length: 7 }, (_, i) => {
    const from = addDays(monday, (i - 7) * 7),
      to = addDays(from, 7);
    return loadRows.filter((r) => r.local_date >= from && r.local_date < to).reduce((a, r) => a + r.load_srpe, 0);
  });
  if (needsDeload(weeklyLoads)) {
    constraints.codes.push('descarga');
    constraints.labels_es.push('Semana de descarga: 3 semanas seguidas de carga alta');
    constraints.volume_factor = Math.min(constraints.volume_factor, 0.6);
    constraints.rpe_max = Math.min(constraints.rpe_max, 6);
  }

  // Calibración cerrada: cómo se sintieron las sesiones sugeridas frente a su RPE objetivo (y qué se acepta).
  const feedback = await loadSuggestionFeedback(db, userId, date);
  const adj = rpeAdjustment(rpeBias(feedback.pairs));
  if (adj.rpeDelta < 0) {
    constraints.rpe_max = Math.max(3, constraints.rpe_max + adj.rpeDelta);
    constraints.volume_factor = Math.min(constraints.volume_factor, adj.volumeFactor);
    constraints.labels_es.push('Tus últimas sesiones se sintieron más duras de lo planeado');
  }
  if (adj.note) constraints.biofeedback_notes.push(adj.note);
  const accNote = acceptanceNote(feedback.decisions);
  if (accNote) constraints.biofeedback_notes.push(accNote);

  const beforeToday = withProfileCare(constraints, {
    conditions: parseConditions(profile?.conditions),
    age: ageFromBirthDate(profile?.birth_date, date),
  });

  const plans = await scoped(db, userId).all<PlanRow>(
    'SELECT id, name, goal, start_date, weeks, days_per_week, status, program, program_days, deleted_at FROM plans WHERE user_id = :uid',
  );

  // CSS efectiva: prueba formal si es reciente; si tiene >6 semanas (o no existe), CSS pasiva de series principales.
  const latestCss = cssHistory[0] ?? null;
  const cssRef = latestCss ? { local_date: latestCss.local_date, css_pace_100_s: latestCss.css_pace_100_s } : null;
  let effectiveCss: number | null = latestCss?.css_pace_100_s ?? null;
  if (isCssTestStale(cssRef, date)) {
    const swimSessions = await loadSwimAnalyticsSessions(db, userId, date);
    effectiveCss = estimatePassiveCss(swimSessions, cssRef, date).effective_css_100_s;
  }

  const training = loaded && loaded.activities.length > 0 ? loaded : null;
  const active = activePlan(plans, date);
  // La semana del plan empieza cualquier día: 6 días a cada lado de hoy y de mañana la cubren entera.
  const planWorkouts =
    training && active && !active.program
      ? await scoped(db, userId).all<{ id: string; local_date: string; activity: string | null; rpe: number | null }>(
          'SELECT id, local_date, activity, rpe FROM workouts WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?',
          addDays(date, -6),
          addDays(date, 7),
        )
      : [];
  const history = training ? await loadTrainingHistory(db, userId, date, training) : null;

  return {
    date,
    pool_length_m: profile?.pool_length_m === 50 ? 50 : 25,
    css_pace_100_s: effectiveCss,
    weekly_sets_by_muscle: weeklyEffectiveSetsByMuscle(effectiveSetEntries),
    beginner: isBeginner(workouts28d),
    sex: profile?.sex ?? null,
    body_kg: starting.bodyKg,
    lifts: starting.lifts,
    goal: profile?.goal ?? 'mantener',
    auto_base: defaultAutoKind({
      movement: isMovementProfile(profile?.movement_profile) ? profile.movement_profile : null,
      goal: profile?.goal ?? null,
      swims: workouts28d.some((w) => w.kind === 'swim'),
      lifts: workouts28d.some((w) => w.kind === 'gym'),
      others: workouts28d.some((w) => w.kind === 'other'),
    }),
    has_checkin: hasCheckinData(wellness),
    readiness,
    constraints: withTodayTraining(beforeToday, workouts28d, date),
    constraints_before_today: beforeToday,
    yesterday_kinds: workouts28d.filter((w) => w.local_date === yesterday).map((w) => w.kind),
    catalog,
    training,
    today_plan: training ? weekEntry(plans, training, date, planWorkouts) : null,
    tomorrow_plan: training ? weekEntry(plans, training, addDays(date, 1), planWorkouts) : null,
    gym_history: new Map(
      [...starting.sessions].filter(([, l]) => l[0]!.date >= addDays(date, -56)).map(([id, l]) => [id, l[0]!.sets]),
    ),
    gym_sessions: starting.sessions,
    cardio_history: groupCardioSessions(
      batchRes[batchRes.length - 1].results as Parameters<typeof groupCardioSessions>[0],
    ),
    // Sin semana configurada también se camina: ahí sale de los mismos entrenos de 28 días.
    walk_history:
      history?.walks ??
      workouts28d
        .filter((w) => w.activity === 'caminata' && w.local_date < date)
        .map((w) => ({ duration_min: Number(w.duration_min ?? 30), rpe: w.rpe ?? null })),
    last_swim: history?.lastSwim ?? null,
    plan_dose: planDose(active, date),
  };
}

/** Último peso corporal y sesiones de cada ejercicio de pesas (la última y las de 120 días), con o sin perfil de entrenamiento. */
async function loadStartingData(
  db: D1Database,
  userId: string,
  date: string,
): Promise<{ bodyKg: number | null; lifts: LiftLog[]; sessions: Map<string, GymSession[]> }> {
  const q = scoped(db, userId);
  const [bodyRes, setsRes] = await db.batch([
    q.stmt(
      `SELECT weight_kg FROM body_metrics
        WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date <= ?
        ORDER BY local_date DESC, updated_at DESC LIMIT 1`,
      date,
    ),
    q.stmt(
      `SELECT exercise_id, workout_id, local_date AS date, reps, weight_kg, rir FROM (
         SELECT gs.exercise_id, gs.workout_id, w.started_at, w.local_date, gs.reps, gs.weight_kg, gs.rir, gs.ord,
                DENSE_RANK() OVER (PARTITION BY gs.exercise_id ORDER BY w.local_date DESC, w.started_at DESC, w.id DESC) AS n
           FROM gym_sets gs
           JOIN workouts w ON w.id = gs.workout_id
          WHERE gs.user_id = :uid AND w.user_id = :uid
            AND gs.deleted_at IS NULL AND w.deleted_at IS NULL AND (gs.block IS NULL OR gs.block = 'principal')
            AND gs.reps > 0 AND w.local_date < ?)
        WHERE n = 1 OR (n <= 24 AND local_date >= ?)
        ORDER BY local_date DESC, started_at DESC, workout_id DESC, ord`,
      date,
      addDays(date, -120),
    ),
  ]);
  const sessions = groupGymSessions(setsRes.results as GymSetRow[]);
  return {
    bodyKg: (bodyRes.results[0] as { weight_kg: number } | undefined)?.weight_kg ?? null,
    lifts: [...sessions].map(([exercise_id, l]) => ({ exercise_id, ...l[0]! })),
    sessions,
  };
}

const startingContext = (
  ctx: SuggestionContext,
  constraints: DerivedConstraints,
  gear?: ResolvedGear,
): StartingContext => ({
  date: ctx.date,
  lifts: ctx.lifts,
  bodyKg: ctx.body_kg,
  sex: ctx.sex,
  beginner: ctx.beginner ?? true,
  reduce: startingReductions(constraints, ctx.readiness),
  ...(gear ? { gear } : {}),
});

/** Lo que se puede hacer en casa. `keepIds`: ejercicios de una rutina ya armada. */
const homeCatalogOf = (
  ctx: SuggestionContext,
  gear: ResolvedGear,
  constraints: DerivedConstraints,
  keepIds?: Iterable<string>,
) =>
  homeCatalog(
    ctx.catalog,
    { gear, starting: startingContext(ctx, constraints), goal: toGoal(ctx.goal), minRir: minRirFor(constraints) },
    keepIds,
  );

async function loadTrainingHistory(db: D1Database, userId: string, date: string, training: TrainingProfile) {
  const q = scoped(db, userId);
  const [walksRes, swimsRes] = await db.batch([
    q.stmt(
      `SELECT duration_min, rpe
         FROM workouts
        WHERE user_id = :uid AND activity = 'caminata' AND deleted_at IS NULL
          AND local_date >= ? AND local_date < ?
        ORDER BY local_date, started_at, id`,
      addDays(date, -28),
      date,
    ),
    q.stmt(
      `SELECT local_date, distance_m, rpe
         FROM workouts
        WHERE user_id = :uid AND kind = 'swim' AND deleted_at IS NULL AND local_date < ?
        ORDER BY local_date DESC, started_at DESC, id DESC LIMIT 10`,
      date,
    ),
  ]);

  const walks = walksRes.results as { duration_min: number; rpe: number | null }[];
  const swims = swimsRes.results as { local_date: string; distance_m: number | null; rpe: number | null }[];

  // Última natación sin entrenador (ignoramos días marcados con entrenador o sugerencia 'coach').
  const candidateSwims = swims.filter((swim) => {
    if (swim.distance_m == null || swim.distance_m <= 0) return false;
    const planThatDay = planForDate(training, swim.local_date);
    return !(planThatDay.activity === 'natacion' && planThatDay.coach);
  });
  const swimDates = [...new Set(candidateSwims.map((s) => s.local_date))];
  const latestSugByDate = new Map<string, string>();
  if (swimDates.length > 0) {
    const placeholders = swimDates.map(() => '?').join(', ');
    const sugRows = await q.all<{ for_date: string; output: string }>(
      `SELECT for_date, output FROM suggestions
        WHERE user_id = :uid AND kind = 'suggest_workout' AND for_date IN (${placeholders})
        ORDER BY created_at DESC`,
      ...swimDates,
    );
    for (const row of sugRows) {
      if (!latestSugByDate.has(row.for_date)) latestSugByDate.set(row.for_date, row.output);
    }
  }

  let lastSwim: SuggestionContext['last_swim'] = null;
  for (const swim of candidateSwims) {
    let target_rpe = 6;
    let wasCoach = false;
    const sugOutput = latestSugByDate.get(swim.local_date);
    if (sugOutput) {
      try {
        const w = (JSON.parse(sugOutput) as { workout?: SuggestedWorkout }).workout;
        if (w?.kind === 'coach') wasCoach = true;
        else if (w?.kind === 'swim' && Number.isFinite(w.target_rpe)) target_rpe = w.target_rpe;
      } catch {
        // salida guardada ilegible: se usa el objetivo por defecto
      }
    }
    if (wasCoach) continue;
    lastSwim = { distance_m: swim.distance_m!, rpe: swim.rpe, target_rpe };
    break;
  }

  return { walks: walks.map((w) => ({ duration_min: w.duration_min, rpe: w.rpe })), lastSwim };
}

function parseStoredSuggestion(row: {
  id: string;
  for_date: string;
  output: string;
  accepted: number | null;
  created_at: string;
}): StoredSuggestionPayload | null {
  try {
    const parsed = JSON.parse(row.output) as {
      source?: 'ai' | 'deterministic';
      ai_run_id?: string | null;
      workout?: SuggestedWorkout;
    };
    if (!parsed?.workout) return null;
    return {
      id: row.id,
      for_date: row.for_date,
      accepted: row.accepted ?? null,
      source: parsed.source === 'ai' ? 'ai' : 'deterministic',
      ai_run_id: parsed.ai_run_id ?? null,
      created_at: row.created_at,
      workout: parsed.workout,
    };
  } catch {
    return null;
  }
}

type TargetKind = 'swim' | 'gym' | 'casa' | 'walk' | 'sport' | 'rest';

const KIND_BY_ACTIVITY: Record<DayActivity, TargetKind> = {
  natacion: 'swim',
  gimnasio: 'gym',
  casa: 'casa',
  caminata: 'walk',
  carrera: 'sport',
  bici: 'sport',
  futbol: 'sport',
  descanso: 'rest',
};

const ACTIVITY_BY_MODE: Partial<Record<TargetKind, Activity>> = {
  swim: 'natacion',
  gym: 'gimnasio',
  casa: 'casa',
  walk: 'caminata',
};

function toGoal(goal: string): Goal {
  return goal in GOAL_RANGES ? (goal as Goal) : 'mantener';
}

/** Series efectivas semanales por músculo a partir de las cuales se considera volumen máximo recuperable. */
export const WEEKLY_SETS_MRV = 20;

/**
 * Selecciona hasta `limit` ejercicios permitidos para el prompt de la IA sin sesgo alfabético:
 * 1) incluye todos los ejercicios presentes en las plantillas candidatas (`gymOptions`),
 * 2) prioriza ejercicios con historial reciente del usuario,
 * 3) rellena el cupo restante con muestreo balanceado por grupo muscular y lugar.
 */
export function selectAllowedExercisesForPrompt(
  allowedExercises: CatalogExercise[],
  gymOptions: { resolved: { gym_exercises?: { exercise_id: string }[] } }[],
  historyIds: Iterable<string>,
  limit = 45,
  weeklySets?: Record<string, number>,
): CatalogExercise[] {
  const allowedById = new Map(allowedExercises.map((e) => [e.id, e]));
  const selected: CatalogExercise[] = [];
  const picked = new Set<string>();
  const muscleCount = new Map<string, number>();
  const placeCount = new Map<string, number>();

  const primaryMuscle = (e: CatalogExercise) => (e.muscle_groups[0] ?? 'general').toLowerCase();
  const placeKey = (e: CatalogExercise) => (e.place ?? 'otro').toLowerCase();
  const add = (e: CatalogExercise) => {
    if (picked.has(e.id)) return;
    picked.add(e.id);
    selected.push(e);
    const m = primaryMuscle(e);
    const p = placeKey(e);
    muscleCount.set(m, (muscleCount.get(m) ?? 0) + 1);
    placeCount.set(p, (placeCount.get(p) ?? 0) + 1);
  };

  for (const opt of gymOptions) {
    for (const ex of opt.resolved.gym_exercises ?? []) {
      const cat = allowedById.get(ex.exercise_id);
      if (cat) add(cat);
    }
  }

  for (const id of historyIds) {
    if (selected.length >= limit) break;
    const cat = allowedById.get(id);
    if (cat) add(cat);
  }

  if (selected.length < limit) {
    type Bucket = { muscle: string; place: string; items: CatalogExercise[]; idx: number };
    const bucketMap = new Map<string, Bucket>();
    for (const e of allowedExercises) {
      if (picked.has(e.id)) continue;
      const muscle = primaryMuscle(e);
      const place = placeKey(e);
      const key = `${muscle}|${place}`;
      let b = bucketMap.get(key);
      if (!b) {
        b = { muscle, place, items: [], idx: 0 };
        bucketMap.set(key, b);
      }
      b.items.push(e);
    }
    const buckets = [...bucketMap.values()];
    // Series efectivas de la semana: primero músculos poco trabajados; los que ya pasan de 20 (MRV) al final.
    const weekly = (muscle: string) => weeklySets?.[foldMuscle(muscle)] ?? 0;
    const over = (muscle: string) => (weekly(muscle) >= WEEKLY_SETS_MRV ? 1 : 0);
    while (selected.length < limit && buckets.length > 0) {
      let bestIdx = 0;
      let bestO = over(buckets[0].muscle);
      let bestM = muscleCount.get(buckets[0].muscle) ?? 0;
      let bestW = weekly(buckets[0].muscle);
      let bestP = placeCount.get(buckets[0].place) ?? 0;
      for (let i = 1; i < buckets.length; i++) {
        const o = over(buckets[i].muscle);
        const m = muscleCount.get(buckets[i].muscle) ?? 0;
        const w = weekly(buckets[i].muscle);
        const p = placeCount.get(buckets[i].place) ?? 0;
        if (o < bestO || (o === bestO && (m < bestM || (m === bestM && (w < bestW || (w === bestW && p < bestP)))))) {
          bestIdx = i;
          bestO = o;
          bestM = m;
          bestW = w;
          bestP = p;
        }
      }
      const chosen = buckets[bestIdx];
      add(chosen.items[chosen.idx++]);
      if (chosen.idx >= chosen.items.length) buckets.splice(bestIdx, 1);
    }
  }

  return selected;
}

/** Sobrescribe la prescripción de cada ejercicio con la progresión según objetivo e historial. */
type StoredInput = Partial<DayState> & {
  plan_key?: unknown;
  /** Actividad que tocaba al armarla; falta en las guardadas antes de este dato. */
  today_activity?: unknown;
  prefs?: {
    mode?: string;
    activity?: SportActivity;
    focus?: SuggestPrefs['focus'];
    duration_min?: unknown;
    place?: GymPlace;
    combine?: unknown;
  } & Record<string, unknown>;
};
/** Con qué se armó una sugerencia guardada; vacío si no se puede leer. */
function readInput(input: string | undefined): StoredInput {
  try {
    const v: unknown = JSON.parse(input ?? '{}');
    return v && typeof v === 'object' ? (v as StoredInput) : {};
  } catch {
    return {};
  }
}

/** Lo que la persona pidió, para mostrarlo y poder pedir lo mismo otra vez. */
function requestedOf(
  prefs: StoredInput['prefs'],
): Pick<StoredSuggestionPayload, 'duration_min' | 'place' | 'combine_requested' | 'requested'> {
  const duration = Number(prefs?.duration_min);
  const combine = prefs?.combine;
  return {
    ...(duration > 0 ? { duration_min: duration } : {}),
    ...(prefs?.place ? { place: prefs.place } : {}),
    ...(combine === 'ninguno' || (COMBINE_OPTIONS as readonly unknown[]).includes(combine)
      ? { combine_requested: combine as Combine | 'ninguno' }
      : {}),
    ...(prefs?.mode
      ? {
          requested: {
            mode: prefs.mode as SuggestPrefs['mode'],
            ...(prefs.activity ? { activity: prefs.activity } : {}),
            ...(prefs.focus ? { focus: prefs.focus } : {}),
          },
        }
      : {}),
  };
}

export async function getTodayWorkoutSuggestion(
  deps: { env: Env; userId: string; provider?: AiProvider; today?: string },
  date: string,
) {
  const db = deps.env.DB;
  const q = scoped(db, deps.userId);
  const [loaded, latest] = await Promise.all([
    loadSuggestionContext(db, deps.userId, date),
    q.first<{
      id: string;
      for_date: string;
      input: string;
      output: string;
      accepted: number | null;
      created_at: string;
    }>(
      `SELECT id, for_date, input, output, accepted, created_at
         FROM suggestions
        WHERE user_id = :uid AND for_date = ? AND kind = 'suggest_workout'
        ORDER BY created_at DESC LIMIT 1`,
      date,
    ),
  ]);
  let suggestion = latest ? parseStoredSuggestion(latest) : null;

  // Si lo entrenado hoy es lo que se sugirió, no cuenta contra esa misma rutina.
  const done =
    suggestion != null &&
    isSuggestionDone(
      suggestion.workout,
      await q.all<{ kind: string; activity: string | null }>(
        'SELECT kind, activity FROM workouts WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL',
        date,
      ),
    );
  const ctx = done ? { ...loaded, constraints: loaded.constraints_before_today } : loaded;

  const input = readInput(latest?.input);
  const now: DayState = { readiness: ctx.readiness, constraints: ctx.constraints };
  const tz = await userTz(db, deps.userId);
  const today = deps.today ?? localDate(new Date().toISOString(), tz);
  // Se abrió días antes para planear: al llegar su día cuenta lo entrenado entre medio.
  const early = latest != null && latest.accepted !== 1 && date === today && localDate(latest.created_at, tz) < date;
  // Se corrigió, quitó o llegó tarde un entreno de pesas anterior: los pesos sugeridos salieron de datos que ya no son.
  const corrected = async () =>
    latest != null &&
    latest.accepted !== 1 &&
    suggestion?.workout.kind === 'gym' &&
    Boolean(
      await q.first(
        `SELECT 1 AS x FROM gym_sets gs JOIN workouts w ON w.id = gs.workout_id
      WHERE gs.user_id = :uid AND w.user_id = :uid AND w.local_date < ?
        AND (gs.synced_at > ? OR (w.deleted_at IS NOT NULL AND w.synced_at > ?)) LIMIT 1`,
        date,
        latest.created_at,
        latest.created_at,
      ),
    );
  // Dolor, mal sueño o carga distintos a los de cuando se armó. En un día pasado o con el entreno hecho ya no importa.
  const moved =
    suggestion != null && (early || stateChanged(input, now) || (await corrected())) && date >= today && !done;

  // El perfil o la semana del plan cambiaron después de la sugerencia y no se aceptó: se rehace.
  const profileChanged =
    Boolean(ctx.training && latest && ctx.training.updated_at > latest.created_at) ||
    (latest != null && String(input.plan_key ?? '') !== (ctx.plan_dose?.key ?? ''));
  // Lo que toca hoy cambió: por ejemplo, otro entreno completó los días del plan. Si ya entrenó, no se le propone más.
  const dayChanged =
    latest != null &&
    latest.accepted !== 1 &&
    date >= today &&
    input.prefs?.mode === 'auto' &&
    ctx.today_plan != null &&
    typeof input.today_activity === 'string' &&
    input.today_activity !== ctx.today_plan.activity &&
    !(await q.first(
      'SELECT 1 AS x FROM workouts WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL LIMIT 1',
      date,
    ));
  // Natación propuesta antes de saber que la persona no nada (cuentas anteriores o perfil sin subir).
  const wrongSwim = Boolean(
    latest &&
    !ctx.training &&
    ctx.auto_base !== 'swim' &&
    suggestion?.workout.kind === 'swim' &&
    input.prefs?.mode === 'auto',
  );
  if (latest && latest.accepted !== 1 && (profileChanged || dayChanged || wrongSwim || moved)) {
    const prev = input.prefs ?? {};
    // Al regenerar por cambio de perfil, siempre recalculamos en modo 'auto' y con los minutos del plan.
    // Sin perfil no hay minutos del plan: se conservan los que la persona pidió. Si solo cambió el estado, se conserva todo.
    const reInput = suggestWorkoutInput.safeParse(
      ctx.training && (profileChanged || dayChanged)
        ? {
            date,
            mode: 'auto',
            focus: prev.focus,
            note: prev.note,
          }
        : { ...prev, date },
    );
    // Lo que la persona acababa de descartar sigue descartado, salvo que haya cambiado el plan.
    const asked = reInput.success ? reInput.data : suggestWorkoutInput.parse({ date });
    const regenerated = await generateWorkoutSuggestion(deps, asked, ctx);
    suggestion = {
      id: regenerated.id,
      for_date: regenerated.for_date,
      accepted: null,
      source: regenerated.source,
      ai_run_id: regenerated.ai_run_id,
      created_at: regenerated.created_at,
      workout: regenerated.workout,
      ...requestedOf({ ...asked, duration_min: asked.duration_min ?? ctx.today_plan?.minutes ?? 45 }),
    };
  } else if (suggestion && latest) {
    // El dolor o la fatiga pudieron anotarse después de armarla: se quitan los saltos, también si ya se aceptó.
    const prev = input.prefs ?? {};
    const duration = Number(prev.duration_min);
    suggestion = { ...suggestion, ...requestedOf(input.prefs) };
    const home = suggestion.workout.activity === 'casa';
    const gear = home ? resolveGear(ctx.training) : undefined;
    const planned = withPlanDose(ctx.constraints, ctx.plan_dose ?? null);
    const kept = [
      ...(suggestion.workout.gym_exercises ?? []),
      ...(suggestion.workout.warmup_block?.exercises ?? []),
      ...(suggestion.workout.cardio_block ? [suggestion.workout.cardio_block] : []),
    ].map((e) => e.exercise_id);
    const safe = withoutUnsafeJumps(suggestion.workout, {
      durationMin: duration || 45,
      readiness: ctx.readiness,
      constraints: ctx.constraints,
      catalog: gear ? homeCatalogOf(ctx, gear, planned, kept) : ctx.catalog,
      allowedPlaces: gear
        ? gear.places
        : ctx.training
          ? allowedPlaces(ctx.training, 'gimnasio')
          : placesFor(prev.place ?? 'cualquiera'),
      sessions: ctx.cardio_history ?? [],
      holdProgress: shouldHoldProgress(ctx.constraints),
      protectShoulders: shoulderCare({
        swimsTomorrow: ctx.training != null && ctx.tomorrow_plan?.activity === 'natacion',
        upperSets: recentLoad(ctx.gym_sessions ?? new Map(), ctx.catalog, date).upperSets,
        codes: ctx.constraints.codes,
      }),
      beginner: ctx.beginner,
    });
    if (safe !== suggestion.workout) {
      suggestion = { ...suggestion, workout: safe };
      // Con el entreno ya hecho solo cambia lo que se muestra: el registro guarda lo que se sugirió.
      if (!done)
        await q.run(
          'UPDATE suggestions SET output = ? WHERE id = ? AND user_id = :uid',
          JSON.stringify({ source: suggestion.source, ai_run_id: suggestion.ai_run_id, workout: safe }),
          suggestion.id,
        );
    }
    // Ya aceptada no se cambia sola: se avisa y se señala lo que hoy no conviene.
    if (moved) {
      const unsafe = unsafeItems(suggestion.workout, ctx.readiness, ctx.constraints, ctx.catalog);
      if (hasUnsafe(unsafe) || stateWorsened(input, now)) suggestion = { ...suggestion, state_change: unsafe };
    }
    // Sin guardar: así también lo ven las sugerencias anteriores y baja si después se anotó dolor o mal sueño.
    suggestion = {
      ...suggestion,
      workout: withStartingWeights(suggestion.workout, startingContext(ctx, planned, gear)),
    };
  }

  return {
    date: ctx.date,
    pool_length_m: ctx.pool_length_m,
    has_checkin: ctx.has_checkin,
    readiness: ctx.readiness,
    constraints: ctx.constraints,
    biofeedback_notes: ctx.constraints.biofeedback_notes,
    plan_dose: ctx.plan_dose ?? null,
    suggestion,
    today_plan: ctx.today_plan,
    training_configured: ctx.training !== null,
    training_activities: ctx.training?.activities ?? null,
  };
}

export async function generateWorkoutSuggestion(
  deps: { env: Env; userId: string; provider?: AiProvider },
  rawInput: SuggestWorkoutInput,
  preloadedCtx?: SuggestionContext,
) {
  const db = deps.env.DB;
  const date = preloadedCtx?.date ?? rawInput.date ?? (await userToday(db, deps.userId));
  const ctx = preloadedCtx ?? (await loadSuggestionContext(db, deps.userId, date));
  const training = ctx.training;
  const todayPlan = ctx.today_plan;
  const goal = toGoal(ctx.goal);
  /** Límites para dosificar: los de salud más la semana del plan. */
  const dose = withPlanDose(ctx.constraints, ctx.plan_dose ?? null);
  const holdProgress = shouldHoldProgress(dose);
  let durationMin = rawInput.duration_min ?? todayPlan?.minutes ?? 45;

  // Deporte explícito: manda sobre el plan del día, y los minutos del plan solo cuentan si es ese deporte.
  let sportActivity: SportActivity | null = null;
  if (rawInput.mode === 'sport' && rawInput.activity) {
    sportActivity = rawInput.activity;
    if (training && !training.activities.includes(sportActivity)) throw new SportNotInProfileError(sportActivity);
    durationMin = rawInput.duration_min ?? (todayPlan?.activity === sportActivity ? todayPlan.minutes : 45);
  }

  // Con perfil, un modo explícito de una actividad desmarcada cae a 'auto'.
  let effectiveMode = rawInput.mode;
  if (training && effectiveMode !== 'auto' && effectiveMode !== 'rest' && effectiveMode !== 'sport') {
    const reqAct = ACTIVITY_BY_MODE[effectiveMode];
    if (!reqAct || !training.activities.includes(reqAct)) effectiveMode = 'auto';
  }

  let targetKind: TargetKind;
  let restFromPlan = false;
  if (effectiveMode === 'auto') {
    const auto = chooseAutoKind(ctx.readiness, ctx.constraints, date, training ? 'swim' : ctx.auto_base);
    if (!todayPlan || auto === 'rest') {
      targetKind = auto;
    } else {
      targetKind = KIND_BY_ACTIVITY[todayPlan.activity];
      restFromPlan = targetKind === 'rest';
      if (isSportActivity(todayPlan.activity)) sportActivity = todayPlan.activity;
    }
  } else {
    targetKind = effectiveMode;
  }

  // Ni pidiéndolo: antes de gastar una consulta a la IA.
  if (targetKind === 'swim' && noShoulderToday(ctx.constraints)) targetKind = 'rest';

  // Con perfil, el equipo de natación y los lugares de ejercicio salen de él (también en modos explícitos).
  let swimEquipment: string[] | undefined = rawInput.equipment;
  if (training) {
    const owned = training.equipment.natacion;
    swimEquipment = rawInput.equipment ? rawInput.equipment.filter((e) => owned.includes(e)) : [...owned];
  }
  let gymAllowed: Set<string> | undefined;
  // Solo en casa importa qué banco, qué pesas y qué más hay; el gimnasio lo tiene todo.
  const gear = targetKind === 'casa' ? resolveGear(training) : undefined;
  if (gear) gymAllowed = gear.places;
  else if (targetKind === 'gym' && training) gymAllowed = allowedPlaces(training, 'gimnasio');

  const coachActivity =
    todayPlan?.coach &&
    ((targetKind === 'swim' && todayPlan.activity === 'natacion') ||
      (targetKind === 'gym' && todayPlan.activity === 'gimnasio'))
      ? todayPlan.activity
      : null;

  const byId = new Map(ctx.catalog.map((e) => [e.id, e]));
  const recent = recentLoad(ctx.gym_sessions ?? new Map(), ctx.catalog, date);
  const protectShoulders = shoulderCare({
    swimsTomorrow:
      training != null &&
      ctx.tomorrow_plan?.activity === 'natacion' &&
      (targetKind === 'gym' || targetKind === 'casa') &&
      !coachActivity,
    upperSets: recent.upperSets,
    codes: ctx.constraints.codes,
  });

  const combine = resolveCombine({
    requested: rawInput.combine,
    plan: todayPlan,
    targetKind,
    coach: Boolean(coachActivity),
  });

  const prefs: SuggestPrefs = {
    mode: effectiveMode,
    ...(effectiveMode === 'sport' && sportActivity ? { activity: sportActivity } : {}),
    duration_min: durationMin,
    focus: rawInput.focus,
    equipment: swimEquipment,
    place: rawInput.place,
    note: rawInput.note,
    exclude_template_id: rawInput.exclude_template_id,
    ...(training || ctx.auto_base !== 'swim' ? { goal, noSwimFallback: true } : {}),
    ...(protectShoulders ? { protectShoulders } : {}),
    ...(gymAllowed ? { allowedPlaces: gymAllowed } : {}),
    ...(rawInput.combine ? { combine: rawInput.combine } : {}),
  };
  // Con cardio, las pesas se arman para el tiempo que queda.
  const strengthMin = combine ? combineBudget(durationMin, combine).strengthMin : durationMin;
  const gymPrefs: SuggestPrefs = { ...prefs, duration_min: strengthMin };
  // El cardio va en su propio bloque: ni las plantillas ni la IA lo ven como pesas.
  const usable = gear ? homeCatalogOf(ctx, gear, dose) : ctx.catalog;
  const gymCatalog = strengthCatalog(usable, ctx.readiness, ctx.constraints, ctx.beginner);
  const home: HomeFill | undefined = gear && { catalog: ctx.catalog, gear };

  // Natación sin entrenador: volumen según la última sesión sin entrenador (o mediana).
  const swimFactor = training ? swimVolumeFactor({ last: ctx.last_swim, holdProgress }) : 1;
  // En una semana de menos volumen se parte de la mediana: la última sesión ya venía recortada.
  const baseSwimM =
    training && ctx.last_swim && !(ctx.plan_dose && ctx.plan_dose.volume < 1 && ctx.readiness.median_swim_m != null)
      ? ctx.last_swim.distance_m
      : ctx.readiness.median_swim_m;
  const medianSwimM = baseSwimM != null && swimFactor !== 1 ? Math.round(baseSwimM * swimFactor) : baseSwimM;

  let workout: SuggestedWorkout | null = null;
  let source: 'ai' | 'deterministic' = 'deterministic';
  let aiRunId: string | null = null;
  const catalogMap = new Map(ctx.catalog.map((e) => [e.id, e]));

  if (coachActivity) {
    workout = buildCoachFocus({
      activity: coachActivity,
      minutes: durationMin,
      readiness: ctx.readiness,
      constraints: ctx.constraints,
    });
  } else if (targetKind === 'sport' && sportActivity) {
    workout = buildSportWorkout(sportActivity, durationMin, dose, { goal, lastWalks: ctx.walk_history });
  } else if (targetKind === 'walk') {
    workout = buildWalkSuggestion({
      goal,
      dayMinutes: durationMin,
      lastWalks: ctx.walk_history,
      constraints: dose,
    });
  } else if (targetKind === 'swim') {
    const candidates = filterSwimTemplates(dose, prefs).slice(0, 4);
    const swimScaleOpts: Parameters<typeof scaleSwimTemplate>[1] & { cssPace100s?: number | null } = {
      poolLengthM: ctx.pool_length_m,
      durationMin: prefs.duration_min,
      constraints: dose,
      medianSwimM,
      equipment: prefs.equipment,
      cssPace100s: ctx.css_pace_100_s ?? null,
    };
    const scaledCandidates = candidates.map((tpl) => scaleSwimTemplate(tpl, swimScaleOpts));
    const maxSwimVolumeM = Math.max(
      1200,
      ...scaledCandidates.map((s) => Math.round((s.total_distance_m ?? 1500) * 1.2)),
    );

    const userPrompt = JSON.stringify({
      date,
      goal: ctx.goal,
      pool_length_m: ctx.pool_length_m,
      ritmos_100m_s: ctx.css_pace_100_s ? swimZones(ctx.css_pace_100_s) : null,
      duration_min: prefs.duration_min,
      focus: prefs.focus ?? 'auto',
      note: prefs.note ?? null,
      readiness: ctx.readiness,
      entrenos_de_ayer: ctx.yesterday_kinds,
      constraints: dose.codes,
      ...(dose.biofeedback_notes.length > 0 ? { biofeedback_notes: dose.biofeedback_notes } : {}),
      rpe_max: dose.rpe_max,
      volumen_max_m: maxSwimVolumeM,
      templates: scaledCandidates.map((s, idx) => ({
        id: s.template_id,
        title: s.title,
        summary: candidates[idx].summary,
        total_distance_m: s.total_distance_m,
        target_rpe: s.target_rpe,
        blocks: s.swim_blocks,
      })),
    });

    const aiRes = await runAi(
      { env: deps.env, userId: deps.userId, kind: 'suggest_workout', provider: deps.provider },
      {
        system: SYSTEM_SWIM,
        user: userPrompt,
        jsonSchema: { name: 'suggest_swim_workout', schema: swimAiJsonSchema },
      },
      swimAiOutput,
    );

    if (aiRes.ok) {
      const blocks: SuggestedSwimBlock[] = aiRes.data.blocks.map((b) => ({
        block: b.block,
        reps: b.reps,
        distance_m: b.distance_m,
        stroke: b.stroke,
        rest_s: b.rest_s,
        // El modelo a veces propone una salida más corta que lo que se tarda en nadar la distancia.
        send_off_s: possibleSendOffS(b.send_off_s, b.distance_m, b.stroke, ctx.css_pace_100_s),
        // Con perfil, nunca se propone equipo que la persona no tiene.
        equipment: training ? b.equipment.filter((eq) => prefs.equipment?.includes(eq)) : b.equipment,
        ...(b.notes ? { notes: b.notes } : {}),
      }));
      const totalDist = blocks.reduce((sum, b) => sum + b.reps * b.distance_m, 0);
      const est = estimateSeriesDuration(
        blocks.map((b) => ({
          reps: b.reps,
          distanceM: b.distance_m,
          stroke: b.stroke,
          restS: b.rest_s,
          sendOffS: b.send_off_s,
        })),
        aiRes.data.target_rpe,
      );
      const tplMatch = candidates.find((c) => c.id === aiRes.data.template_id);
      const candidate: SuggestedWorkout = {
        kind: 'swim',
        template_id: tplMatch?.id ?? candidates[0].id,
        title: aiRes.data.title,
        focus: tplMatch?.focus ?? (prefs.focus && prefs.focus !== 'auto' ? prefs.focus : 'aerobico'),
        estimated_duration_min: est?.durationMin ?? prefs.duration_min,
        target_rpe: aiRes.data.target_rpe,
        total_distance_m: totalDist,
        rationale_es: honestRationale(
          aiRes.data.rationale_es,
          buildRationaleEs(ctx.readiness, dose, 'swim'),
          ctx.yesterday_kinds,
        ),
        swim_blocks: blocks,
      };
      const check = validateSuggestedWorkout(candidate, {
        poolLengthM: ctx.pool_length_m,
        constraints: dose,
        allowedExerciseIds: new Set(),
        maxSwimVolumeM,
      });
      if (check.ok) {
        workout = candidate;
        source = 'ai';
        aiRunId = aiRes.runId;
      }
    }
  } else if (targetKind === 'gym' || targetKind === 'casa') {
    const place: GymPlace = prefs.place ?? 'cualquiera';
    const gymOptions = filterGymTemplates(dose, gymPrefs, gymCatalog, home).slice(0, 4);
    let allowedExercises = gymCatalog.filter((e) =>
      isExerciseAllowed(e, dose, place, place !== 'cualquiera', prefs.allowedPlaces, protectShoulders),
    );
    if (protectShoulders && allowedExercises.length < 4) {
      allowedExercises = gymCatalog.filter((e) =>
        isExerciseAllowed(e, dose, place, place !== 'cualquiera', prefs.allowedPlaces),
      );
    }
    const allowedIds = new Set(allowedExercises.map((e) => e.id));

    if (gymOptions.length > 0 && allowedExercises.length > 0) {
      const promptExercises = selectAllowedExercisesForPrompt(
        allowedExercises,
        gymOptions,
        ctx.gym_history.keys(),
        45,
        ctx.weekly_sets_by_muscle,
      );
      const userPrompt = JSON.stringify({
        date,
        goal: ctx.goal,
        duration_min: gymPrefs.duration_min,
        place,
        note: prefs.note ?? null,
        ...(protectShoulders === 'completo' ? { protect_shoulders_for_tomorrow_swim: true } : {}),
        ...(protectShoulders === 'ligero' ? { light_upper_body_for_tomorrow_swim: true } : {}),
        readiness: ctx.readiness,
        entrenos_de_ayer: ctx.yesterday_kinds,
        constraints: dose.codes,
        ...(dose.biofeedback_notes.length > 0 ? { biofeedback_notes: dose.biofeedback_notes } : {}),
        rpe_max: dose.rpe_max,
        templates: gymOptions.map((o) => ({
          id: o.template.id,
          title: o.template.title,
          summary: o.template.summary,
          target_rpe: o.resolved.target_rpe,
          exercises: o.resolved.gym_exercises?.map((e) => ({
            exercise_id: e.exercise_id,
            sets: e.sets,
            reps: e.reps,
            rir: e.rir,
            rest_s: e.rest_s,
          })),
        })),
        ...(ctx.weekly_sets_by_muscle && Object.keys(ctx.weekly_sets_by_muscle).length > 0
          ? { weekly_effective_sets: ctx.weekly_sets_by_muscle }
          : {}),
        allowed_exercises: promptExercises.map((e) => ({
          id: e.id,
          name: e.name,
          muscle_groups: e.muscle_groups,
          place: e.place,
        })),
      });

      const aiRes = await runAi(
        { env: deps.env, userId: deps.userId, kind: 'suggest_workout', provider: deps.provider },
        {
          system: gymSystem(ctx.training?.activities.includes('natacion') ?? false),
          user: userPrompt,
          jsonSchema: { name: 'suggest_gym_workout', schema: gymAiJsonSchema },
        },
        gymAiOutput,
      );

      if (aiRes.ok) {
        let hydrated: SuggestedGymExercise[] = [];
        /** Músculos de lo que propuso y no se puede hacer en casa. */
        const dropped: MuscleGroup[] = [];
        for (const item of aiRes.data.exercises) {
          const cat = catalogMap.get(item.exercise_id);
          if (!cat) continue;
          if (home && !allowedIds.has(cat.id)) {
            const muscle = muscleOf(cat);
            if (muscle && !dropped.includes(muscle)) dropped.push(muscle);
            continue;
          }
          hydrated.push({
            exercise_id: cat.id,
            name: cat.name,
            images: cat.images,
            sets: item.sets,
            reps: item.reps,
            rir: item.rir,
            rest_s: item.rest_s,
            place: cat.place,
            ...(item.notes && !NAMES_WEIGHT.test(item.notes) ? { notes: item.notes } : {}),
          });
        }
        const doseFor = {
          sets: scaleGymSets(3, gymPrefs.duration_min, dose),
          reps: 10,
          rir: Math.max(2, minRirFor(dose)),
          rest_s: 60,
        };
        let short_note: string | undefined;
        for (const muscle of home ? dropped : []) {
          const used = new Set(hydrated.map((e) => e.exercise_id));
          if ([...used].some((id) => muscleOf(catalogMap.get(id)!) === muscle)) continue;
          const other = pickFill(muscle, used, gymCatalog, (e) => allowedIds.has(e.id));
          if (other) hydrated.push(asSuggested(other, doseFor));
          else
            short_note ??= shortNote(muscle, home!, (e) =>
              isExerciseAllowed(e, dose, 'cualquiera', true, undefined, protectShoulders),
            );
        }
        if (home)
          hydrated = fillGym({
            exercises: hydrated,
            wanted: dropped,
            catalog: gymCatalog,
            isAllowed: (e) => allowedIds.has(e.id),
            dose: doseFor,
          });
        const tplMatch = gymOptions.find((o) => o.template.id === aiRes.data.template_id);
        const totalSets = hydrated.reduce((s, e) => s + e.sets, 0);
        const candidate: SuggestedWorkout = {
          kind: 'gym',
          template_id: tplMatch?.template.id ?? gymOptions[0].template.id,
          title: aiRes.data.title,
          focus: tplMatch?.template.focus ?? 'completo',
          estimated_duration_min: Math.max(15, Math.min(75, Math.round(totalSets * 2.2))),
          target_rpe: aiRes.data.target_rpe,
          rationale_es: honestRationale(
            aiRes.data.rationale_es,
            buildRationaleEs(ctx.readiness, dose, 'gym'),
            ctx.yesterday_kinds,
          ),
          gym_exercises: hydrated,
          ...(short_note ? { short_note } : {}),
        };
        const check = validateSuggestedWorkout(candidate, {
          poolLengthM: ctx.pool_length_m,
          constraints: dose,
          allowedExerciseIds: allowedIds,
          maxSwimVolumeM: 0,
        });
        if (check.ok) {
          workout = candidate;
          source = 'ai';
          aiRunId = aiRes.runId;
        }
      }
    }
  }

  if (!workout) {
    const detOpts: Parameters<typeof buildDeterministicSuggestion>[0] & { cssPace100s?: number | null } = {
      date,
      readiness: { ...ctx.readiness, median_swim_m: medianSwimM },
      constraints: dose,
      prefs: {
        ...(targetKind === 'gym' || targetKind === 'casa' ? gymPrefs : prefs),
        mode: targetKind === 'sport' ? 'auto' : targetKind,
      },
      poolLengthM: ctx.pool_length_m,
      catalog: gymCatalog,
      ...(home ? { home } : {}),
      cssPace100s: ctx.css_pace_100_s ?? null,
      recent,
    };
    workout = buildDeterministicSuggestion(detOpts);
    source = 'deterministic';
    if (restFromPlan && workout.kind === 'rest') {
      workout = { ...workout, rationale_es: REST_FROM_PLAN };
    }
  }

  if (workout.kind === 'gym') {
    workout = applyGymProgression(workout, {
      date,
      goal,
      durationMin: strengthMin,
      constraints: dose,
      catalog: new Map(gymCatalog.map((e) => [e.id, e])),
      holdProgress,
      sessions: ctx.gym_sessions ?? new Map(),
      allowedPlaces: gymAllowed ?? placesFor(prefs.place ?? 'cualquiera'),
      protectShoulders,
      ...(gear ? { gear } : {}),
      onlyLogged: !training,
    });
    workout = easeUpperBody(workout, protectShoulders, byId, strengthMin);
    workout = applyCombination(workout, {
      combine,
      durationMin,
      readiness: ctx.readiness,
      constraints: ctx.constraints,
      catalog: usable,
      allowedPlaces: gymAllowed ?? placesFor(prefs.place ?? 'cualquiera'),
      sessions: ctx.cardio_history ?? [],
      holdProgress,
    });
    // El bloque de cardio puede subir el esfuerzo objetivo por encima de lo que pide el plan.
    workout = { ...workout, target_rpe: Math.min(workout.target_rpe, dose.rpe_max) };
    workout = withStartingWeights(workout, startingContext(ctx, dose, gear));
    if (targetKind === 'casa') workout = { ...workout, activity: 'casa' };
    else if (training) workout = { ...workout, activity: 'gimnasio' };
  } else if (workout.kind === 'swim' && training) {
    workout = { ...workout, activity: 'natacion' };
  }

  if (
    ctx.constraints.codes.includes('prehab_hombro') &&
    (workout.kind === 'swim' || workout.kind === 'gym') &&
    !workout.prehab_block
  ) {
    const prehabAllowed =
      gymAllowed ??
      (training ? new Set(['casa', ...training.equipment.gimnasio, ...training.equipment.casa]) : undefined);
    workout = {
      ...workout,
      prehab_block: buildShoulderPrehabBlock({ allowedPlaces: prehabAllowed, place: prefs.place }),
    };
  }

  if (training && ctx.tomorrow_plan && workout.kind !== 'coach' && workout.kind !== 'rest') {
    const note = tomorrowNote(ctx.tomorrow_plan, workout.activity ?? 'descanso', hasUpperWork(workout, byId));
    if (note) workout = { ...workout, tomorrow_note: note };
  }

  const id = newId();
  const createdAt = new Date().toISOString();
  const { allowedPlaces: _allowed, goal: _g, protectShoulders: _ps, noSwimFallback: _nsf, ...storedPrefs } = prefs;
  // Los avisos nombran la condición de salud: no se guarda otra copia, se arman al leer.
  const { health_notes: _notes, ...storedConstraints } = ctx.constraints;
  const inputJson = JSON.stringify({
    prefs: storedPrefs,
    readiness: ctx.readiness,
    constraints: storedConstraints,
    plan_key: ctx.plan_dose?.key ?? '',
    ...(todayPlan ? { today_activity: todayPlan.activity } : {}),
  });
  const outputJson = JSON.stringify({ source, ai_run_id: aiRunId, workout });

  await scoped(db, deps.userId).run(
    `INSERT INTO suggestions (id, user_id, for_date, kind, input, output, accepted, created_at)
     VALUES (?, :uid, ?, 'suggest_workout', ?, ?, NULL, ?)`,
    id,
    date,
    inputJson,
    outputJson,
    createdAt,
  );

  return {
    id,
    for_date: date,
    accepted: null,
    source,
    ai_run_id: aiRunId,
    created_at: createdAt,
    pool_length_m: ctx.pool_length_m,
    has_checkin: ctx.has_checkin,
    readiness: ctx.readiness,
    constraints: ctx.constraints,
    biofeedback_notes: ctx.constraints.biofeedback_notes,
    plan_dose: ctx.plan_dose ?? null,
    workout,
    today_plan: todayPlan,
    training_configured: training !== null,
    training_activities: training?.activities ?? null,
  };
}

export async function setSuggestionAccepted(
  db: D1Database,
  userId: string,
  id: string,
  accepted: 0 | 1,
): Promise<boolean> {
  const res = await scoped(db, userId).run(
    `UPDATE suggestions SET accepted = ? WHERE id = ? AND user_id = :uid AND kind = 'suggest_workout'`,
    accepted,
    id,
  );
  return (res.meta?.changes ?? 0) > 0;
}

export function summarizeWorkoutSuggestion(row: {
  id: string;
  output: string;
  accepted: number | null;
}): { id: string; kind: SuggestedWorkout['kind']; title: string; summary: string; accepted: number | null } | null {
  try {
    const parsed = JSON.parse(row.output) as { workout?: SuggestedWorkout };
    const w = parsed?.workout;
    if (!w) return null;
    let summary = 'Recuperación activa';
    if (w.kind === 'swim') {
      const dist = w.total_distance_m ? `${w.total_distance_m.toLocaleString('es-MX')} m` : '';
      summary = [dist, `~${w.estimated_duration_min} min`].filter(Boolean).join(' · ');
    } else if (w.kind === 'gym') {
      const count = w.gym_exercises?.length ?? 0;
      summary = `${count} ejercicios · ~${w.estimated_duration_min} min${combineSuffix(w)}`;
    } else if (w.kind === 'walk') {
      summary = `Caminata · ${w.walk?.minutes ?? w.estimated_duration_min} min`;
    } else if (w.kind === 'sport') {
      summary = w.sport?.text ?? `${w.estimated_duration_min} min`;
    } else if (w.kind === 'coach') {
      summary = 'Clase con entrenador';
    }
    return {
      id: row.id,
      kind: w.kind,
      title: w.title,
      summary,
      accepted: row.accepted ?? null,
    };
  } catch {
    return null;
  }
}
