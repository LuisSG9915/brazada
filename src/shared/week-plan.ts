import { workoutActivityOf } from './plan';
import { countsForWeek, type WeekWorkout } from './training-week';
import type { Activity, DayPlanEntry } from './training-profile';

/** Lo que tocaba un día; null si no se sabe. */
export type PlannedDay = { date: string; entry: DayPlanEntry | null };
/** `movido`: la misma actividad otro día. `otra`: otra actividad ese día. */
export type SessionStatus = 'hecho' | 'movido' | 'otra' | 'falta' | 'pendiente';
export type SessionRow = {
  date: string;
  entry: DayPlanEntry;
  status: SessionStatus;
  /** El entreno que la cumplió. */
  workout: { id: string; date: string; activity: string | null; rpe: number | null } | null;
};
export type PlanVsDone = { rows: SessionRow[]; extras: WeekWorkout[]; done: number; total: number };

const dayGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b));

/** Un entreno por día y actividad: el mismo suele llegar del reloj y a mano. Se queda el que tiene esfuerzo. */
function withoutRepeats(workouts: WeekWorkout[]): WeekWorkout[] {
  const byKey = new Map<string, WeekWorkout>();
  for (const w of workouts) {
    const key = `${w.local_date}|${w.activity ?? w.kind}`;
    const kept = byKey.get(key);
    if (!kept || (kept.rpe == null && w.rpe != null)) byKey.set(key, w);
  }
  return [...byKey.values()].sort((a, b) => a.local_date.localeCompare(b.local_date));
}

/** Compara la semana planeada con los entrenos. Cada entreno cumple como máximo una sesión. */
export function planVsDone(o: {
  planned: PlannedDay[];
  workouts: WeekWorkout[];
  walks: boolean;
  today: string;
}): PlanVsDone {
  const dates = new Set(o.planned.map((d) => d.date));
  const free = new Set(
    withoutRepeats(
      o.workouts.filter(
        (w) => !w.deleted_at && dates.has(w.local_date) && w.local_date <= o.today && countsForWeek(w, o.walks),
      ),
    ),
  );
  const sessions = o.planned.flatMap(({ date, entry }) =>
    entry && entry.activity !== 'descanso'
      ? [{ date, entry, activity: workoutActivityOf(entry.activity as Activity) }]
      : [],
  );
  const plannedHere = (date: string, activity: string | null | undefined) =>
    sessions.some((s) => s.date === date && s.activity === activity);

  const found = new Map<string, { status: SessionStatus; w: WeekWorkout }>();
  const pass = (status: SessionStatus, matches: (s: (typeof sessions)[number], w: WeekWorkout) => boolean) => {
    // Primero las parejas más cercanas; en empate, las de antes.
    const pairs = sessions
      .flatMap((s) => [...free].filter((w) => matches(s, w)).map((w) => ({ s, w, gap: dayGap(w.local_date, s.date) })))
      .sort((a, b) => a.gap - b.gap);
    for (const { s, w } of pairs) {
      if (found.has(s.date) || !free.has(w)) continue;
      found.set(s.date, { status, w });
      free.delete(w);
    }
  };
  pass('hecho', (s, w) => w.local_date === s.date && w.activity === s.activity);
  pass('movido', (s, w) => w.activity === s.activity && !plannedHere(w.local_date, w.activity));
  pass('otra', (s, w) => w.local_date === s.date);

  const rows: SessionRow[] = sessions.map(({ date, entry }) => {
    const f = found.get(date);
    return {
      date,
      entry,
      status: f?.status ?? (date >= o.today ? 'pendiente' : 'falta'),
      workout: f ? { id: f.w.id, date: f.w.local_date, activity: f.w.activity ?? null, rpe: f.w.rpe ?? null } : null,
    };
  });
  return { rows, extras: [...free], done: found.size, total: rows.length };
}
