import { localDb } from './db/local';
import { addDays } from '../shared/dates';
import { currentStreak, type ProgressDay } from '../shared/progress';

const WINDOW = 60;

/** Racha de días seguidos con comida, leída del almacenamiento local (sirve sin conexión). */
export async function localStreak(today: string): Promise<number> {
  const start = addDays(today, -(WINDOW - 1));
  const rows = await localDb.table('meal').where('local_date').between(start, today, true, true).toArray();
  const withMeals = new Set(rows.filter((m) => !m.deleted_at).map((m) => String(m.local_date)));
  const workoutRows = await localDb
    .table('workout')
    .where('local_date')
    .between(start, today, true, true)
    .toArray()
    .catch(() => []);
  const withWorkouts = new Set(workoutRows.filter((w) => !w.deleted_at).map((w) => String(w.local_date)));
  const days: ProgressDay[] = Array.from({ length: WINDOW }, (_, i) => {
    const date = addDays(start, i);
    return {
      date,
      kcal: 0,
      protein_g: 0,
      meals: withMeals.has(date) ? 1 : 0,
      workouts: withWorkouts.has(date) ? 1 : 0,
    };
  });
  return currentStreak(days);
}
