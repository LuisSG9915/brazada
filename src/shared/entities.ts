import { ROUTINE_JSON_MAX, ROUTINE_NAME_MAX, parseRoutineExercises } from './routines';
import { HABIT_KINDS, HABIT_NAME_MAX, HABIT_SOURCES, HABIT_UNIT_MAX, HABIT_VALUE_MAX, habitValid } from './habits';
import { z } from 'zod';
import { isLocalDate } from './dates';
import { AI_NAME_MAX } from './entity-constants';
import { GRAMS_MIN, GRAMS_MAX } from './nutrition';
import { GRAM_SOURCES } from './kcal-range';
import { INTENSE_IDS } from './breath/intense';
import { PATTERN_IDS } from './breath/patterns';
import { parseCustomPhases, PHASE_LIMITS } from './breath/phases';
import { PROGRAM_DAYS_RE, PROGRAM_IDS } from './programs';
import { GOAL_KINDS, goalShapeError } from './goals';
import { WEEK_GOAL_KINDS, WEEK_GOAL_TEXT_MAX, weekGoalValid } from './week-goals';
import type { SyncTable } from '../worker/db/scoped';

const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

/** Valida marca de tiempo ISO-8601 con zona horaria y fecha real parseable. */
export function isIsoDateTime(s: string): boolean {
  if (!ISO_DATETIME_RE.test(s)) return false;
  if (!isLocalDate(s.slice(0, 10))) return false;
  return Number.isFinite(Date.parse(s));
}

// Solo tipos de worker: este archivo también lo importa el navegador.
const id = z.string().min(1).max(64);
const date = z.string().refine(isLocalDate, { message: 'fecha_invalida' });
const iso = z.string().refine(isIsoDateTime, { message: 'iso_invalido' });
const num = z.number().finite();
const opt = <T extends z.ZodType>(s: T) => s.nullish();
const scale7 = z.number().int().min(1).max(7);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const sourceStr = z.string().min(1).max(32).default('manual');
const sleepStageTuple = z.tuple([z.enum(['awake', 'rem', 'light', 'deep']), iso, iso]);
const sleepStagesSchema = z.array(sleepStageTuple).max(400);
const sleepStagesJson = z
  .string()
  .max(32_000)
  .refine(
    (s) => {
      try {
        return sleepStagesSchema.safeParse(JSON.parse(s)).success;
      } catch {
        return false;
      }
    },
    { message: 'sleep_stages_invalido' },
  );

const nutrients = {
  kcal: opt(num),
  protein_g: opt(num),
  carbs_g: opt(num),
  fat_g: opt(num),
  fiber_g: opt(num),
  sodium_mg: opt(num),
  potassium_mg: opt(num),
  magnesium_mg: opt(num),
  calcium_mg: opt(num),
  iron_mg: opt(num),
};

export const mealSchema = z.object({
  id,
  local_date: opt(date), // derivado en servidor
  eaten_at: iso,
  slot: z.enum(['desayuno', 'colacion_am', 'comida', 'colacion_pm', 'cena', 'post_entreno']),
  input_mode: z.enum(['text', 'photo', 'voice', 'barcode', 'repeat', 'favorite', 'manual']),
  raw_input: opt(z.string().max(4000)),
  photo_key: opt(z.string().max(256)),
  cooking_method: opt(z.string().max(64)),
  ai_run_id: opt(z.string().max(64)),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const mealItemSchema = z
  .object({
    id,
    meal_id: id,
    food_id: opt(id),
    recipe_id: opt(id),
    grams: num.min(GRAMS_MIN).max(GRAMS_MAX),
    ai_grams: opt(num.min(0).max(10_000)),
    ai_confidence: opt(num.min(0).max(1)),
    /** Factor de calibración aplicado al proponer los gramos (null = sin calibrar). */
    cal_factor: opt(num.min(0.5).max(2)),
    /** De dónde salieron los gramos (null = fila anterior: se deduce). */
    grams_source: opt(z.enum(GRAM_SOURCES)),
    /** Nombre y alimento que la IA propuso primero (null = fila anterior o alimento que no vino de la IA). */
    ai_name: opt(z.string().max(AI_NAME_MAX)),
    ai_food_id: opt(id),
    ...nutrients, // derivados en servidor
    updated_at: iso,
    deleted_at: opt(iso),
  })
  .refine((d) => (d.food_id != null) !== (d.recipe_id != null), { message: 'exactamente uno de food_id o recipe_id' });

export const recipeSchema = z.object({
  id,
  name: z.string().min(1).max(200),
  yield_g: num.positive().max(100_000),
  is_combo: opt(z.number().int().min(0).max(1)),
  notes: opt(z.string().max(2000)),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const recipeItemSchema = z.object({
  id,
  recipe_id: id,
  food_id: id,
  grams: num.min(GRAMS_MIN).max(GRAMS_MAX),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const waterLogSchema = z.object({
  id,
  local_date: date,
  ml: z.number().int().min(1).max(10_000),
  logged_at: iso,
  updated_at: iso,
  deleted_at: opt(iso),
});

export const workoutSchema = z.object({
  id,
  local_date: date,
  started_at: opt(iso),
  kind: z.enum(['swim', 'gym', 'other']),
  stroke: opt(z.string().max(32)),
  duration_min: num.positive().max(1440),
  moving_min: opt(num.min(0).max(1440)),
  distance_m: opt(num.min(0).max(500_000)),
  avg_hr: opt(z.number().int().min(30).max(250)),
  swolf: opt(num.positive().max(200)),
  rpe: opt(num.min(1).max(10)),
  load_srpe: opt(num), // derivado
  kcal_net: opt(num), // derivado
  kcal_device: opt(num.min(0).max(15_000)),
  activity: opt(z.enum(['natacion', 'fuerza', 'casa', 'caminata', 'carrera', 'bici', 'futbol', 'cardio', 'otro'])),
  max_hr: opt(z.number().int().min(30).max(250)),
  steps: opt(z.number().int().min(0).max(200_000)),
  avg_cadence_spm: opt(z.number().int().min(0).max(300)),
  ascent_m: opt(num.min(0).max(30_000)),
  descent_m: opt(num.min(0).max(30_000)),
  aerobic_te: opt(num.min(0).max(5)),
  anaerobic_te: opt(num.min(0).max(5)),
  vo2max: opt(num.min(10).max(100)),
  recovery_h: opt(num.min(0).max(200)),
  hr_zones: opt(z.string().max(200)), // JSON [z1..z5] en minutos
  source: sourceStr,
  external_id: opt(z.string().max(128)),
  /** Entreno del reloj que se unió a este (su fila queda borrada); '' = la persona deshizo la unión. */
  watch_id: opt(z.string().max(64)),
  /** Nombre de la rutina con que se hizo. */
  title: opt(z.string().trim().max(120)),
  notes: opt(z.string().max(2000)),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const swimSetSchema = z.object({
  id,
  workout_id: id,
  ord: z.number().int().min(0).max(500),
  block: opt(z.enum(['calentamiento', 'tecnica', 'principal', 'afloje'])),
  reps: z.number().int().min(1).max(200),
  distance_m: z.number().int().min(1).max(50_000),
  stroke: opt(z.enum(['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'])),
  send_off_s: opt(z.number().int().min(1).max(3600)),
  rest_s: opt(z.number().int().min(0).max(3600)),
  equipment: opt(z.string().max(200)),
  avg_pace_100_s: opt(z.number().int().min(1).max(3600)),
  notes: opt(z.string().max(1000)),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const gymSetSchema = z.object({
  id,
  workout_id: id,
  ord: z.number().int().min(0).max(500),
  exercise_id: id,
  reps: opt(z.number().int().min(1).max(1000)),
  weight_kg: opt(num.min(0).max(1000)),
  rir: opt(z.number().int().min(0).max(10)),
  rpe: opt(num.min(1).max(10)),
  /** Sin bloque = serie de pesas. Los bloques cronometrados usan duration_s y dejan reps, peso y RIR en null. */
  block: opt(z.enum(['calentamiento', 'principal', 'cardio'])),
  duration_s: opt(z.number().int().min(1).max(3600)),
  /** Intervalos recetados del bloque de cardio, no los hechos. */
  rounds: opt(z.number().int().min(1).max(60)),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const wellnessSchema = z.object({
  local_date: date,
  sleep_h: opt(num.min(0).max(24)),
  bed_time: opt(hhmm),
  wake_time: opt(hhmm),
  deep_min: opt(z.number().int().min(0).max(1440)),
  rem_min: opt(z.number().int().min(0).max(1440)),
  light_min: opt(z.number().int().min(0).max(1440)),
  awake_min: opt(z.number().int().min(0).max(1440)),
  awakenings: opt(z.number().int().min(0).max(200)),
  sleep_stages: opt(sleepStagesJson),
  sleep_quality: opt(scale7),
  fatigue: opt(scale7),
  stress: opt(scale7),
  soreness: opt(scale7),
  hooper: opt(z.number().int()), // derivado
  resting_hr: opt(z.number().int().min(20).max(250)),
  hrv_ms: opt(num.min(0).max(500)),
  spo2_pct: opt(num.min(50).max(100)),
  /** Ánimo que reporta la persona (1 = muy mal … 5 = muy bien); no lo mide el reloj. */
  mood: opt(z.number().int().min(1).max(5)),
  mood_note: opt(z.string().max(2000)),
  pain_regions: opt(z.string().max(2000)),
  source: sourceStr,
  updated_at: iso,
  deleted_at: opt(iso),
});

export const bodyMetricSchema = z.object({
  id,
  local_date: date,
  weight_kg: opt(num.min(20).max(400)),
  waist_cm: opt(num.min(30).max(300)),
  hip_cm: opt(num.min(30).max(300)),
  chest_cm: opt(num.min(30).max(300)),
  arm_cm: opt(num.min(10).max(100)),
  thigh_cm: opt(num.min(20).max(200)),
  source: sourceStr,
  updated_at: iso,
  deleted_at: opt(iso),
});

/**
 * Un día del ciclo menstrual: flujo 0 (nada) a 4 (mucho), síntomas como JSON de claves
 * y notas. Dato sensible: mismas reglas de user_id, sync, exportación y borrado.
 */
export const cycleLogSchema = z.object({
  id,
  local_date: date,
  flow: opt(z.number().int().min(0).max(4)),
  symptoms: opt(z.string().max(2000)),
  notes: opt(z.string().max(2000)),
  updated_at: iso,
  deleted_at: opt(iso),
});

/** Sesión de respiración o descanso registrada al completarla (sin audio licenciado). */
export const practiceLogSchema = z.object({
  id,
  local_date: date,
  kind: z.enum(['respiracion', 'descanso']),
  pattern: z.enum([...PATTERN_IDS, ...INTENSE_IDS]),
  minutes: num.positive().max(60),
  /** Duración real de la sesión, en segundos. */
  duration_sec: opt(z.number().int().min(1).max(3600)),
  cycles: opt(z.number().int().min(0).max(1000)),
  /** Ritmo del patrón guiado (resp/min): no es una medición del cuerpo. */
  rate_guided: opt(num.positive().max(30)),
  mood_before: opt(z.number().int().min(1).max(5)),
  mood_after: opt(z.number().int().min(1).max(5)),
  trigger_context: opt(z.enum(['manual', 'post_workout', 'sleep', 'sos', 'night'])),
  /** Fases propias (solo `pattern: 'libre'`), JSON acotado: ver `breath/phases.ts`. */
  custom_phases: opt(
    z
      .string()
      .max(PHASE_LIMITS.maxJsonChars)
      .refine((s) => parseCustomPhases(s) !== null, { message: 'custom_phases_invalido' }),
  ),
  logged_at: iso,
  updated_at: iso,
  deleted_at: opt(iso),
});

/** Medicamento o suplemento propio. Dosis y horario son texto libre/HH:MM; no hay revisión de interacciones. */
export const medicationSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  dose: opt(z.string().trim().max(60)),
  kind: z.enum(['medicamento', 'suplemento']),
  time_hhmm: opt(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
  status: z.enum(['activo', 'archivado']).default('activo'),
  updated_at: iso,
  deleted_at: opt(iso),
});

/** «Tomado» de un medicamento en un día (id = `${medication_id}_${local_date}`). */
export const medicationLogSchema = z.object({
  id,
  medication_id: id,
  local_date: date,
  taken_at: iso,
  updated_at: iso,
  deleted_at: opt(iso),
});

/** «Día completo»: la fila viva es la marca (id = `dayStatusId(local_date)`). */
export const dayStatusSchema = z.object({
  id,
  local_date: date,
  updated_at: iso,
  deleted_at: opt(iso),
});

/** Meta medible: el avance no se guarda, se calcula desde los registros (shared/goals.ts). */
export const goalSchema = z
  .object({
    id,
    kind: z.enum(GOAL_KINDS),
    metric: opt(z.string().max(20)),
    exercise_id: opt(id),
    target_value: num,
    target_reps: opt(z.number().int().min(1).max(100)),
    target_weeks: opt(z.number().int().min(1).max(52)),
    start_value: num.min(0).max(100_000),
    start_date: date,
    target_date: opt(date),
    completed_at: opt(iso),
    updated_at: iso,
    deleted_at: opt(iso),
  })
  .refine((g) => goalShapeError(g) == null, { message: 'meta_invalida' });

/** Meta de una semana: las medibles se cuentan desde los registros (shared/week-goals.ts); `done` solo aplica a las de texto. */
export const weekGoalSchema = z
  .object({
    id,
    week_start: date,
    kind: z.enum(WEEK_GOAL_KINDS),
    target: opt(z.number().int().min(1).max(14)),
    threshold: opt(num),
    text: opt(z.string().max(WEEK_GOAL_TEXT_MAX)),
    done: z.number().int().min(0).max(1).default(0),
    updated_at: iso,
    deleted_at: opt(iso),
  })
  .refine((g) => weekGoalValid(g), { message: 'meta_invalida' });

export const habitSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(HABIT_NAME_MAX),
    kind: z.enum(HABIT_KINDS),
    target: opt(num),
    unit: opt(z.string().trim().max(HABIT_UNIT_MAX)),
    source: z.enum(HABIT_SOURCES).default('manual'),
    status: z.enum(['activo', 'archivado']).default('activo'),
    updated_at: iso,
    deleted_at: opt(iso),
  })
  .refine((h) => habitValid(h), { message: 'habito_invalido' });

export const habitLogSchema = z.object({
  id,
  habit_id: id,
  local_date: date,
  value: num.min(0).max(HABIT_VALUE_MAX),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const routineSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(ROUTINE_NAME_MAX),
    exercises: z.string().max(ROUTINE_JSON_MAX),
    updated_at: iso,
    deleted_at: opt(iso),
  })
  .refine((r) => parseRoutineExercises(r.exercises) != null, { message: 'rutina_invalida' });

export const planSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  goal: opt(z.enum(['perder', 'mantener', 'recomposicion', 'ganar', 'rendimiento'])),
  start_date: date,
  weeks: z.number().int().min(1).max(12),
  days_per_week: z.number().int().min(1).max(7),
  status: z.enum(['activo', 'archivado']).default('activo'),
  program: opt(z.enum(PROGRAM_IDS)),
  program_days: opt(z.string().regex(PROGRAM_DAYS_RE)),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const profileSchema = z.object({
  sex: opt(z.enum(['M', 'F'])),
  birth_date: opt(date),
  height_cm: opt(num.min(50).max(260)),
  goal: opt(z.enum(['perder', 'mantener', 'recomposicion', 'ganar', 'rendimiento'])),
  protein_g_per_kg: num.min(0.5).max(4).default(1.8),
  pool_length_m: z.number().int().min(1).max(200).default(25),
  plate_diameter_cm: opt(num.min(5).max(60)),
  mascot_name: opt(z.string().trim().min(1).max(20)),
  detail_mode: opt(z.number().int().min(0).max(1)), // 0/1: D1 no tiene booleanos
  movement_profile: opt(z.enum(['sedentario', 'gym', 'deporte'])),
  ed_screen_positive: opt(z.number().int().min(0).max(1)),
  ed_screen_at: opt(iso),
  health_disclaimer_at: opt(iso),
  health_consent_at: opt(iso),
  health_consent_version: opt(z.string().max(20)),
  allergies: opt(z.string().max(500)),
  conditions: opt(z.string().max(500)),
  medications: opt(z.string().max(300)),
  updated_at: iso,
});

/** Perfil guardado en el teléfono: puede faltar cualquier campo. */
export type ProfileData = Partial<z.infer<typeof profileSchema>>;

export const ENTITY_SCHEMAS = {
  meal: mealSchema,
  meal_item: mealItemSchema,
  recipe: recipeSchema,
  recipe_item: recipeItemSchema,
  water_log: waterLogSchema,
  workout: workoutSchema,
  swim_set: swimSetSchema,
  gym_set: gymSetSchema,
  wellness: wellnessSchema,
  body_metric: bodyMetricSchema,
  profile: profileSchema,
  plan: planSchema,
  cycle_log: cycleLogSchema,
  practice_log: practiceLogSchema,
  medication: medicationSchema,
  medication_log: medicationLogSchema,
  day_status: dayStatusSchema,
  goal: goalSchema,
  week_goal: weekGoalSchema,
  habit: habitSchema,
  habit_log: habitLogSchema,
  routine: routineSchema,
} as const;

export { AI_NAME_MAX, KEEP_IF_NULL } from './entity-constants';
export type EntityName = keyof typeof ENTITY_SCHEMAS;

export const ENTITY_TABLE: Record<EntityName, SyncTable> = {
  meal: 'meals',
  meal_item: 'meal_items',
  recipe: 'recipes',
  recipe_item: 'recipe_items',
  water_log: 'water_logs',
  workout: 'workouts',
  swim_set: 'swim_sets',
  gym_set: 'gym_sets',
  wellness: 'wellness',
  body_metric: 'body_metrics',
  profile: 'profiles',
  plan: 'plans',
  cycle_log: 'cycle_logs',
  practice_log: 'practice_logs',
  medication: 'medications',
  medication_log: 'medication_logs',
  day_status: 'day_status',
  goal: 'goals',
  week_goal: 'week_goals',
  habit: 'habits',
  habit_log: 'habit_logs',
  routine: 'routines',
};

export type Mutation = {
  id: string;
  entity: EntityName;
  op: 'upsert' | 'delete';
  data: Record<string, unknown>;
  updated_at: string;
};
