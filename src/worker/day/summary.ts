import { scoped } from '../db/scoped';
import { addDays, ageOn } from '../../shared/dates';
import { NUTRIENT_KEYS, sumNutrients, type Nutrients } from '../../shared/nutrition';
import { dailyTargets, type Goal, type Sex, type WorkoutKind } from '../../shared/targets';
import { summarizeWorkoutSuggestion } from '../suggestions/suggest';
import { DEVICE_COLS, type DeviceMetrics } from '../../shared/workout-metrics';

export type DaySummary = {
  date: string;
  consumed: Nutrients;
  water_ml: number;
  water_logs: { id: string; ml: number; logged_at: string }[];
  targets: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; water_ml: number } | null;
  reason?: 'perfil_incompleto';
  remaining: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  avg7: { kcal: number; protein_g: number };
  meals: { id: string; slot: string; eaten_at: string; photo_key: string | null; kcal: number; protein_g: number; items: string[] }[];
  workouts: ({ id: string; kind: WorkoutKind; stroke: string | null; distance_m: number | null; duration_min: number; rpe: number | null; load_srpe: number | null; kcal_net: number | null; activity: string | null } & DeviceMetrics)[];
  wellness: { hooper: number | null; sleep_h: number | null; sleep_quality: number | null } | null;
  weight_kg: number | null;
  workout_suggestion: { id: string; kind: 'swim' | 'gym' | 'rest' | 'walk' | 'coach'; title: string; summary: string; accepted: number | null } | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const NUTRIENT_SUMS = NUTRIENT_KEYS.map((k) => `COALESCE(SUM(mi.${k}),0) AS ${k}`).join(', ');

type ProfileRow = { sex: Sex | null; birth_date: string | null; height_cm: number | null; goal: Goal | null; protein_g_per_kg: number };
type MealRow = {
  id: string; slot: string; eaten_at: string; photo_key: string | null;
  kcal: number | null; protein_g: number | null; item_name: string | null;
};

export async function daySummary(db: D1Database, userId: string, date: string): Promise<DaySummary> {
  const q = scoped(db, userId);

  const perDay = await q.all<Nutrients & { local_date: string }>(
    `SELECT m.local_date, ${NUTRIENT_SUMS}
       FROM meal_items mi JOIN meals m ON m.id = mi.meal_id
      WHERE mi.user_id = :uid AND m.user_id = :uid AND mi.deleted_at IS NULL AND m.deleted_at IS NULL
        AND m.local_date BETWEEN ? AND ?
      GROUP BY m.local_date`,
    addDays(date, -6), date,
  );
  const today = perDay.find((d) => d.local_date === date);
  const consumed = sumNutrients(today ? [today] : []);
  const avg7 = perDay.length
    ? {
        kcal: Math.round(perDay.reduce((s, d) => s + d.kcal, 0) / perDay.length),
        protein_g: round1(perDay.reduce((s, d) => s + d.protein_g, 0) / perDay.length),
      }
    : { kcal: 0, protein_g: 0 };

  const waterLogs = await q.all<{ id: string; ml: number; logged_at: string }>(
    'SELECT id, ml, logged_at FROM water_logs WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL ORDER BY logged_at, id', date,
  );
  const waterMl = waterLogs.reduce((s, r) => s + r.ml, 0);
  const mealRows = await q.all<MealRow>(
    `SELECT m.id, m.slot, m.eaten_at, m.photo_key,
            mi.kcal, mi.protein_g, COALESCE(f.name_es, r.name) AS item_name
       FROM meals m
       LEFT JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
       LEFT JOIN foods f ON f.id = mi.food_id
       LEFT JOIN recipes r ON r.id = mi.recipe_id
      WHERE m.user_id = :uid AND m.local_date = ? AND m.deleted_at IS NULL
      ORDER BY m.eaten_at, m.id, mi.id`, date,
  );
  const mealMap = new Map<string, { id: string; slot: string; eaten_at: string; photo_key: string | null; kcal: number; protein_g: number; items: string[] }>();
  for (const r of mealRows) {
    const m = mealMap.get(r.id) ?? { id: r.id, slot: r.slot, eaten_at: r.eaten_at, photo_key: r.photo_key, kcal: 0, protein_g: 0, items: [] };
    if (r.kcal != null) m.kcal += r.kcal;
    if (r.protein_g != null) m.protein_g += r.protein_g;
    if (r.item_name) m.items.push(r.item_name);
    mealMap.set(r.id, m);
  }
  const meals = [...mealMap.values()].map((m) => ({ ...m, kcal: Math.round(m.kcal), protein_g: round1(m.protein_g) }));
  const workouts = await q.all<{
    id: string; kind: WorkoutKind; stroke: string | null; distance_m: number | null; duration_min: number; moving_min: number | null;
    rpe: number | null; load_srpe: number | null; kcal_net: number | null; activity: string | null;
  } & DeviceMetrics>(
    `SELECT id, kind, stroke, distance_m, duration_min, rpe, load_srpe, kcal_net, ${DEVICE_COLS.join(', ')} FROM workouts
      WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL ORDER BY started_at, id`, date,
  );
  const wellness = await q.first<{ hooper: number | null; sleep_h: number | null; sleep_quality: number | null }>(
    'SELECT hooper, sleep_h, sleep_quality FROM wellness WHERE user_id = :uid AND local_date = ? AND deleted_at IS NULL', date,
  );
  const w = await q.first<{ weight_kg: number }>(
    `SELECT weight_kg FROM body_metrics WHERE user_id = :uid AND local_date <= ? AND deleted_at IS NULL AND weight_kg IS NOT NULL
      ORDER BY local_date DESC, updated_at DESC LIMIT 1`, date,
  );
  const profile = await q.first<ProfileRow>(
    'SELECT sex, birth_date, height_cm, goal, protein_g_per_kg FROM profiles WHERE user_id = :uid',
  );
  const suggRow = await q.first<{ id: string; output: string; accepted: number | null }>(
    `SELECT id, output, accepted FROM suggestions
      WHERE user_id = :uid AND for_date = ? AND kind = 'suggest_workout'
      ORDER BY created_at DESC LIMIT 1`,
    date,
  );

  const out: DaySummary = {
    date,
    consumed,
    water_ml: waterMl,
    water_logs: waterLogs,
    targets: null,
    remaining: null,
    avg7,
    meals,
    workouts: workouts.map((x) => ({ ...x })),
    wellness: wellness ? { hooper: wellness.hooper, sleep_h: wellness.sleep_h, sleep_quality: wellness.sleep_quality } : null,
    weight_kg: w?.weight_kg ?? null,
    workout_suggestion: suggRow ? summarizeWorkoutSuggestion(suggRow) : null,
  };

  if (!profile?.sex || !profile.height_cm || !profile.birth_date || w == null) {
    out.reason = 'perfil_incompleto';
    return out;
  }

  const adaptive = await q.first<{ tdee_kcal: number; exercise_avg_kcal: number | null }>(
    `SELECT tdee_kcal, exercise_avg_kcal FROM tdee_estimates
      WHERE user_id = :uid AND method = 'adaptive' AND exercise_avg_kcal IS NOT NULL AND week_start <= ?
      ORDER BY week_start DESC LIMIT 1`, date,
  );
  const t = dailyTargets({
    adaptive: adaptive ? { tdeeKcal: adaptive.tdee_kcal, exerciseAvgKcal: adaptive.exercise_avg_kcal ?? 0 } : null,
    profile: { sex: profile.sex, heightCm: profile.height_cm, goal: profile.goal ?? 'mantener', protein_g_per_kg: profile.protein_g_per_kg },
    weightKg: w.weight_kg,
    age: ageOn(profile.birth_date, date),
    workouts: workouts.map((x) => ({
      kind: x.kind, rpe: x.rpe ?? 5, durationMin: x.duration_min, movingMin: x.moving_min, stroke: x.stroke, activity: x.activity, srpe: x.load_srpe ?? 0,
    })),
  });
  await q.run(
    `INSERT INTO daily_targets (user_id, local_date, kcal, protein_g, carbs_g, fat_g, water_ml, basis)
     VALUES (:uid, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, local_date) DO UPDATE SET kcal=excluded.kcal, protein_g=excluded.protein_g,
       carbs_g=excluded.carbs_g, fat_g=excluded.fat_g, water_ml=excluded.water_ml, basis=excluded.basis`,
    date, t.kcal, t.protein_g, t.carbs_g, t.fat_g, t.water_ml, JSON.stringify(t.basis),
  );
  out.targets = { kcal: t.kcal, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g, water_ml: t.water_ml };
  out.remaining = {
    kcal: round1(t.kcal - consumed.kcal),
    protein_g: round1(t.protein_g - consumed.protein_g),
    carbs_g: round1(t.carbs_g - consumed.carbs_g),
    fat_g: round1(t.fat_g - consumed.fat_g),
  };
  return out;
}
