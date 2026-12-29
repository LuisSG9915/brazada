import { workoutActivityOf } from './plan';
import { countsForWeek, type WeekWorkout } from './training-week';
import { weekdayIndex, type Activity, type DayPlanEntry } from './training-profile';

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
  // El reloj no distingue el entreno en casa del gimnasio: anota «fuerza» lo que la persona apuntó como «casa».
  const byHand = (w: WeekWorkout) => !w.source || w.source === 'manual' || w.source === 'screenshot';
  for (const w of [...byKey.values()]) {
    const other = w.activity === 'casa' ? byKey.get(`${w.local_date}|fuerza`) : undefined;
    if (!other || byHand(w) === byHand(other)) continue;
    const [kept, extra] = byHand(w) ? [w, other] : [other, w];
    byKey.set(`${kept.local_date}|${kept.activity}`, { ...kept, rpe: kept.rpe ?? extra.rpe });
    byKey.delete(`${extra.local_date}|${extra.activity}`);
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
  type Match = (s: (typeof sessions)[number], w: WeekWorkout) => boolean;
  const pass = (status: SessionStatus, matches: Match) => {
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
  const moved: Match = (s, w) => w.activity === s.activity && !plannedHere(w.local_date, w.activity);
  const other: Match = (s, w) => w.local_date === s.date;
  const past: Match = (s) => s.date < o.today;
  pass('hecho', (s, w) => w.local_date === s.date && w.activity === s.activity);
  // Primero los días que ya pasaron: una sesión pendiente no les quita su entreno.
  pass('movido', (s, w) => past(s, w) && moved(s, w));
  pass('otra', (s, w) => past(s, w) && other(s, w));
  pass('movido', moved);
  pass('otra', other);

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

/** Días: 0 = lunes. `entry`: la sesión que se cambia, tal como estaba planeada. */
export type WeekAdjustment =
  | { kind: 'mover'; from: number; to: number; entry: DayPlanEntry }
  | { kind: 'bajar'; day: number; entry: DayPlanEntry; before: number; after: number }
  | { kind: 'subir'; day: number; entry: DayPlanEntry; minutes: number }
  | { kind: 'nada' };

const MISSED_TO_LOWER = 2;
const MIN_DAYS = 2;
const EASY_RPE = 6;
const MIN_RATED = 2;
/** El perfil solo acepta minutos de 15 en 15. */
const STEP_MIN = 15;
const MAX_MIN = 90;

export const sameEntry = (a: DayPlanEntry | undefined, b: DayPlanEntry | undefined): boolean =>
  a != null &&
  b != null &&
  a.activity === b.activity &&
  a.minutes === b.minutes &&
  a.coach === b.coach &&
  (a.combine ?? null) === (b.combine ?? null);

const missed = (v: PlanVsDone) => v.rows.filter((r) => r.status === 'falta');
const complete = (v: PlanVsDone) => v.total > 0 && v.done === v.total;
/** Esfuerzos registrados, si alcanzan para saber cómo se sintió la semana. Uno ausente no es fácil: no se sabe. */
function ratedEfforts(v: PlanVsDone): number[] | null {
  const rated = v.rows.flatMap((r) => (r.workout?.rpe != null ? [r.workout.rpe] : []));
  return rated.length >= MIN_RATED && rated.length * 2 >= v.done ? rated : null;
}

/** El cambio que piden dos semanas seguidas, sin mirar si aún se puede. */
function findAdjustment(current: PlanVsDone, previous: PlanVsDone, days: number, canRaise: boolean): WeekAdjustment {
  const before = new Map(previous.rows.map((r) => [weekdayIndex(r.date), r]));
  for (const r of current.rows) {
    const day = weekdayIndex(r.date);
    const old = before.get(day);
    if (r.status !== 'movido' || old?.status !== 'movido' || old.entry.activity !== r.entry.activity) continue;
    const to = weekdayIndex(r.workout!.date);
    if (to === weekdayIndex(old.workout!.date)) return { kind: 'mover', from: day, to, entry: r.entry };
  }

  const lost = missed(current);
  // Con menos días que los que se revisan, la persona ya recortó su semana.
  const canLower = days > MIN_DAYS && days >= current.total;
  if (lost.length >= MISSED_TO_LOWER && missed(previous).length >= MISSED_TO_LOWER && canLower) {
    const twice = lost.filter((r) => before.get(weekdayIndex(r.date))?.status === 'falta');
    const r = (twice.length ? twice : lost).at(-1)!;
    return {
      kind: 'bajar',
      day: weekdayIndex(r.date),
      entry: r.entry,
      before: days,
      after: days - 1,
    };
  }

  const now = ratedEfforts(current),
    then = ratedEfforts(previous);
  if (canRaise && complete(current) && complete(previous) && now && then) {
    const efforts = [...now, ...then];
    const easy = efforts.reduce((a, b) => a + b, 0) / efforts.length <= EASY_RPE;
    const [r] = current.rows
      .filter((x) => !x.entry.coach && x.entry.minutes < MAX_MIN)
      .sort((a, b) => a.entry.minutes - b.entry.minutes);
    if (easy && r)
      return {
        kind: 'subir',
        day: weekdayIndex(r.date),
        entry: r.entry,
        minutes: Math.min(MAX_MIN, r.entry.minutes + STEP_MIN),
      };
  }
  return { kind: 'nada' };
}

/**
 * Un solo ajuste, domingo o lunes. null si no hay nada que decir: falta la copia completa de alguna de las dos semanas
 * (`current` o `previous` en null), es otro día, la persona ya cambió ese día o el cambio tocaría el domingo en curso.
 */
export function weekAdjustment(o: {
  current: PlanVsDone | null;
  previous: PlanVsDone | null;
  week: DayPlanEntry[];
  today: string;
  canRaise: boolean;
}): WeekAdjustment | null {
  const weekday = weekdayIndex(o.today);
  if (!o.current || !o.previous || (weekday !== 6 && weekday !== 0)) return null;
  const a = findAdjustment(o.current, o.previous, o.week.filter((d) => d.activity !== 'descanso').length, o.canRaise);
  if (a.kind === 'nada') return a;
  const days = adjustedDays(a);
  if (weekday === 6 && days.includes(6)) return null;
  if (!sameEntry(o.week[days[0]!], a.entry)) return null;
  // Si ese día ya tiene otra cosa, no hay a dónde moverla.
  if (a.kind === 'mover' && o.week[a.to]?.activity !== 'descanso') return { kind: 'nada' };
  return a;
}

/** Los días que toca un ajuste; el primero es el de la sesión. */
export const adjustedDays = (a: WeekAdjustment): number[] =>
  a.kind === 'nada' ? [] : a.kind === 'mover' ? [a.from, a.to] : [a.day];

/** La semana con el ajuste puesto; no modifica la que recibe. */
export function withAdjustment(week: DayPlanEntry[], a: WeekAdjustment): DayPlanEntry[] {
  const out = [...week];
  if (a.kind === 'mover') {
    out[a.from] = week[a.to]!;
    out[a.to] = week[a.from]!;
  } else if (a.kind === 'bajar') out[a.day] = { activity: 'descanso', minutes: week[a.day]!.minutes, coach: false };
  else if (a.kind === 'subir') out[a.day] = { ...week[a.day]!, minutes: a.minutes };
  return out;
}
