import { z } from 'zod';
import { GRAMS_MIN, GRAMS_MAX } from './nutrition';
import type { SyncTable } from '../worker/db/scoped';

// Solo tipos de worker: este archivo también lo importa el navegador.
const id = z.string().min(1).max(64);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T/);
const num = z.number().finite();
const opt = <T extends z.ZodType>(s: T) => s.nullish();
const scale7 = z.number().int().min(1).max(7);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const nutrients = {
  kcal: opt(num), protein_g: opt(num), carbs_g: opt(num), fat_g: opt(num), fiber_g: opt(num),
  sodium_mg: opt(num), potassium_mg: opt(num), magnesium_mg: opt(num), calcium_mg: opt(num), iron_mg: opt(num),
};

export const mealSchema = z.object({
  id,
  local_date: opt(date), // derivado en servidor
  eaten_at: iso,
  slot: z.enum(['desayuno', 'colacion_am', 'comida', 'colacion_pm', 'cena', 'post_entreno']),
  input_mode: z.enum(['text', 'photo', 'voice', 'barcode', 'repeat', 'favorite', 'manual']),
  raw_input: opt(z.string()),
  photo_key: opt(z.string()),
  cooking_method: opt(z.string()),
  ai_run_id: opt(z.string()),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const mealItemSchema = z.object({
  id,
  meal_id: id,
  food_id: opt(id),
  recipe_id: opt(id),
  grams: num.min(GRAMS_MIN).max(GRAMS_MAX),
  ai_grams: opt(num),
  ai_confidence: opt(num),
  ...nutrients, // derivados en servidor
  updated_at: iso,
  deleted_at: opt(iso),
}).refine((d) => d.food_id != null || d.recipe_id != null, { message: 'food_id o recipe_id' });

export const recipeSchema = z.object({
  id,
  name: z.string().min(1),
  yield_g: num.positive(),
  notes: opt(z.string()),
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
  ml: z.number().int(),
  logged_at: iso,
  updated_at: iso,
  deleted_at: opt(iso),
});

export const workoutSchema = z.object({
  id,
  local_date: date,
  started_at: opt(iso),
  kind: z.enum(['swim', 'gym', 'other']),
  stroke: opt(z.string()),
  duration_min: num,
  moving_min: opt(num),
  distance_m: opt(num),
  avg_hr: opt(z.number().int()),
  swolf: opt(num),
  rpe: opt(num.min(1).max(10)),
  load_srpe: opt(num), // derivado
  kcal_net: opt(num), // derivado
  kcal_device: opt(num),
  activity: opt(z.enum(['natacion', 'fuerza', 'casa', 'caminata', 'carrera', 'bici', 'otro'])),
  max_hr: opt(z.number().int().min(30).max(250)),
  steps: opt(z.number().int().min(0)),
  avg_cadence_spm: opt(z.number().int().min(0).max(300)),
  ascent_m: opt(num.min(0)),
  descent_m: opt(num.min(0)),
  aerobic_te: opt(num.min(0).max(5)),
  anaerobic_te: opt(num.min(0).max(5)),
  vo2max: opt(num.min(10).max(100)),
  recovery_h: opt(num.min(0).max(200)),
  hr_zones: opt(z.string().max(200)), // JSON [z1..z5] en minutos
  source: z.string().default('manual'),
  external_id: opt(z.string()),
  notes: opt(z.string()),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const swimSetSchema = z.object({
  id,
  workout_id: id,
  ord: z.number().int(),
  block: opt(z.enum(['calentamiento', 'tecnica', 'principal', 'afloje'])),
  reps: z.number().int(),
  distance_m: z.number().int(),
  stroke: opt(z.enum(['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'])),
  send_off_s: opt(z.number().int()),
  rest_s: opt(z.number().int()),
  equipment: opt(z.string()),
  avg_pace_100_s: opt(z.number().int()),
  notes: opt(z.string()),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const gymSetSchema = z.object({
  id,
  workout_id: id,
  ord: z.number().int(),
  exercise_id: id,
  reps: opt(z.number().int()),
  weight_kg: opt(num),
  rir: opt(z.number().int()),
  rpe: opt(num),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const wellnessSchema = z.object({
  local_date: date,
  sleep_h: opt(num.min(0).max(24)),
  bed_time: opt(hhmm),
  wake_time: opt(hhmm),
  sleep_quality: opt(scale7),
  fatigue: opt(scale7),
  stress: opt(scale7),
  soreness: opt(scale7),
  hooper: opt(z.number().int()), // derivado
  resting_hr: opt(z.number().int()),
  hrv_ms: opt(num),
  pain_regions: opt(z.string()),
  source: z.string().default('manual'),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const bodyMetricSchema = z.object({
  id,
  local_date: date,
  weight_kg: opt(num),
  waist_cm: opt(num),
  source: z.string().default('manual'),
  updated_at: iso,
  deleted_at: opt(iso),
});

export const profileSchema = z.object({
  sex: opt(z.enum(['M', 'F'])),
  birth_date: opt(date),
  height_cm: opt(num),
  goal: opt(z.enum(['perder', 'mantener', 'recomposicion', 'ganar', 'rendimiento'])),
  protein_g_per_kg: num.default(1.8),
  pool_length_m: z.number().int().default(25),
  plate_diameter_cm: opt(num),
  updated_at: iso,
});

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
} as const;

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
};

export type Mutation = {
  id: string;
  entity: EntityName;
  op: 'upsert' | 'delete';
  data: Record<string, unknown>;
  updated_at: string;
};
