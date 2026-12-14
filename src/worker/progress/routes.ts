import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { addDays, isLocalDate, localDate } from '../../shared/dates';
import { scoped } from '../db/scoped';
import { consistency, type Progress, type ProgressDay, type SwimSession, type TdeeStatus } from '../../shared/progress';
import { findPatterns, type FindingDay } from '../../shared/findings';
import { parseSleepStages, scoreAll } from '../../shared/sleep';
import { MIN_LOGGED_DAYS, MIN_WEIGH_INS, mondayOf, tdeeConfidence } from '../../shared/tdee';

export const progressRoutes = new Hono<AppEnv>();

const WINDOW_DAYS = 28;
const WEIGHT_DAYS = 84;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Una entrada por día entre `start` y `end` (ambos incluidos), sin huecos. */
export async function loadDays(db: D1Database, userId: string, start: string, end: string): Promise<ProgressDay[]> {
  const q = scoped(db, userId);
  const length = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  const meals = await q.all<{ local_date: string; meals: number; kcal: number | null; protein_g: number | null }>(
    `SELECT m.local_date, COUNT(DISTINCT m.id) AS meals, SUM(mi.kcal) AS kcal, SUM(mi.protein_g) AS protein_g
       FROM meals m LEFT JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
      WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date BETWEEN ? AND ?
      GROUP BY m.local_date`, start, end,
  );
  const workouts = await q.all<{ local_date: string; n: number }>(
    `SELECT local_date, COUNT(*) AS n FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ? GROUP BY local_date`, start, end,
  );
  const byMeal = new Map(meals.map((r) => [r.local_date, r]));
  const byWorkout = new Map(workouts.map((r) => [r.local_date, r.n]));
  return Array.from({ length: length }, (_, i) => {
    const date = addDays(start, i);
    const m = byMeal.get(date);
    return { date, kcal: Math.round(m?.kcal ?? 0), protein_g: round1(m?.protein_g ?? 0), meals: m?.meals ?? 0, workouts: byWorkout.get(date) ?? 0 };
  });
}

/** Ventana de 28 días + pesos + acumulados; la usan la pantalla Progreso y la revisión dominical. */
export async function loadProgress(db: D1Database, userId: string, end: string): Promise<Progress> {
  const q = scoped(db, userId);
  const start = addDays(end, -(WINDOW_DAYS - 1));
  const days = await loadDays(db, userId, start, end);

  const t = await q.first<{ kcal: number; protein_g: number }>(
    'SELECT kcal, protein_g FROM daily_targets WHERE user_id = :uid AND local_date <= ? ORDER BY local_date DESC LIMIT 1', end,
  );
  const wRows = await q.all<{ local_date: string; weight_kg: number }>(
    `SELECT local_date, weight_kg FROM body_metrics
      WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date BETWEEN ? AND ?
      ORDER BY local_date, updated_at`, addDays(end, -(WEIGHT_DAYS - 1)), end,
  );
  const lastPerDay = new Map(wRows.map((r) => [r.local_date, r.weight_kg]));
  const totals = await q.first<{ logged_days: number; workouts: number; swim_m: number }>(
    `SELECT (SELECT COUNT(DISTINCT local_date) FROM meals WHERE user_id = :uid AND deleted_at IS NULL) AS logged_days,
            (SELECT COUNT(*) FROM workouts WHERE user_id = :uid AND deleted_at IS NULL) AS workouts,
            (SELECT COALESCE(SUM(distance_m), 0) FROM workouts WHERE user_id = :uid AND deleted_at IS NULL AND kind = 'swim') AS swim_m`,
  );

  const mealDates = await q.all<{ local_date: string }>(
    'SELECT DISTINCT local_date FROM meals WHERE user_id = :uid AND deleted_at IS NULL AND local_date <= ?', end,
  );
  const swimRows = await q.all<{ local_date: string; swolf: number | null; avg_hr: number | null; distance_m: number | null; minutes: number | null }>(
    `SELECT local_date, swolf, avg_hr, distance_m, COALESCE(moving_min, duration_min) AS minutes FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND kind = 'swim' AND local_date <= ?
      ORDER BY local_date DESC, started_at DESC, id DESC LIMIT 20`, end,
  );
  const swim_sessions: SwimSession[] = swimRows.reverse().map((r) => ({
    date: r.local_date,
    swolf: r.swolf,
    avg_hr: r.avg_hr,
    pace_100_s: r.distance_m && r.minutes ? Math.round((r.minutes * 60) / (r.distance_m / 100)) : null,
  }));

  const tdeeRows = await q.all<{ week_start: string; tdee_kcal: number; method: string }>(
    `SELECT week_start, tdee_kcal, method FROM tdee_estimates
      WHERE user_id = :uid AND week_start <= ?
      ORDER BY week_start DESC`, end,
  );
  const adaptiveRows = tdeeRows.filter((r) => r.method === 'adaptive');
  const validWeeks = adaptiveRows.length;
  const latestAdaptive = adaptiveRows[0] ?? null;
  const weights = [...lastPerDay].map(([date, kg]) => ({ date, kg }));
  const weekStart = mondayOf(end);
  const weekLoggedDays = days.filter((d) => d.date >= weekStart && d.kcal > 0).length;
  const weekWeighIns = weights.filter((w) => w.date >= weekStart && w.date <= end).length;
  const tdee_status: TdeeStatus = {
    confidence: tdeeConfidence(validWeeks),
    valid_weeks: validWeeks,
    is_adaptive: validWeeks > 0,
    tdee_kcal: latestAdaptive ? Math.round(latestAdaptive.tdee_kcal) : null,
    week_logged_days: weekLoggedDays,
    week_weigh_ins: weekWeighIns,
    min_logged_days: MIN_LOGGED_DAYS,
    min_weigh_ins: MIN_WEIGH_INS,
  };

  return {
    end,
    days,
    targets: t ? { kcal: t.kcal, protein_g: t.protein_g } : null,
    weights,
    totals: { ...(totals ?? { logged_days: 0, workouts: 0, swim_m: 0 }), ...consistency(mealDates.map((r) => r.local_date), end) },
    swim_sessions,
    tdee_status,
  };
}

progressRoutes.get('/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  return c.json(await loadProgress(c.env.DB, c.var.userId, end));
});

const FINDINGS_DAYS = 90;
const DEFAULT_TZ = 'America/Mexico_City';

function localDecimalHour(instantIso: string | null, tz: string, expectedLocalDate: string): number | null {
  if (!instantIso) return null;
  const d = new Date(instantIso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 'NaN');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 'NaN');
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  const hour24 = hh === 24 ? 0 : hh;
  const base = hour24 + mm / 60;
  const eatenDate = localDate(instantIso, tz);
  const adjusted = eatenDate === addDays(expectedLocalDate, 1) && hour24 < 4 ? base + 24 : base;
  return Math.round(adjusted * 100) / 100;
}

/** Días de los últimos 90 con comida, micronutrientes, entreno y biofeedback, para buscar patrones personales. */
export async function loadFindingDays(db: D1Database, userId: string, end: string): Promise<FindingDay[]> {
  const q = scoped(db, userId);
  const start = addDays(end, -(FINDINGS_DAYS - 1));
  const length = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;

  const [userRes, mealsRes, workoutsRes, wellnessRes] = await db.batch([
    q.stmt('SELECT tz FROM users WHERE id = :uid'),
    q.stmt(
      `SELECT m.local_date,
              COUNT(DISTINCT m.id) AS meals,
              SUM(mi.kcal) AS kcal,
              SUM(mi.protein_g) AS protein_g,
              SUM(mi.carbs_g) AS carbs_g,
              SUM(COALESCE(mi.fiber_g, f.fiber_g * mi.grams / 100.0)) AS fiber_g,
              SUM(COALESCE(mi.iron_mg, f.iron_mg * mi.grams / 100.0)) AS iron_mg,
              SUM(COALESCE(mi.potassium_mg, f.potassium_mg * mi.grams / 100.0)) AS potassium_mg,
              SUM(COALESCE(mi.magnesium_mg, f.magnesium_mg * mi.grams / 100.0)) AS magnesium_mg,
              SUM(COALESCE(mi.sodium_mg, f.sodium_mg * mi.grams / 100.0)) AS sodium_mg,
              MAX(m.eaten_at) AS last_eaten_at
         FROM meals m
         LEFT JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
         LEFT JOIN foods f ON f.id = mi.food_id
        WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date BETWEEN ? AND ?
        GROUP BY m.local_date`,
      start,
      end,
    ),
    q.stmt(
      `SELECT local_date,
              COUNT(*) AS n,
              MAX(CASE WHEN kind = 'swim' THEN 1 ELSE 0 END) AS has_swim,
              AVG(CASE WHEN kind = 'swim' AND swolf IS NOT NULL THEN swolf END) AS swim_swolf,
              AVG(rpe) AS workout_rpe,
              SUM(CASE WHEN distance_m IS NOT NULL THEN distance_m ELSE 0 END) AS workout_distance_m
         FROM workouts
        WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?
        GROUP BY local_date`,
      start,
      end,
    ),
    q.stmt(
      `SELECT local_date, sleep_h, resting_hr, hrv_ms, bed_time, sleep_stages
         FROM wellness
        WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?
        ORDER BY local_date ASC`,
      start,
      end,
    ),
  ]);

  const tz = (userRes.results[0] as { tz?: string } | undefined)?.tz ?? DEFAULT_TZ;
  type MealAgg = {
    local_date: string;
    meals: number;
    kcal: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fiber_g: number | null;
    iron_mg: number | null;
    potassium_mg: number | null;
    magnesium_mg: number | null;
    sodium_mg: number | null;
    last_eaten_at: string | null;
  };
  type WorkoutAgg = {
    local_date: string;
    n: number;
    has_swim: number;
    swim_swolf: number | null;
    workout_rpe: number | null;
    workout_distance_m: number | null;
  };
  type WellnessRow = {
    local_date: string;
    sleep_h: number | null;
    resting_hr: number | null;
    hrv_ms: number | null;
    bed_time: string | null;
    sleep_stages: string | null;
  };

  const byMeal = new Map((mealsRes.results as MealAgg[]).map((r) => [r.local_date, r]));
  const byWorkout = new Map((workoutsRes.results as WorkoutAgg[]).map((r) => [r.local_date, r]));
  const wellnessRows = wellnessRes.results as WellnessRow[];
  const byWellness = new Map(wellnessRows.map((r) => [r.local_date, r]));
  const sleepScores = scoreAll(
    wellnessRows.map((r) => ({
      date: r.local_date,
      sleep_h: r.sleep_h,
      bed_time: r.bed_time,
      stages: parseSleepStages(r.sleep_stages),
    })),
  );

  return Array.from({ length }, (_, i) => {
    const date = addDays(start, i);
    const m = byMeal.get(date);
    const w = byWorkout.get(date);
    const wl = byWellness.get(date);
    return {
      date,
      kcal: Math.round(m?.kcal ?? 0),
      protein_g: round1(m?.protein_g ?? 0),
      meals: m?.meals ?? 0,
      workouts: w?.n ?? 0,
      sleep_h: wl?.sleep_h ?? null,
      last_meal_hour: m ? localDecimalHour(m.last_eaten_at, tz, date) : null,
      sleep_score: sleepScores[date]?.score ?? null,
      resting_hr: wl?.resting_hr ?? null,
      hrv_ms: wl?.hrv_ms ?? null,
      carbs_g: m?.carbs_g != null ? round1(m.carbs_g) : null,
      swim_swolf: w?.swim_swolf != null ? round1(w.swim_swolf) : null,
      workout_rpe: w?.workout_rpe != null ? round1(w.workout_rpe) : null,
      workout_distance_m: w?.workout_distance_m && w.workout_distance_m > 0 ? Math.round(w.workout_distance_m) : null,
      has_swim: Boolean(w?.has_swim),
      fiber_g: m?.fiber_g != null ? round1(m.fiber_g) : null,
      iron_mg: m?.iron_mg != null ? round1(m.iron_mg) : null,
      potassium_mg: m?.potassium_mg != null ? Math.round(m.potassium_mg) : null,
      magnesium_mg: m?.magnesium_mg != null ? Math.round(m.magnesium_mg) : null,
      sodium_mg: m?.sodium_mg != null ? Math.round(m.sodium_mg) : null,
    };
  });
}

progressRoutes.get('/findings/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  const days = await loadFindingDays(c.env.DB, c.var.userId, end);
  return c.json({ days_logged: days.filter((d) => d.meals > 0).length, findings: findPatterns(days) });
});
