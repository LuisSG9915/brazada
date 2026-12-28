import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { addDays, isLocalDate, localDate } from '../../shared/dates';
import { scoped } from '../db/scoped';
import { SODIUM_UNKNOWN } from '../foods/queries';
import { consistency, type Progress, type ProgressDay, type SwimSession, type TdeeStatus } from '../../shared/progress';
import { findPatterns, forGentleMode, type FindingDay } from '../../shared/findings';
import { DAY_COMPLETE_SQL } from '../day/complete';
import { parseSleepStages, scoreAll, stageTotals } from '../../shared/sleep';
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
      GROUP BY m.local_date`,
    start,
    end,
  );
  const workouts = await q.all<{ local_date: string; n: number }>(
    `SELECT local_date, COUNT(*) AS n FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ? GROUP BY local_date`,
    start,
    end,
  );
  const byMeal = new Map(meals.map((r) => [r.local_date, r]));
  const byWorkout = new Map(workouts.map((r) => [r.local_date, r.n]));
  return Array.from({ length: length }, (_, i) => {
    const date = addDays(start, i);
    const m = byMeal.get(date);
    return {
      date,
      kcal: Math.round(m?.kcal ?? 0),
      protein_g: round1(m?.protein_g ?? 0),
      meals: m?.meals ?? 0,
      workouts: byWorkout.get(date) ?? 0,
    };
  });
}

/** Ventana de 28 días + pesos + acumulados; la usan la pantalla Progreso y la revisión dominical. */
export async function loadProgress(db: D1Database, userId: string, end: string): Promise<Progress> {
  const q = scoped(db, userId);
  const start = addDays(end, -(WINDOW_DAYS - 1));
  const days = await loadDays(db, userId, start, end);

  const t = await q.first<{ kcal: number; protein_g: number }>(
    'SELECT kcal, protein_g FROM daily_targets WHERE user_id = :uid AND local_date <= ? ORDER BY local_date DESC LIMIT 1',
    end,
  );
  const wRows = await q.all<{ local_date: string; weight_kg: number }>(
    `SELECT local_date, weight_kg FROM body_metrics
      WHERE user_id = :uid AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date BETWEEN ? AND ?
      ORDER BY local_date, updated_at`,
    addDays(end, -(WEIGHT_DAYS - 1)),
    end,
  );
  const lastPerDay = new Map(wRows.map((r) => [r.local_date, r.weight_kg]));
  const totals = await q.first<{ logged_days: number; workouts: number; swim_m: number }>(
    `SELECT (SELECT COUNT(DISTINCT local_date) FROM meals WHERE user_id = :uid AND deleted_at IS NULL) AS logged_days,
            (SELECT COUNT(*) FROM workouts WHERE user_id = :uid AND deleted_at IS NULL) AS workouts,
            (SELECT COALESCE(SUM(distance_m), 0) FROM workouts WHERE user_id = :uid AND deleted_at IS NULL AND kind = 'swim') AS swim_m`,
  );

  const mealDates = await q.all<{ local_date: string }>(
    'SELECT DISTINCT local_date FROM meals WHERE user_id = :uid AND deleted_at IS NULL AND local_date <= ?',
    end,
  );
  const swimRows = await q.all<{
    local_date: string;
    swolf: number | null;
    avg_hr: number | null;
    distance_m: number | null;
    minutes: number | null;
  }>(
    `SELECT local_date, swolf, avg_hr, distance_m, COALESCE(moving_min, duration_min) AS minutes FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND kind = 'swim' AND local_date <= ?
      ORDER BY local_date DESC, started_at DESC, id DESC LIMIT 20`,
    end,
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
      ORDER BY week_start DESC`,
    end,
  );
  const adaptiveRows = tdeeRows.filter((r) => r.method === 'adaptive');
  const validWeeks = adaptiveRows.length;
  const latestAdaptive = adaptiveRows[0] ?? null;
  const weights = [...lastPerDay].map(([date, kg]) => ({ date, kg }));
  const weekStart = mondayOf(end);
  // Mismo criterio que `estimateTdeeWeek`: solo cuentan los días marcados como completos.
  const completeDays = new Set(
    (
      await q.all<{ local_date: string }>(
        'SELECT local_date FROM day_status WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?',
        weekStart,
        end,
      )
    ).map((r) => r.local_date),
  );
  const weekLoggedDays = days.filter((d) => d.date >= weekStart && d.kcal > 0 && completeDays.has(d.date)).length;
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
    totals: {
      ...(totals ?? { logged_days: 0, workouts: 0, swim_m: 0 }),
      ...consistency(
        mealDates.map((r) => r.local_date),
        end,
      ),
    },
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

/**
 * Suma de un nutriente; null si los alimentos que sí lo informan no cubren al menos el 80 % de las calorías del día:
 * sumar solo lo conocido haría ver bajo un nutriente que en realidad no se sabe.
 */
const coveredSum = (col: 'fiber_g' | 'iron_mg' | 'potassium_mg' | 'magnesium_mg') => {
  const value = `COALESCE(mi.${col}, f.${col} * mi.grams / 100.0)`;
  return `CASE WHEN SUM(CASE WHEN ${value} IS NOT NULL THEN COALESCE(mi.kcal, 0) ELSE 0 END) >= 0.8 * SUM(COALESCE(mi.kcal, 0)) THEN SUM(${value}) END`;
};

/** Días de los últimos 90 con comida, micronutrientes, entreno y biofeedback, para buscar patrones personales. */
export async function loadFindingDays(db: D1Database, userId: string, end: string): Promise<FindingDay[]> {
  const q = scoped(db, userId);
  const start = addDays(end, -(FINDINGS_DAYS - 1));
  const length = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;

  const [userRes, mealsRes, workoutsRes, wellnessRes, preCarbsRes, waterRes, bodyRes] = await db.batch([
    q.stmt('SELECT tz FROM users WHERE id = :uid'),
    q.stmt(
      `SELECT m.local_date,
              COUNT(DISTINCT m.id) AS meals,
              SUM(mi.kcal) AS kcal,
              SUM(mi.protein_g) AS protein_g,
              SUM(mi.carbs_g) AS carbs_g,
              ${coveredSum('fiber_g')} AS fiber_g,
              ${coveredSum('iron_mg')} AS iron_mg,
              ${coveredSum('potassium_mg')} AS potassium_mg,
              ${coveredSum('magnesium_mg')} AS magnesium_mg,
              SUM(COALESCE(mi.sodium_mg, f.sodium_mg * mi.grams / 100.0)) AS sodium_mg,
              MAX(${SODIUM_UNKNOWN}) AS sodium_incomplete,
              MAX(m.eaten_at) AS last_eaten_at,
              MAX(${DAY_COMPLETE_SQL}) AS complete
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
    q.stmt(
      `SELECT w.local_date,
              COALESCE(SUM(CASE WHEN m.eaten_at < w.first_started_at THEN mi.carbs_g ELSE 0 END), 0) AS pre_workout_carbs_g
         FROM (
           SELECT local_date, MIN(started_at) AS first_started_at
             FROM workouts
            WHERE user_id = :uid AND deleted_at IS NULL AND started_at IS NOT NULL
              AND local_date BETWEEN ? AND ?
            GROUP BY local_date
         ) w
         JOIN meals m ON m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date = w.local_date
         LEFT JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
        GROUP BY w.local_date`,
      start,
      end,
    ),
    q.stmt(
      `SELECT local_date, SUM(ml) AS water_ml
         FROM water_logs
        WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?
        GROUP BY local_date`,
      start,
      end,
    ),
    q.stmt(
      `SELECT local_date, weight_kg, waist_cm
         FROM body_metrics
        WHERE user_id = :uid AND deleted_at IS NULL
          AND (weight_kg IS NOT NULL OR waist_cm IS NOT NULL)
          AND local_date BETWEEN ? AND ?
        ORDER BY local_date ASC, updated_at ASC`,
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
    sodium_incomplete: number | null;
    last_eaten_at: string | null;
    complete: number | null;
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

  type PreCarbRow = { local_date: string; pre_workout_carbs_g: number | null };
  type WaterRow = { local_date: string; water_ml: number | null };
  type BodyRow = { local_date: string; weight_kg: number | null; waist_cm: number | null };

  const byMeal = new Map((mealsRes.results as MealAgg[]).map((r) => [r.local_date, r]));
  const byWorkout = new Map((workoutsRes.results as WorkoutAgg[]).map((r) => [r.local_date, r]));
  const byPreCarbs = new Map((preCarbsRes.results as PreCarbRow[]).map((r) => [r.local_date, r.pre_workout_carbs_g]));
  const byWater = new Map((waterRes.results as WaterRow[]).map((r) => [r.local_date, r.water_ml]));
  const byBody = new Map<string, { weight_kg: number | null; waist_cm: number | null }>();
  for (const r of bodyRes.results as BodyRow[]) {
    const cur = byBody.get(r.local_date) ?? { weight_kg: null, waist_cm: null };
    if (r.weight_kg != null) cur.weight_kg = r.weight_kg;
    if (r.waist_cm != null) cur.waist_cm = r.waist_cm;
    byBody.set(r.local_date, cur);
  }
  const wellnessRows = wellnessRes.results as WellnessRow[];
  const byWellness = new Map(wellnessRows.map((r) => [r.local_date, r]));
  const byStages = new Map<string, { deep_min: number; rem_min: number }>();
  const parsedNights = wellnessRows.map((r) => {
    const stages = parseSleepStages(r.sleep_stages);
    if (stages.length > 0) {
      const totals = stageTotals(stages);
      byStages.set(r.local_date, { deep_min: totals.stages.deep.min, rem_min: totals.stages.rem.min });
    }
    return {
      date: r.local_date,
      sleep_h: r.sleep_h,
      bed_time: r.bed_time,
      stages,
    };
  });
  const sleepScores = scoreAll(parsedNights);

  return Array.from({ length }, (_, i) => {
    const date = addDays(start, i);
    const m = byMeal.get(date);
    const w = byWorkout.get(date);
    const wl = byWellness.get(date);
    const st = byStages.get(date);
    const preCarb = byPreCarbs.get(date);
    const water = byWater.get(date);
    const bm = byBody.get(date);
    return {
      date,
      kcal: Math.round(m?.kcal ?? 0),
      protein_g: round1(m?.protein_g ?? 0),
      meals: m?.meals ?? 0,
      complete: m?.complete === 1,
      workouts: w?.n ?? 0,
      sleep_h: wl?.sleep_h ?? null,
      last_meal_hour: m ? localDecimalHour(m.last_eaten_at, tz, date) : null,
      sleep_score: sleepScores[date]?.score ?? null,
      resting_hr: wl?.resting_hr ?? null,
      hrv_ms: wl?.hrv_ms ?? null,
      carbs_g: m?.carbs_g != null ? round1(m.carbs_g) : null,
      pre_workout_carbs_g: preCarb != null ? round1(preCarb) : null,
      water_ml: water != null && water > 0 ? Math.round(water) : null,
      deep_min: st?.deep_min ?? null,
      rem_min: st?.rem_min ?? null,
      weight_kg: bm?.weight_kg ?? null,
      waist_cm: bm?.waist_cm ?? null,
      swim_swolf: w?.swim_swolf != null ? round1(w.swim_swolf) : null,
      workout_rpe: w?.workout_rpe != null ? round1(w.workout_rpe) : null,
      workout_distance_m: w?.workout_distance_m && w.workout_distance_m > 0 ? Math.round(w.workout_distance_m) : null,
      has_swim: Boolean(w?.has_swim),
      fiber_g: m?.fiber_g != null ? round1(m.fiber_g) : null,
      iron_mg: m?.iron_mg != null ? round1(m.iron_mg) : null,
      potassium_mg: m?.potassium_mg != null ? Math.round(m.potassium_mg) : null,
      magnesium_mg: m?.magnesium_mg != null ? Math.round(m.magnesium_mg) : null,
      sodium_mg: m?.sodium_mg != null ? Math.round(m.sodium_mg) : null,
      sodium_incomplete: m?.sodium_incomplete === 1,
    };
  });
}

progressRoutes.get('/findings/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  const days = await loadFindingDays(c.env.DB, c.var.userId, end);
  // El servidor decide con el cribado guardado (no depende de lo que diga el cliente).
  const gentle =
    (
      await c.env.DB.prepare('SELECT ed_screen_positive FROM profiles WHERE user_id = ?')
        .bind(c.var.userId)
        .first<{ ed_screen_positive: number | null }>()
    )?.ed_screen_positive === 1;
  const all = findPatterns(days);
  return c.json({ days_logged: days.filter((d) => d.meals > 0).length, findings: gentle ? forGentleMode(all) : all });
});
