import type { Env } from '../env';
import { DAY_COMPLETE_SQL } from '../day/complete';
import { hasPregnancyOrLactation, parseConditions } from '../../shared/clinical';
import { addDays, ageOn, localDate } from '../../shared/dates';
import { defaultRpe } from '../../shared/load';
import { bmr, exerciseKcalNet, type Sex, type WorkoutKind } from '../../shared/targets';
import {
  MIN_LOGGED_DAYS,
  MIN_WEIGH_INS,
  measuredTdee,
  mondayOf,
  nextTdee,
  trendSeries,
  weekIsValid,
  weightSlope,
} from '../../shared/tdee';

const LOOKBACK_DAYS = 90;

export type WeekResult =
  | { status: 'ok'; tdee: number; measured: number; intakeAvg: number; loggedDays: number; trendEnd: number }
  | {
      status: 'invalid';
      reason: 'perfil_incompleto' | 'embarazo' | 'pocos_registros' | 'pocos_pesajes' | 'sin_tendencia_previa';
    };

/** Calcula y guarda el TDEE adaptativo de la semana lunes–domingo que empieza en `weekStart`. */
export async function estimateTdeeWeek(db: Env['DB'], userId: string, weekStart: string): Promise<WeekResult> {
  const weekEnd = addDays(weekStart, 6);
  const profile = await db
    .prepare('SELECT sex, birth_date, height_cm, conditions FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ sex: Sex | null; birth_date: string | null; height_cm: number | null; conditions: string | null }>();
  if (!profile?.sex || !profile.birth_date || !profile.height_cm)
    return { status: 'invalid', reason: 'perfil_incompleto' };
  // El peso que se gana en el embarazo no es exceso de comida: estimar con él bajaría la meta cada semana.
  if (hasPregnancyOrLactation(parseConditions(profile.conditions))) return { status: 'invalid', reason: 'embarazo' };

  const intake = await db
    .prepare(
      `SELECT m.local_date, SUM(mi.kcal) AS kcal FROM meal_items mi JOIN meals m ON m.id = mi.meal_id AND m.user_id = mi.user_id
      WHERE mi.user_id = ? AND mi.deleted_at IS NULL AND m.deleted_at IS NULL AND m.local_date BETWEEN ? AND ?
        AND ${DAY_COMPLETE_SQL}
      GROUP BY m.local_date HAVING SUM(mi.kcal) > 0`,
    )
    .bind(userId, weekStart, weekEnd)
    .all<{ local_date: string; kcal: number }>();
  const loggedDays = intake.results.length;
  const intakeAvg = loggedDays ? intake.results.reduce((s, r) => s + r.kcal, 0) / loggedDays : 0;

  const wRows = await db
    .prepare(
      `SELECT local_date, weight_kg FROM body_metrics
      WHERE user_id = ? AND deleted_at IS NULL AND weight_kg IS NOT NULL AND local_date BETWEEN ? AND ?
      ORDER BY local_date, updated_at`,
    )
    .bind(userId, addDays(weekStart, -LOOKBACK_DAYS), weekEnd)
    .all<{ local_date: string; weight_kg: number }>();
  const lastPerDay = new Map(wRows.results.map((r) => [r.local_date, r.weight_kg]));
  const weights = [...lastPerDay].map(([date, kg]) => ({ date, kg }));
  const weighIns = weights.filter((w) => w.date >= weekStart).length;

  if (loggedDays < MIN_LOGGED_DAYS) return { status: 'invalid', reason: 'pocos_registros' };
  if (!weekIsValid(loggedDays, weighIns))
    return { status: 'invalid', reason: weighIns < MIN_WEIGH_INS ? 'pocos_pesajes' : 'pocos_registros' };

  const trend = trendSeries(weights, weekEnd);
  const trendStart = trend.get(addDays(weekStart, -1));
  const trendEnd = trend.get(weekEnd);
  if (trendStart == null || trendEnd == null) return { status: 'invalid', reason: 'sin_tendencia_previa' };

  const weightKg = weights[weights.length - 1].kg;
  const workouts = await db
    .prepare(
      `SELECT kind, rpe, duration_min, moving_min, stroke, activity FROM workouts
      WHERE user_id = ? AND deleted_at IS NULL AND local_date BETWEEN ? AND ?`,
    )
    .bind(userId, weekStart, weekEnd)
    .all<{
      kind: WorkoutKind;
      rpe: number | null;
      duration_min: number;
      moving_min: number | null;
      stroke: string | null;
      activity: string | null;
    }>();
  const exerciseAvg =
    workouts.results.reduce(
      (s, w) =>
        s +
        exerciseKcalNet(
          {
            kind: w.kind,
            rpe: w.rpe ?? defaultRpe(w.activity),
            durationMin: w.duration_min,
            movingMin: w.moving_min,
            stroke: w.stroke,
            activity: w.activity,
          },
          weightKg,
        ),
      0,
    ) / 7;

  const prevRow = await db
    .prepare(
      'SELECT tdee_kcal FROM tdee_estimates WHERE user_id = ? AND week_start < ? ORDER BY week_start DESC LIMIT 1',
    )
    .bind(userId, weekStart)
    .first<{ tdee_kcal: number }>();
  const prior =
    prevRow?.tdee_kcal ??
    bmr({ sex: profile.sex, weightKg, heightCm: profile.height_cm, age: ageOn(profile.birth_date, weekEnd) }) * 1.2 +
      exerciseAvg;

  const slope = weightSlope(weights, weekEnd);
  const measured = measuredTdee(intakeAvg, slope == null ? trendStart : trendEnd - slope * 7, trendEnd);
  const tdee = nextTdee(prior, measured);
  await db
    .prepare(
      `INSERT INTO tdee_estimates (user_id, week_start, tdee_kcal, trend_weight_kg, intake_avg_kcal, days_logged, method, exercise_avg_kcal)
     VALUES (?, ?, ?, ?, ?, ?, 'adaptive', ?)
     ON CONFLICT (user_id, week_start) DO UPDATE SET tdee_kcal = excluded.tdee_kcal, trend_weight_kg = excluded.trend_weight_kg,
       intake_avg_kcal = excluded.intake_avg_kcal, days_logged = excluded.days_logged, method = excluded.method,
       exercise_avg_kcal = excluded.exercise_avg_kcal`,
    )
    .bind(
      userId,
      weekStart,
      tdee,
      Math.round(trendEnd * 100) / 100,
      Math.round(intakeAvg),
      loggedDays,
      Math.round(exerciseAvg),
    )
    .run();
  return { status: 'ok', tdee, measured: Math.round(measured), intakeAvg: Math.round(intakeAvg), loggedDays, trendEnd };
}

/** Cron de los lunes: estima la última semana completa de cada persona, según su zona horaria. */
export async function runWeeklyTdee(env: Env, now = new Date()): Promise<number> {
  const users = await env.DB.prepare('SELECT id, tz FROM users').all<{ id: string; tz: string }>();
  let ok = 0;
  for (const u of users.results) {
    const today = localDate(now.toISOString(), u.tz || 'America/Mexico_City');
    const weekStart = addDays(mondayOf(today), -7);
    try {
      if ((await estimateTdeeWeek(env.DB, u.id, weekStart)).status === 'ok') ok++;
    } catch (e) {
      console.error('tdee_failed', u.id, e instanceof Error ? e.message : e);
    }
  }
  return ok;
}
