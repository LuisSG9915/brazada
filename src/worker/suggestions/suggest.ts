import { activePlan, planDose, withPlanDose, type PlanDose, type PlanRow } from '../../shared/plan';
import { DAY_COMPLETE_SQL } from '../day/complete';
import { isMobility } from '../../shared/exercise-meta';
import { applyCombination, combineBudget, combineSuffix, groupCardioSessions, isBeginner, placesFor, resolveCombine, strengthCatalog, withoutUnsafeJumps, type CardioSession } from '../../shared/combined-session';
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
import { estimateSeriesDuration } from '../../shared/swim';
import { loadTrainingProfile } from '../training/routes';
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
  BODYWEIGHT_UPGRADE,
  isStalled,
  needsDeload,
  GOAL_RANGES,
  isTimedExercise,
  nextGymPrescription,
  swimVolumeFactor,
  foldMuscle,
  weeklyEffectiveSetsByMuscle,
  type EffectiveSetEntry,
  type Goal,
  type LoggedSet,
} from '../../shared/progression';
import { startingReductions, withStartingWeights, type LiftLog, type StartingContext } from '../../shared/starting-weight';
import { swimZones } from '../../shared/css';
import { loadCssHistory, loadSwimAnalyticsSessions } from '../benchmarks/css';
import { carbReloadKcal } from '../../shared/targets';
import { estimatePassiveCss, isCssTestStale } from '../../shared/swim-analytics';
import { buildCoachFocus, buildSportWorkout, isSportActivity, buildWalkSuggestion, tomorrowNote } from '../../shared/day-builders';
import {
  buildDeterministicSuggestion,
  buildShoulderPrehabBlock,
  isCardioExercise,
  estimateGymMinutes,
  filterGymTemplates,
  filterSwimTemplates,
  isExerciseAllowed,
  minRirFor,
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
  plainRationale,
} from '../../shared/workout-templates';

const DEFAULT_TZ = 'America/Mexico_City';
const SWIM_EQUIPMENT = ['aletas', 'paletas', 'pull_buoy', 'snorkel', 'tabla'] as const;
const SWIM_FOCUSES = ['auto', 'tecnica', 'aerobico', 'umbral', 'velocidad', 'recuperacion'] as const;
const GYM_PLACES = ['cualquiera', 'casa', 'ligas', 'mancuernas', 'kettlebell', 'pelota', 'gimnasio'] as const;

export const suggestWorkoutInput = z.object({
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
}).refine((v) => v.mode !== 'sport' || v.activity !== undefined, { message: 'falta el deporte', path: ['activity'] });
export type SuggestWorkoutInput = z.infer<typeof suggestWorkoutInput>;

/** Se pidió un deporte que la persona no tiene en su perfil de entrenamiento. */
export class SportNotInProfileError extends Error {}

const swimAiOutput = z.object({
  template_id: z.string(),
  title: z.string().min(1).max(80),
  target_rpe: z.number().int().min(1).max(10),
  rationale_es: z.string().min(1).max(280),
  blocks: z.array(z.object({
    block: z.enum(['calentamiento', 'tecnica', 'principal', 'afloje']),
    reps: z.number().int().min(1).max(40),
    distance_m: z.number().int().min(25).max(1500),
    stroke: z.enum(['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre']),
    rest_s: z.number().int().min(5).max(180).nullable(),
    send_off_s: z.number().int().min(20).max(600).nullable(),
    equipment: z.array(z.enum(SWIM_EQUIPMENT)),
    notes: z.string().max(160).nullable(),
  })).min(1).max(8),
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
          stroke: { type: 'string', enum: ['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'] },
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
  exercises: z.array(z.object({
    exercise_id: z.string(),
    sets: z.number().int().min(1).max(6),
    reps: z.number().int().min(1).max(60),
    rir: z.number().int().min(0).max(6),
    rest_s: z.number().int().min(15).max(240),
    notes: z.string().max(160).nullable(),
  })).min(1).max(8),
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
- "rationale_es" explica brevemente (1-2 frases en español) por qué se eligió esta sesión según sueño, cansancio, dolor o cuánto ha entrenado. Háblale de tú, como a alguien sin conocimientos técnicos: nada de RPE, RIR, ACWR, strain, monotonía, Hooper, VFC, CSS, carga aguda o crónica, ni sus números. Bien: "Esta semana entrenaste más de lo habitual; hoy conviene algo suave de técnica."`;

/** Una nota de la IA que propone un peso («usa 20 kg»): el peso lo calcula la app. */
const NAMES_WEIGHT = /\d\s*(kgs?|kilos?|kilogramos?|lbs?|libras?)\b/i;

const gymSystem = (swims: boolean) => `Eres un preparador físico${swims ? ' para nadadores' : ''}. Seleccionas y ajustas una rutina de ejercicios en seco o gimnasio usando ÚNICAMENTE ejercicios de la lista "allowed_exercises".
Responde SOLO con JSON válido según el esquema.
Reglas:
- "template_id" debe ser uno de los ids en "templates".
- Cada "exercise_id" debe existir exactamente en "allowed_exercises". Nunca inventes IDs.
- "target_rpe" debe ser <= "rpe_max".
- Si "acwr_alto", "solo_recuperacion" o "descarga" están en "constraints", usa "rir" >= 3.
- "rationale_es" explica brevemente (1-2 frases en español) por qué se eligió esta sesión según sueño, cansancio, dolor o cuánto ha entrenado. Háblale de tú, como a alguien sin conocimientos técnicos: nada de RPE, RIR, ACWR, strain, monotonía, Hooper, VFC, CSS, carga aguda o crónica, ni sus números. Bien: "Esta semana entrenaste más de lo habitual; hoy conviene algo suave de técnica."
- Si viene "weekly_effective_sets" (series efectivas por músculo en 7 días), prioriza grupos con < 10 y evita sumar a grupos con >= 20.
- La app agrega el calentamiento y el cardio; no los incluyas.
- La app calcula el peso de cada ejercicio; no menciones kilos ni libras en "notes".`;

export type SuggestionContext = {
  date: string;
  pool_length_m: number;
  goal: string;
  has_checkin: boolean;
  readiness: ReadinessSummary;
  constraints: DerivedConstraints;
  catalog: CatalogExercise[];
  /** Perfil de entrenamiento configurado (con al menos una actividad); null = comportamiento clásico. */
  training: TrainingProfile | null;
  today_plan: DayPlanEntry | null;
  tomorrow_plan: DayPlanEntry | null;
  /** Últimas series por ejercicio (del último entreno donde apareció, ventana de 56 días). */
  gym_history: Map<string, LoggedSet[]>;
  /** Hasta 4 sesiones por ejercicio, de la más reciente a la más antigua (detecta estancamiento). */
  gym_sessions?: Map<string, LoggedSet[][]>;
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
};

export async function userToday(db: D1Database, userId: string): Promise<string> {
  const u = await db.prepare('SELECT tz FROM users WHERE id = ?').bind(userId).first<{ tz: string }>();
  return localDate(new Date().toISOString(), u?.tz ?? DEFAULT_TZ);
}

export async function loadSuggestionContext(db: D1Database, userId: string, date: string): Promise<SuggestionContext> {
  const q = scoped(db, userId);
  const yesterday = addDays(date, -1);
  const weekAgo = addDays(date, -7);
  const threeDaysAgo = addDays(date, -3);

  const [batchRes, catalogHits, loaded, cssHistory, starting] = await Promise.all([
    db.batch([
      q.stmt('SELECT pool_length_m, goal, sex, movement_profile FROM profiles WHERE user_id = :uid'),
      q.stmt(
        `SELECT local_date, sleep_h, sleep_quality, fatigue, stress, soreness, hooper, pain_regions,
                resting_hr, hrv_ms, bed_time, sleep_stages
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

  const profile = (batchRes[0].results[0] as { pool_length_m: number | null; goal: string | null; sex: 'M' | 'F' | null; movement_profile: string | null } | undefined) ?? null;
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
  const workouts28d = batchRes[2].results as (WorkoutHistoryRow & { id?: string; activity?: string | null })[];
  const gymSets7dRows = batchRes[3].results as { local_date: string; exercise_id: string; muscle_groups: string; rir: number | null }[];
  const swimSets7dRows = batchRes[4].results as {
    workout_id: string;
    local_date: string;
    reps: number;
    distance_m: number;
    stroke: string | null;
    equipment: string | null;
  }[];
  const intake3dRows = batchRes[5].results as { local_date: string; intake_kcal: number; intake_protein_g: number }[];
  const target3dRows = batchRes[6].results as { local_date: string; kcal: number | null; protein_g: number | null; basis: string | null }[];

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
      target_kcal: t.kcal - carbReloadKcal(t.basis),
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
    wellness,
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
    addDays(monday, -49), monday,
  );
  const weeklyLoads = Array.from({ length: 7 }, (_, i) => {
    const from = addDays(monday, (i - 7) * 7), to = addDays(from, 7);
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
    has_checkin: Boolean(wellness),
    readiness,
    constraints,
    catalog,
    training,
    today_plan: training ? planForDate(training, date) : null,
    tomorrow_plan: training ? planForDate(training, addDays(date, 1)) : null,
    gym_history: history?.gym ?? new Map(),
    gym_sessions: history?.sessions,
    cardio_history: groupCardioSessions(batchRes[batchRes.length - 1].results as Parameters<typeof groupCardioSessions>[0]),
    // Sin semana configurada también se camina: ahí sale de los mismos entrenos de 28 días.
    walk_history: history?.walks ?? workouts28d.filter((w) => w.activity === 'caminata' && w.local_date < date)
      .map((w) => ({ duration_min: Number(w.duration_min ?? 30), rpe: w.rpe ?? null })),
    last_swim: history?.lastSwim ?? null,
    plan_dose: planDose(activePlan(plans, date), date),
  };
}

/** Último peso corporal y última sesión de cada ejercicio de pesas, con o sin perfil de entrenamiento. */
async function loadStartingData(db: D1Database, userId: string, date: string): Promise<{ bodyKg: number | null; lifts: LiftLog[] }> {
  const q = scoped(db, userId);
  const [bodyRes, setsRes] = await db.batch([
    q.stmt(
      `SELECT weight_kg FROM body_metrics
        WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date <= ?
        ORDER BY local_date DESC, updated_at DESC LIMIT 1`,
      date,
    ),
    q.stmt(
      `SELECT exercise_id, local_date, reps, weight_kg, rir FROM (
         SELECT gs.exercise_id, w.local_date, gs.reps, gs.weight_kg, gs.rir, gs.ord,
                DENSE_RANK() OVER (PARTITION BY gs.exercise_id ORDER BY w.local_date DESC, w.started_at DESC, w.id DESC) AS n
           FROM gym_sets gs
           JOIN workouts w ON w.id = gs.workout_id
          WHERE gs.user_id = :uid AND w.user_id = :uid
            AND gs.deleted_at IS NULL AND w.deleted_at IS NULL AND (gs.block IS NULL OR gs.block = 'principal')
            AND gs.reps > 0 AND w.local_date < ?)
        WHERE n = 1 ORDER BY exercise_id, ord`,
      date,
    ),
  ]);
  const rows = setsRes.results as { exercise_id: string; local_date: string; reps: number; weight_kg: number | null; rir: number | null }[];
  const lifts = new Map<string, LiftLog>();
  for (const { exercise_id, local_date, ...set } of rows) {
    const lift = lifts.get(exercise_id) ?? { exercise_id, date: local_date, sets: [] };
    lift.sets.push(set);
    lifts.set(exercise_id, lift);
  }
  return { bodyKg: (bodyRes.results[0] as { weight_kg: number } | undefined)?.weight_kg ?? null, lifts: [...lifts.values()] };
}

const startingContext = (ctx: SuggestionContext, constraints: DerivedConstraints): StartingContext => ({
  date: ctx.date, lifts: ctx.lifts, bodyKg: ctx.body_kg, sex: ctx.sex, beginner: ctx.beginner ?? true,
  reduce: startingReductions(constraints, ctx.readiness),
});

async function loadTrainingHistory(db: D1Database, userId: string, date: string, training: TrainingProfile) {
  const q = scoped(db, userId);
  const [setRowsRes, walksRes, swimsRes] = await db.batch([
    q.stmt(
      `SELECT gs.workout_id, gs.exercise_id, gs.reps, gs.weight_kg, gs.rir
         FROM gym_sets gs
         JOIN workouts w ON w.id = gs.workout_id
        WHERE gs.user_id = :uid AND w.user_id = :uid
          AND gs.deleted_at IS NULL AND w.deleted_at IS NULL AND (gs.block IS NULL OR gs.block = 'principal')
          AND w.local_date >= ? AND w.local_date < ?
        ORDER BY w.local_date DESC, w.started_at DESC, w.id DESC, gs.ord ASC`,
      addDays(date, -56),
      date,
    ),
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

  const setRows = setRowsRes.results as {
    workout_id: string;
    exercise_id: string;
    reps: number | null;
    weight_kg: number | null;
    rir: number | null;
  }[];
  const byWorkout = new Map<string, Map<string, LoggedSet[]>>(); // ejercicio → entreno → series
  for (const r of setRows) {
    let workouts = byWorkout.get(r.exercise_id);
    if (!workouts) byWorkout.set(r.exercise_id, (workouts = new Map()));
    let list = workouts.get(r.workout_id);
    if (!list) {
      if (workouts.size >= 4) continue;
      workouts.set(r.workout_id, (list = []));
    }
    list.push({ reps: r.reps, weight_kg: r.weight_kg, rir: r.rir });
  }
  const sessions = new Map([...byWorkout].map(([id, w]) => [id, [...w.values()]]));
  const gym = new Map([...sessions].map(([id, s]) => [id, s[0]]));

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

  return { gym, sessions, walks: walks.map((w) => ({ duration_min: w.duration_min, rpe: w.rpe })), lastSwim };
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
        if (
          o < bestO ||
          (o === bestO && (m < bestM || (m === bestM && (w < bestW || (w === bestW && p < bestP)))))
        ) {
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
function applyGymProgression(
  workout: SuggestedWorkout,
  opts: {
    goal: Goal;
    durationMin: number;
    constraints: DerivedConstraints;
    history: Map<string, LoggedSet[]>;
    catalog: Map<string, CatalogExercise>;
    holdProgress: boolean;
    sessions?: Map<string, LoggedSet[][]>;
    allowedPlaces?: Set<string>;
    protectShoulders?: boolean;
  },
): SuggestedWorkout {
  const minRir = minRirFor(opts.constraints);
  const currentIds = new Set((workout.gym_exercises ?? []).map((e) => e.exercise_id));
  const deload = (opts.constraints.codes as string[]).includes('descarga');
  const exercises = (workout.gym_exercises ?? []).map((ex): SuggestedGymExercise => {
    const cat = opts.catalog.get(ex.exercise_id);
    const place = cat?.place ?? ex.place ?? 'casa';
    // Planchas: las "reps" son segundos; se conserva la prescripción de la plantilla o de la IA.
    if (isTimedExercise({ id: ex.exercise_id, name: cat?.name ?? ex.name })) {
      return { ...ex, place, weight_kg: null, progression_note: null };
    }
    const last = opts.history.get(ex.exercise_id) ?? null;
    const rx = nextGymPrescription({
      goal: opts.goal,
      place,
      last,
      holdProgress: opts.holdProgress,
      deload,
    });
    const baseSets = scaleGymSets(rx.sets, opts.durationMin, opts.constraints);
    const baseRir = Math.max(rx.rir, minRir);
    if (rx.upgrade_ready && last?.length && last[0].reps != null) {
      const nextId = BODYWEIGHT_UPGRADE[ex.exercise_id];
      const nextCat = nextId ? opts.catalog.get(nextId) : undefined;
      if (
        nextCat &&
        !currentIds.has(nextCat.id) &&
        isExerciseAllowed(nextCat, opts.constraints, 'cualquiera', true, opts.allowedPlaces, opts.protectShoulders)
      ) {
        currentIds.delete(ex.exercise_id);
        currentIds.add(nextCat.id);
        return {
          exercise_id: nextCat.id,
          name: nextCat.name,
          images: nextCat.images,
          place: nextCat.place ?? 'casa',
          sets: baseSets,
          reps: GOAL_RANGES[opts.goal].min,
          rir: baseRir,
          rest_s: rx.rest_s,
          weight_kg: null,
          progression_note: `La vez pasada ${last.length}×${last[0].reps} en ${ex.name} → pasamos a ${nextCat.name}`,
        };
      }
    }
    const muscle = cat?.muscle_groups[0];
    if (!opts.holdProgress && muscle && isStalled(opts.sessions?.get(ex.exercise_id) ?? [])) {
      const variants = [...opts.catalog.values()].filter((c) =>
        c.muscle_groups[0] === muscle && (c.place ?? 'casa') === place && !currentIds.has(c.id) &&
        !isTimedExercise(c) && !isCardioExercise(c) &&
        isExerciseAllowed(c, opts.constraints, 'cualquiera', true, opts.allowedPlaces, opts.protectShoulders));
      const variant = variants.find((c) => !opts.history.has(c.id)) ?? variants[0];
      if (variant) {
        currentIds.delete(ex.exercise_id);
        currentIds.add(variant.id);
        return {
          exercise_id: variant.id,
          name: variant.name,
          images: variant.images,
          place: variant.place ?? 'casa',
          sets: baseSets,
          reps: GOAL_RANGES[opts.goal].min,
          rir: baseRir,
          rest_s: rx.rest_s,
          weight_kg: null,
          progression_note: `4 sesiones sin avanzar en ${ex.name} → prueba ${variant.name}`,
        };
      }
    }
    return {
      ...ex,
      place,
      // Misma escala por duración y estado del día que las plantillas.
      sets: baseSets,
      reps: rx.reps,
      rir: baseRir,
      rest_s: rx.rest_s,
      weight_kg: rx.weight_kg,
      progression_note: rx.progression_note,
    };
  });
  return {
    ...workout,
    estimated_duration_min: estimateGymMinutes(exercises, opts.durationMin),
    gym_exercises: exercises,
  };
}

/** Plan y semana con que se armó una sugerencia guardada; '' si no había. */
function planKeyOf(input: string): string {
  try {
    return String((JSON.parse(input) as { plan_key?: unknown }).plan_key ?? '');
  } catch {
    return '';
  }
}

function storedMode(input: string): string | null {
  try {
    return (JSON.parse(input) as { prefs?: { mode?: string } }).prefs?.mode ?? null;
  } catch {
    return null;
  }
}

export async function getTodayWorkoutSuggestion(
  deps: { env: Env; userId: string; provider?: AiProvider },
  date: string,
) {
  const db = deps.env.DB;
  const q = scoped(db, deps.userId);
  const [ctx, latest] = await Promise.all([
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

  // El perfil o la semana del plan cambiaron después de la sugerencia y no se aceptó: se rehace.
  const profileChanged = Boolean(ctx.training && latest && ctx.training.updated_at > latest.created_at);
  // Natación propuesta antes de saber que la persona no nada (cuentas anteriores o perfil sin subir).
  const wrongSwim = Boolean(latest && !ctx.training && ctx.auto_base !== 'swim'
    && suggestion?.workout.kind === 'swim' && storedMode(latest.input) === 'auto');
  if (latest && latest.accepted !== 1 && (profileChanged || wrongSwim || planKeyOf(latest.input) !== (ctx.plan_dose?.key ?? ''))) {
    let prev: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(latest.input) as { prefs?: Record<string, unknown> };
      if (parsed?.prefs && typeof parsed.prefs === 'object') prev = parsed.prefs;
    } catch {
      // entrada ilegible: se usan valores por defecto
    }
    // Al regenerar por cambio de perfil, siempre recalculamos en modo 'auto' y con los minutos del plan.
    // Sin perfil no hay minutos del plan: se conservan los que la persona pidió.
    const reInput = suggestWorkoutInput.safeParse(ctx.training ? {
      date,
      mode: 'auto',
      focus: prev.focus,
      note: prev.note,
    } : { ...prev, date });
    const regenerated = await generateWorkoutSuggestion(
      deps,
      reInput.success ? reInput.data : suggestWorkoutInput.parse({ date }),
      ctx,
    );
    suggestion = {
      id: regenerated.id,
      for_date: regenerated.for_date,
      accepted: null,
      source: regenerated.source,
      ai_run_id: regenerated.ai_run_id,
      created_at: regenerated.created_at,
      workout: regenerated.workout,
    };
  } else if (suggestion && latest) {
    // El dolor o la fatiga pudieron anotarse después de armarla: se quitan los saltos, también si ya se aceptó.
    let prev: { duration_min?: unknown; place?: GymPlace; combine?: unknown } = {};
    try {
      prev = (JSON.parse(latest.input) as { prefs?: typeof prev }).prefs ?? {};
    } catch {
      // entrada ilegible: se usan valores por defecto
    }
    const duration = Number(prev.duration_min);
    if (duration > 0) suggestion = { ...suggestion, duration_min: duration };
    if (prev.place) suggestion = { ...suggestion, place: prev.place };
    if (prev.combine === 'ninguno' || (COMBINE_OPTIONS as readonly unknown[]).includes(prev.combine)) {
      suggestion = { ...suggestion, combine_requested: prev.combine as Combine | 'ninguno' };
    }
    const home = suggestion.workout.activity === 'casa';
    const safe = withoutUnsafeJumps(suggestion.workout, {
      durationMin: duration || 45, readiness: ctx.readiness, constraints: ctx.constraints, catalog: ctx.catalog,
      allowedPlaces: ctx.training ? allowedPlaces(ctx.training, home ? 'casa' : 'gimnasio')
        : home ? new Set(['casa']) : placesFor(prev.place ?? 'cualquiera'),
      sessions: ctx.cardio_history ?? [], holdProgress: shouldHoldProgress(ctx.constraints),
      protectShoulders: Boolean(ctx.training && ctx.tomorrow_plan?.activity === 'natacion'),
      beginner: ctx.beginner,
    });
    if (safe !== suggestion.workout) {
      suggestion = { ...suggestion, workout: safe };
      // Con el entreno ya hecho solo cambia lo que se muestra: el registro guarda lo que se sugirió.
      const done = await q.first("SELECT 1 AS x FROM workouts WHERE user_id = :uid AND local_date = ? AND kind = 'gym' AND deleted_at IS NULL LIMIT 1", date);
      if (!done) await q.run(
        'UPDATE suggestions SET output = ? WHERE id = ? AND user_id = :uid',
        JSON.stringify({ source: suggestion.source, ai_run_id: suggestion.ai_run_id, workout: safe }),
        suggestion.id,
      );
    }
    // Sin guardar: así también lo ven las sugerencias anteriores y baja si después se anotó dolor o mal sueño.
    suggestion = { ...suggestion, workout: withStartingWeights(suggestion.workout, startingContext(ctx, withPlanDose(ctx.constraints, ctx.plan_dose ?? null))) };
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

  // Con perfil, el equipo de natación y los lugares de ejercicio salen de él (también en modos explícitos).
  let swimEquipment: string[] | undefined = rawInput.equipment;
  if (training) {
    const owned = training.equipment.natacion;
    swimEquipment = rawInput.equipment ? rawInput.equipment.filter((e) => owned.includes(e)) : [...owned];
  }
  let gymAllowed: Set<string> | undefined;
  if (targetKind === 'casa') gymAllowed = training ? allowedPlaces(training, 'casa') : new Set(['casa']);
  else if (targetKind === 'gym' && training) gymAllowed = allowedPlaces(training, 'gimnasio');

  const coachActivity =
    todayPlan?.coach &&
    ((targetKind === 'swim' && todayPlan.activity === 'natacion') ||
      (targetKind === 'gym' && todayPlan.activity === 'gimnasio'))
      ? todayPlan.activity
      : null;

  const protectShoulders = Boolean(
    training && ctx.tomorrow_plan?.activity === 'natacion' && (targetKind === 'gym' || targetKind === 'casa') && !coachActivity,
  );

  const combine = resolveCombine({ requested: rawInput.combine, plan: todayPlan, targetKind, coach: Boolean(coachActivity) });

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
    ...(protectShoulders ? { protectShoulders: true } : {}),
    ...(gymAllowed ? { allowedPlaces: gymAllowed } : {}),
    ...(rawInput.combine ? { combine: rawInput.combine } : {}),
  };
  // Con cardio, las pesas se arman para el tiempo que queda.
  const strengthMin = combine ? combineBudget(durationMin, combine).strengthMin : durationMin;
  const gymPrefs: SuggestPrefs = { ...prefs, duration_min: strengthMin };
  // El cardio va en su propio bloque: ni las plantillas ni la IA lo ven como pesas.
  const gymCatalog = strengthCatalog(ctx.catalog, ctx.readiness, ctx.constraints, ctx.beginner);

  // Natación sin entrenador: volumen según la última sesión sin entrenador (o mediana).
  const swimFactor = training ? swimVolumeFactor({ last: ctx.last_swim, holdProgress }) : 1;
  // En una semana de menos volumen se parte de la mediana: la última sesión ya venía recortada.
  const baseSwimM = training && ctx.last_swim && !(ctx.plan_dose && ctx.plan_dose.volume < 1 && ctx.readiness.median_swim_m != null) ? ctx.last_swim.distance_m : ctx.readiness.median_swim_m;
  const medianSwimM = baseSwimM != null && swimFactor !== 1
    ? Math.round(baseSwimM * swimFactor)
    : baseSwimM;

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
        send_off_s: b.send_off_s,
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
        rationale_es: plainRationale(aiRes.data.rationale_es, buildRationaleEs(ctx.readiness, dose, 'swim')),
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
    const gymOptions = filterGymTemplates(dose, gymPrefs, gymCatalog).slice(0, 4);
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
        ...(protectShoulders ? { protect_shoulders_for_tomorrow_swim: true } : {}),
        readiness: ctx.readiness,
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
        const hydrated: SuggestedGymExercise[] = [];
        for (const item of aiRes.data.exercises) {
          const cat = catalogMap.get(item.exercise_id);
          if (!cat) continue;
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
        const tplMatch = gymOptions.find((o) => o.template.id === aiRes.data.template_id);
        const totalSets = hydrated.reduce((s, e) => s + e.sets, 0);
        const candidate: SuggestedWorkout = {
          kind: 'gym',
          template_id: tplMatch?.template.id ?? gymOptions[0].template.id,
          title: aiRes.data.title,
          focus: tplMatch?.template.focus ?? 'completo',
          estimated_duration_min: Math.max(15, Math.min(75, Math.round(totalSets * 2.2))),
          target_rpe: aiRes.data.target_rpe,
          rationale_es: plainRationale(aiRes.data.rationale_es, buildRationaleEs(ctx.readiness, dose, 'gym')),
          gym_exercises: hydrated,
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
      cssPace100s: ctx.css_pace_100_s ?? null,
    };
    workout = buildDeterministicSuggestion(detOpts);
    source = 'deterministic';
    if (restFromPlan && workout.kind === 'rest') {
      workout = { ...workout, rationale_es: 'Hoy toca descanso según tu semana. Aprovecha para recuperarte.' };
    }
  }

  if (workout.kind === 'gym') {
    if (training) {
      workout = applyGymProgression(workout, {
        goal,
        durationMin: strengthMin,
        constraints: dose,
        history: ctx.gym_history,
        catalog: new Map(gymCatalog.map((e) => [e.id, e])),
        holdProgress,
        sessions: ctx.gym_sessions,
        allowedPlaces: gymAllowed,
        protectShoulders,
      });
    }
    workout = applyCombination(workout, {
      combine, durationMin, readiness: ctx.readiness, constraints: ctx.constraints, catalog: ctx.catalog,
      allowedPlaces: gymAllowed ?? placesFor(prefs.place ?? 'cualquiera'), sessions: ctx.cardio_history ?? [], holdProgress,
    });
    // El bloque de cardio puede subir el esfuerzo objetivo por encima de lo que pide el plan.
    workout = { ...workout, target_rpe: Math.min(workout.target_rpe, dose.rpe_max) };
    workout = withStartingWeights(workout, startingContext(ctx, dose));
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
    const prehabAllowed = gymAllowed ?? (
      training
        ? new Set(['casa', ...training.equipment.gimnasio, ...training.equipment.casa])
        : undefined
    );
    workout = {
      ...workout,
      prehab_block: buildShoulderPrehabBlock({ allowedPlaces: prehabAllowed, place: prefs.place }),
    };
  }

  if (training && ctx.tomorrow_plan && workout.kind !== 'coach' && workout.kind !== 'rest') {
    const note = tomorrowNote(ctx.tomorrow_plan, workout.activity ?? 'descanso');
    if (note) workout = { ...workout, tomorrow_note: note };
  }

  const id = newId();
  const createdAt = new Date().toISOString();
  const { allowedPlaces: _allowed, goal: _g, protectShoulders: _ps, noSwimFallback: _nsf, ...storedPrefs } = prefs;
  const inputJson = JSON.stringify({ prefs: storedPrefs, readiness: ctx.readiness, constraints: ctx.constraints, plan_key: ctx.plan_dose?.key ?? '' });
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
