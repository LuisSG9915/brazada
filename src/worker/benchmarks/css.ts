import { CSS_PROTOCOL } from '../../shared/css';
import { scoped } from '../db/scoped';
import type { SwimAnalyticsSession, SwimAnalyticsSet } from '../../shared/swim-analytics';

export type CssResult = { id: string; local_date: string; t400_s: number; t200_s: number; css_pace_100_s: number };

function parse(row: { id: string; local_date: string; result: string }): CssResult | null {
  try {
    const r = JSON.parse(row.result) as Partial<CssResult>;
    return typeof r.css_pace_100_s === 'number'
      ? {
          id: row.id,
          local_date: row.local_date,
          t400_s: Number(r.t400_s),
          t200_s: Number(r.t200_s),
          css_pace_100_s: r.css_pace_100_s,
        }
      : null;
  } catch {
    return null;
  }
}

export async function loadCssHistory(db: D1Database, userId: string, limit = 10): Promise<CssResult[]> {
  const rows = await scoped(db, userId).all<{ id: string; local_date: string; result: string }>(
    'SELECT id, local_date, result FROM benchmarks WHERE user_id = :uid AND protocol = ? ORDER BY local_date DESC, rowid DESC LIMIT ?',
    CSS_PROTOCOL,
    limit,
  );
  return rows.map(parse).filter((r): r is CssResult => r !== null);
}

/** Últimas sesiones de nado (con sus series) hasta `today`, en orden ascendente, para analítica y CSS pasiva. */
export async function loadSwimAnalyticsSessions(
  db: D1Database,
  userId: string,
  today: string,
  limit = 24,
): Promise<SwimAnalyticsSession[]> {
  const q = scoped(db, userId);
  const workoutRows = await q.all<{
    id: string;
    local_date: string;
    distance_m: number | null;
    moving_min: number | null;
    duration_min: number | null;
    avg_hr: number | null;
    swolf: number | null;
    rpe: number | null;
  }>(
    `SELECT id, local_date, distance_m, moving_min, duration_min, avg_hr, swolf, rpe
       FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND kind = 'swim' AND local_date <= ?
      ORDER BY local_date DESC, started_at DESC, id DESC
      LIMIT ?`,
    today,
    limit,
  );

  const setsByWorkout = new Map<string, SwimAnalyticsSet[]>();
  if (workoutRows.length > 0) {
    const placeholders = workoutRows.map(() => '?').join(', ');
    const setRows = await q.all<SwimAnalyticsSet & { workout_id: string }>(
      `SELECT workout_id, ord, block, reps, distance_m, stroke, rest_s, send_off_s, avg_pace_100_s
         FROM swim_sets
        WHERE user_id = :uid AND deleted_at IS NULL AND workout_id IN (${placeholders})
        ORDER BY workout_id ASC, ord ASC`,
      ...workoutRows.map((w) => w.id),
    );
    for (const s of setRows) {
      const list = setsByWorkout.get(s.workout_id) ?? [];
      list.push(s);
      setsByWorkout.set(s.workout_id, list);
    }
  }

  return workoutRows.reverse().map((w) => ({
    id: w.id,
    date: w.local_date,
    distance_m: w.distance_m,
    moving_min: w.moving_min,
    duration_min: w.duration_min,
    avg_hr: w.avg_hr,
    swolf: w.swolf,
    rpe: w.rpe,
    sets: setsByWorkout.get(w.id) ?? [],
  }));
}
