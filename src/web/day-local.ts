import { localDb } from './db/local';
import { mondayOf } from '../shared/tdee';
import { sumNutrients, type Nutrients } from '../shared/nutrition';
import { mealError, type GramSource } from '../shared/kcal-range';
import { DEVICE_COLS, type DeviceMetrics } from '../shared/workout-metrics';
import { loadNightSummary, type NightSummary } from './sleep-night';
import type { WeeklyBuffer } from '../shared/targets';

/** Constructor del día sin red: lo guardado en el teléfono + la última caché del servidor. */

export type MealSummary = {
  id: string;
  slot: string;
  eaten_at: string;
  photo_key: string | null;
  kcal: number;
  protein_g: number;
  items: string[];
  kcal_err?: number;
};
export type WaterLog = { id: string; ml: number; logged_at: string };
export type Day = {
  date: string;
  consumed: Nutrients;
  water_ml: number;
  sodium_incomplete?: boolean; // falta en respuestas guardadas por versiones anteriores
  active_kcal?: number | null;
  active_extra_kcal?: number;
  steps?: number | null;
  active_min?: number;
  sessions_week?: number;
  water_logs?: WaterLog[];
  targets: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number } | null;
  remaining: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  reason?: string;
  avg7: { kcal: number; protein_g: number };
  wellness: {
    hooper: number | null;
    sleep_h: number | null;
    sleep_quality?: number | null;
    mood?: number | null;
    mood_note?: string | null;
    stress?: number | null;
    fatigue?: number | null;
    resting_hr?: number | null;
    hrv_ms?: number | null;
    spo2_pct?: number | null;
  } | null;
  sleep_night?: NightSummary | null; // fases y puntuación desde la base local
  meals?: MealSummary[];
  workouts?: ({
    id: string;
    kind: string;
    title?: string | null;
    notes?: string | null;
    stroke?: string | null;
    duration_min: number;
    rpe: number | null;
    kcal_net: number | null;
    distance_m?: number | null;
  } & DeviceMetrics)[];
  workout_suggestion?: {
    id: string;
    kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach' | 'sport';
    title: string;
    summary: string;
    accepted: number | null;
  } | null;
  planned_projection?: { active: boolean; label: string; exercise_kcal: number } | null;
  fueling_tip?: string | null;
  weekly_buffer?: WeeklyBuffer | null;
  kcal_note?: 'embarazo';
};

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Metas del último día anterior guardado: un día sin caché no debe parecer un perfil incompleto. */
async function lastKnownTargets(date: string): Promise<Day['targets']> {
  const prev = await localDb.meta
    .where('key')
    .between('day:', `day:${date}`, true, false)
    .reverse()
    .filter((r) => (r.value as Day | undefined)?.targets != null)
    .first();
  return (prev?.value as Day | undefined)?.targets ?? null;
}

/** Sin red: suma lo guardado en el teléfono y reutiliza las últimas metas conocidas del día. */
export async function localDay(date: string): Promise<{ day: Day; hasData: boolean }> {
  const rawMeals = (await localDb.table('meal').where('local_date').equals(date).toArray()).filter(
    (m) => !m.deleted_at,
  );
  const mealIds = rawMeals.map((m) => String(m.id));
  const rawItems =
    mealIds.length > 0
      ? (await localDb.table('meal_item').where('meal_id').anyOf(mealIds).toArray()).filter((i) => !i.deleted_at)
      : [];
  const foodIds = [
    ...new Set(rawItems.map((i) => i.food_id).filter((id): id is string => typeof id === 'string' && id.length > 0)),
  ];
  const recIds = [
    ...new Set(rawItems.map((i) => i.recipe_id).filter((id): id is string => typeof id === 'string' && id.length > 0)),
  ];
  const ingredientIds =
    recIds.length > 0
      ? (await localDb.table('recipe_item').where('recipe_id').anyOf(recIds).toArray())
          .filter((i) => !i.deleted_at)
          .map((i) => String(i.food_id))
      : [];
  const eatenIds = [...new Set([...foodIds, ...ingredientIds])];
  const foodRows = new Map(
    (eatenIds.length > 0 ? await localDb.foods.where('id').anyOf(eatenIds).toArray() : []).map((f) => [f.id, f]),
  );
  const recMap = new Map(
    (recIds.length > 0 ? await localDb.table('recipe').where('id').anyOf(recIds).toArray() : []).map((r) => [
      r.id,
      String(r.name),
    ]),
  );

  const meals: MealSummary[] = rawMeals
    .sort((a, b) => String(a.eaten_at).localeCompare(String(b.eaten_at)))
    .map((m) => {
      const its = rawItems.filter((i) => i.meal_id === m.id);
      return {
        id: String(m.id),
        slot: String(m.slot),
        eaten_at: String(m.eaten_at),
        photo_key: (m.photo_key as string | null) ?? null,
        kcal: Math.round(its.reduce((s, i) => s + Number(i.kcal ?? 0), 0)),
        protein_g: round1(its.reduce((s, i) => s + Number(i.protein_g ?? 0), 0)),
        items: its.map(
          (i) =>
            (foodRows.get(String(i.food_id))?.name_es as string | undefined) ??
            recMap.get(String(i.recipe_id)) ??
            'Alimento',
        ),
        // Mismo cálculo que el servidor, con lo guardado en el teléfono.
        kcal_err: mealError(
          its.map((i) => ({
            kcal: Number(i.kcal ?? 0),
            grams: Number(i.grams ?? 0),
            ai_grams: i.ai_grams ?? null,
            ai_confidence: i.ai_confidence ?? null,
            cal_factor: i.cal_factor ?? null,
            grams_source: (i.grams_source as GramSource | undefined) ?? null,
          })),
          m.input_mode as string | undefined,
        ),
      };
    });

  const waterRows = (await localDb.table('water_log').where('local_date').equals(date).toArray())
    .filter((w) => !w.deleted_at)
    .sort((a, b) => String(a.logged_at).localeCompare(String(b.logged_at)))
    .map((w) => ({ id: String(w.id), ml: Number(w.ml), logged_at: String(w.logged_at) }));

  const workouts = (await localDb.table('workout').where('local_date').equals(date).toArray())
    .filter((w) => !w.deleted_at)
    .map((w) => ({
      id: String(w.id),
      kind: String(w.kind),
      title: w.title == null ? null : String(w.title),
      notes: w.notes == null ? null : String(w.notes),
      stroke: w.stroke == null ? null : String(w.stroke),
      duration_min: Number(w.duration_min),
      rpe: w.rpe == null ? null : Number(w.rpe),
      kcal_net: w.kcal_net == null ? null : Number(w.kcal_net),
      distance_m: w.distance_m == null ? null : Number(w.distance_m),
      ...(Object.fromEntries(DEVICE_COLS.map((c) => [c, w[c] ?? null])) as DeviceMetrics),
    }));

  const sessionsWeek = await localDb
    .table('workout')
    .where('local_date')
    .between(mondayOf(date), date, true, true)
    .filter((w) => !w.deleted_at)
    .count();

  const localWellness = await localDb.table('wellness').get(date);
  const cached = (await localDb.meta.get(`day:${date}`))?.value as Day | undefined;
  const cachedSugg = (await localDb.meta.get(`day_suggestion:${date}`))?.value as Day['workout_suggestion'] | undefined;
  const numOpt = (v: unknown) => (v == null ? null : Number(v));
  const wellness =
    localWellness && !localWellness.deleted_at
      ? {
          hooper: numOpt(localWellness.hooper),
          sleep_h: numOpt(localWellness.sleep_h),
          sleep_quality: numOpt(localWellness.sleep_quality),
          mood: numOpt(localWellness.mood),
          mood_note: typeof localWellness.mood_note === 'string' ? localWellness.mood_note : null,
          stress: numOpt(localWellness.stress),
          fatigue: numOpt(localWellness.fatigue),
          resting_hr: numOpt(localWellness.resting_hr),
          hrv_ms: numOpt(localWellness.hrv_ms),
          spo2_pct: numOpt(localWellness.spo2_pct),
        }
      : (cached?.wellness ?? null);

  const consumed = sumNutrients(rawItems as unknown as Nutrients[]);
  // Si el alimento no está guardado en el teléfono, vale lo que dijo la última respuesta del servidor.
  const sodiumIncomplete = eatenIds.some((id) => {
    const sodium = foodRows.get(id)?.sodium_mg;
    return sodium === undefined ? cached?.sodium_incomplete === true : sodium === null;
  });
  const profile = await localDb.table('profile').get('profile');
  const profileReady = Boolean(profile?.sex && profile.height_cm && profile.birth_date);
  const incomplete = cached?.reason === 'perfil_incompleto' && !profileReady;
  const targets = cached?.targets ?? (incomplete ? null : await lastKnownTargets(date));
  const remaining = targets && {
    kcal: targets.kcal - consumed.kcal,
    protein_g: targets.protein_g - consumed.protein_g,
    carbs_g: targets.carbs_g - consumed.carbs_g,
    fat_g: targets.fat_g - consumed.fat_g,
  };
  const sleepNight = await loadNightSummary(date);
  const day: Day = {
    date,
    consumed,
    targets,
    remaining,
    ...(incomplete ? { reason: 'perfil_incompleto' } : {}),
    sodium_incomplete: sodiumIncomplete,
    water_ml: waterRows.reduce((s, w) => s + w.ml, 0),
    water_logs: waterRows,
    meals,
    workouts,
    steps: cached?.steps ?? null,
    active_kcal: cached?.active_kcal ?? null,
    active_extra_kcal: cached?.active_extra_kcal ?? 0,
    sessions_week: sessionsWeek,
    avg7: cached?.avg7 ?? { kcal: 0, protein_g: 0 },
    wellness,
    sleep_night: sleepNight,
    workout_suggestion: cachedSugg ?? cached?.workout_suggestion ?? null,
    planned_projection: cached?.planned_projection ?? null,
    fueling_tip: cached?.fueling_tip ?? null,
    weekly_buffer: cached?.weekly_buffer ?? null,
    kcal_note: cached?.kcal_note,
  };
  const hasData =
    !!cached ||
    meals.length > 0 ||
    workouts.length > 0 ||
    waterRows.length > 0 ||
    wellness != null ||
    sleepNight != null;
  return { day, hasData };
}
