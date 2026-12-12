import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { addDays, isLocalDate } from '../../shared/dates';
import { scoped } from '../db/scoped';
import type { Progress, ProgressDay } from '../../shared/progress';
import { findPatterns, type FindingDay } from '../../shared/findings';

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

  return {
    end,
    days,
    targets: t ? { kcal: t.kcal, protein_g: t.protein_g } : null,
    weights: [...lastPerDay].map(([date, kg]) => ({ date, kg })),
    totals: totals ?? { logged_days: 0, workouts: 0, swim_m: 0 },
  };
}

progressRoutes.get('/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  return c.json(await loadProgress(c.env.DB, c.var.userId, end));
});

const FINDINGS_DAYS = 90;

/** Días de los últimos 90 con comida, entreno y sueño, para buscar patrones personales. */
export async function loadFindingDays(db: D1Database, userId: string, end: string): Promise<FindingDay[]> {
  const start = addDays(end, -(FINDINGS_DAYS - 1));
  const p = await loadDays(db, userId, start, end);
  const sleep = await scoped(db, userId).all<{ local_date: string; sleep_h: number | null }>(
    `SELECT local_date, sleep_h FROM wellness WHERE user_id = :uid AND deleted_at IS NULL AND sleep_h IS NOT NULL AND local_date BETWEEN ? AND ?`, start, end,
  );
  const sleepBy = new Map(sleep.map((r) => [r.local_date, r.sleep_h]));
  return p.map((d) => ({ ...d, sleep_h: sleepBy.get(d.date) ?? null }));
}

progressRoutes.get('/findings/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  const days = await loadFindingDays(c.env.DB, c.var.userId, end);
  return c.json({ days_logged: days.filter((d) => d.meals > 0).length, findings: findPatterns(days) });
});
