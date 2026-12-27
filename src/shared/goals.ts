import { MEASURES, type MeasureKey } from './body-measures';
import { addDays } from './dates';
import { mondayOf } from './tdee';
import {
  ED_SUPPORT_MESSAGE,
  LOW_WEIGHT_MESSAGE,
  NO_AGE_MESSAGE,
  PREGNANCY_SUPPORT_MESSAGE,
  BMI_MIN_FOR_DEFICIT,
  bmiOf,
  goalBlockedReason,
  type SafetyContext,
} from './safety';
import { sessionPace100s, type SwimAnalyticsSession } from './swim-analytics';

export const GOAL_KINDS = ['weight', 'measure', 'strength', 'swim_distance', 'swim_pace', 'weekly'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
export const MAX_ACTIVE_GOALS = 3;
/** Nados más cortos no cuentan para el ritmo: un largo suelto no dice nada de la meta. */
export const PACE_MIN_DISTANCE_M = 400;
/** Ritmo máximo de cambio de peso: 1 % por semana. */
export const MAX_WEEKLY_WEIGHT_CHANGE = 0.01;

/** Unidades guardadas: kg, cm, m y segundos por 100 m; en `weekly`, entrenos por semana. */
export type Goal = {
  id: string;
  kind: GoalKind;
  metric?: string | null;
  exercise_id?: string | null;
  target_value: number;
  target_reps?: number | null;
  target_weeks?: number | null;
  start_value: number;
  start_date: string;
  target_date?: string | null;
  completed_at?: string | null;
  updated_at?: string;
  deleted_at?: string | null;
};
type GoalMetric = Pick<Goal, 'kind' | 'metric' | 'exercise_id' | 'target_value' | 'target_reps'>;

type Alive = { deleted_at?: string | null };
export type BodyRecord = Alive & { local_date: string; updated_at?: string; weight_kg?: number | null } & Partial<
    Record<MeasureKey, number | null>
  >;
export type WorkoutRecord = Alive &
  Omit<SwimAnalyticsSession, 'sets'> & { id: string; local_date: string; kind: string };
export type GymSetRecord = Alive & {
  workout_id: string;
  exercise_id: string;
  reps?: number | null;
  weight_kg?: number | null;
  block?: string | null;
  duration_s?: number | null;
};
export type SwimSetRecord = Alive & NonNullable<SwimAnalyticsSession['sets']>[number] & { workout_id: string };
export type GoalRecords = {
  body: BodyRecord[];
  workouts: WorkoutRecord[];
  gymSets: GymSetRecord[];
  swimSets: SwimSetRecord[];
};

type Point = { date: string; value: number };
const alive = (r: Alive) => !r.deleted_at;
const round = (n: number, d = 2) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};
const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
export const isBodyGoal = (kind: GoalKind) => kind === 'weight' || kind === 'measure';
const isMeasureKey = (k: unknown): k is MeasureKey => MEASURES.some((m) => m.key === k);

/** Qué campos exige cada tipo; null si la meta está bien formada. */
export function goalShapeError(g: Omit<Goal, 'id'>): string | null {
  const v = g.target_value;
  const measure = MEASURES.find((m) => m.key === g.metric);
  const ok =
    g.kind === 'weight'
      ? v >= 20 && v <= 400
      : g.kind === 'measure'
        ? measure != null && v >= measure.min && v <= measure.max
        : g.kind === 'strength'
          ? !!g.exercise_id && v > 0 && v <= 1000 && g.target_reps != null
          : g.kind === 'swim_distance'
            ? v >= 25 && v <= 50_000
            : g.kind === 'swim_pace'
              ? v >= 40 && v <= 420
              : Number.isInteger(v) && v >= 1 && v <= 14 && g.target_weeks != null;
  if (!ok) return 'datos_invalidos';
  return g.target_date && g.target_date < g.start_date ? 'fecha_invalida' : null;
}

/** true si la meta busca un número menor que el de partida. */
export const goalLowers = (g: Pick<Goal, 'kind' | 'target_value' | 'start_value'>) =>
  g.kind === 'swim_pace' || (isBodyGoal(g.kind) && g.target_value < g.start_value);

/** Un valor por día con dato, en orden: el último pesaje o medida, o la mejor marca del día. */
function series(g: GoalMetric, rec: GoalRecords, from: string): Point[] {
  const byDay = new Map<string, number>();
  if (isBodyGoal(g.kind)) {
    const key = g.kind === 'weight' ? 'weight_kg' : isMeasureKey(g.metric) ? g.metric : null;
    if (!key) return [];
    const rows = rec.body
      .filter((b) => alive(b) && b.local_date >= from && typeof b[key] === 'number')
      .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? ''));
    for (const b of rows) byDay.set(b.local_date, b[key] as number);
  } else {
    const best = (date: string, value: number) => {
      const cur = byDay.get(date);
      if (cur == null || (g.kind === 'swim_pace' ? value < cur : value > cur)) byDay.set(date, value);
    };
    // Borrar un entreno no borra sus series: solo cuentan las de entrenos vivos.
    const workouts = new Map(rec.workouts.filter((w) => alive(w) && w.local_date >= from).map((w) => [w.id, w]));
    if (g.kind === 'strength') {
      const reps = g.target_reps ?? 1;
      for (const s of rec.gymSets) {
        const w = workouts.get(s.workout_id);
        if (
          !w ||
          !alive(s) ||
          s.exercise_id !== g.exercise_id ||
          !s.weight_kg ||
          !s.reps ||
          s.duration_s ||
          (s.block && s.block !== 'principal')
        )
          continue;
        // Con menos repeticiones se usa el peso equivalente (Epley): suma al avance, pero nunca la da por cumplida.
        const value =
          s.reps >= reps
            ? s.weight_kg
            : Math.min((s.weight_kg * (1 + s.reps / 30)) / (1 + reps / 30), g.target_value * 0.99);
        best(w.local_date, round(value, 1));
      }
    } else {
      const sets = new Map<string, SwimSetRecord[]>();
      for (const s of rec.swimSets)
        if (alive(s) && workouts.has(s.workout_id)) sets.set(s.workout_id, [...(sets.get(s.workout_id) ?? []), s]);
      for (const w of workouts.values()) {
        if (w.kind !== 'swim') continue;
        const own = sets.get(w.id) ?? [];
        const distance = w.distance_m || own.reduce((n, s) => n + (s.reps || 1) * (s.distance_m || 0), 0);
        if (g.kind === 'swim_distance') {
          if (distance > 0) best(w.local_date, distance);
          continue;
        }
        const pace =
          distance >= PACE_MIN_DISTANCE_M ? sessionPace100s({ ...w, distance_m: distance, sets: own }) : null;
        if (pace != null) best(w.local_date, pace);
      }
    }
  }
  return [...byDay].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Punto de partida: último peso o medida; en marcas, la mejor de los últimos 90 días. null = falta un registro. */
export function goalStart(g: GoalMetric, rec: GoalRecords, today: string): number | null {
  if (g.kind === 'weekly') return 0;
  const body = isBodyGoal(g.kind);
  const pts = series(g, rec, body ? '' : addDays(today, -90)).filter((p) => p.date <= today);
  if (body) return pts.at(-1)?.value ?? null;
  if (g.kind === 'swim_pace') return pts.length ? Math.min(...pts.map((p) => p.value)) : null;
  return pts.length ? Math.max(...pts.map((p) => p.value)) : 0;
}

export type GoalProgress = {
  current: number;
  /** 0 a 1. */
  pct: number;
  reached: boolean;
  /** Fecha estimada con el ritmo actual; null si aún no hay datos suficientes. */
  eta: string | null;
  /** Pasó la fecha elegida o, al ritmo actual, no se llegaría a ella. */
  late: boolean;
};

export function goalProgress(g: Goal, rec: GoalRecords, today: string): GoalProgress {
  if (g.kind === 'weekly') return weeklyProgress(g, rec, today);
  const pts = series(g, rec, g.start_date).filter((p) => p.date <= today);
  const down = goalLowers(g);
  let current = g.start_value;
  let enough = true;
  const last = pts.at(-1);
  if (last) {
    if (g.kind === 'weight') {
      // El peso sube y baja a diario: cuenta el promedio de la última semana con pesajes, y hacen falta dos días.
      const week = pts.filter((p) => p.date > addDays(last.date, -7));
      current = round(week.reduce((n, p) => n + p.value, 0) / week.length, 1);
      enough = week.length >= 2;
    } else if (g.kind === 'measure') current = last.value;
    else current = (down ? Math.min : Math.max)(g.start_value, ...pts.map((p) => p.value));
  }
  const reached = last != null && enough && (down ? current <= g.target_value : current >= g.target_value);
  const span = g.target_value - g.start_value;
  const pct = reached ? 1 : span === 0 ? 0 : Math.min(0.99, Math.max(0, (current - g.start_value) / span));
  const eta = reached ? null : estimate(pts, current, g.target_value, today);
  return {
    current,
    pct,
    reached,
    eta,
    late: !reached && !!g.target_date && (today > g.target_date || (eta != null && eta > g.target_date)),
  };
}

/** Recta por mínimos cuadrados: pide 3 días con dato en al menos 2 semanas, y que vaya hacia la meta. */
function estimate(pts: Point[], current: number, target: number, today: string): string | null {
  if (pts.length < 3) return null;
  const xs = pts.map((p) => dayNum(p.date));
  if (xs.at(-1)! - xs[0]! < 14) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = pts.reduce((a, p) => a + p.value, 0) / pts.length;
  const slope =
    pts.reduce((a, p, i) => a + (xs[i]! - mx) * (p.value - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const days = (target - current) / slope;
  return Number.isFinite(days) && days > 0 && days <= 730 ? addDays(today, Math.ceil(days)) : null;
}

function weeklyProgress(g: Goal, rec: GoalRecords, today: string): GoalProgress {
  const total = g.target_weeks ?? 1;
  const weeks = new Map<string, number>();
  for (const w of rec.workouts) {
    if (!alive(w) || w.local_date > today || w.local_date < mondayOf(g.start_date)) continue;
    const k = mondayOf(w.local_date);
    weeks.set(k, (weeks.get(k) ?? 0) + 1);
  }
  const current = [...weeks.values()].filter((n) => n >= g.target_value).length;
  const reached = current >= total;
  // La semana en curso aún puede cumplirse; si ya se cumplió, no suma otra vez.
  const now = mondayOf(today);
  const left =
    g.target_date && g.target_date >= today
      ? Math.round((dayNum(mondayOf(g.target_date)) - dayNum(now)) / 7) +
        ((weeks.get(now) ?? 0) >= g.target_value ? 0 : 1)
      : 0;
  return {
    current,
    pct: Math.min(1, current / total),
    reached,
    eta: null,
    late: !reached && !!g.target_date && total - current > left,
  };
}

/** Entrenos de la semana en curso, para el detalle de las metas semanales. */
export const workoutsThisWeek = (rec: GoalRecords, today: string) =>
  rec.workouts.filter((w) => alive(w) && w.local_date >= mondayOf(today) && w.local_date <= today).length;

export type GoalBody = { weightKg: number | null; heightCm: number | null };

/** Primera fecha que respeta el ritmo máximo de cambio de peso. */
export const earliestWeightDate = (fromKg: number, toKg: number, from: string) =>
  addDays(from, Math.ceil((Math.abs(toKg - fromKg) / (fromKg * MAX_WEEKLY_WEIGHT_CHANGE)) * 7 - 1e-6));

/**
 * Motivo por el que una meta corporal no es segura, o null. Mismos bloqueos que el objetivo «perder».
 * `latest` es el último valor registrado: no basta con el punto de partida que manda el teléfono.
 */
export function goalSafetyError(
  g: Pick<Goal, 'kind' | 'target_value' | 'start_value' | 'target_date'>,
  ctx: SafetyContext,
  body: GoalBody,
  latest: number | null,
  from: string,
): string | null {
  if (!isBodyGoal(g.kind)) return null;
  if (g.target_value < Math.max(g.start_value, latest ?? 0)) {
    const block = goalBlockedReason('perder', ctx);
    if (block === 'sin_edad') return NO_AGE_MESSAGE;
    if (block === 'embarazo') return PREGNANCY_SUPPORT_MESSAGE;
    if (block === 'cribado') return ED_SUPPORT_MESSAGE;
    if (block === 'bajo_peso') return LOW_WEIGHT_MESSAGE;
    if (block) return 'Por tu seguridad, esta meta no está disponible.';
  }
  if (g.kind !== 'weight') return null;
  if (!body.weightKg || !body.heightCm)
    return 'Para una meta de peso necesitamos tu peso y tu estatura. Complétalos en tu perfil.';
  if (bmiOf(g.target_value, body.heightCm)! < BMI_MIN_FOR_DEFICIT) {
    return 'Ese peso queda por debajo de lo saludable para tu estatura. Elige uno mayor y, si tienes dudas, consulta a un profesional de salud.';
  }
  if (g.target_date && g.target_date < earliestWeightDate(body.weightKg, g.target_value, from)) {
    return 'Ese ritmo es demasiado rápido. Elige una fecha más lejana: lo seguro es cambiar como máximo 1 % de tu peso por semana.';
  }
  return null;
}

/** En modo suave o con cribado positivo no se muestran metas corporales; con otro bloqueo, tampoco las de bajar. */
export function goalVisible(
  g: Pick<Goal, 'kind' | 'target_value' | 'start_value'>,
  ctx: SafetyContext,
  gentle: boolean,
): boolean {
  if (!isBodyGoal(g.kind)) return true;
  if (gentle || ctx.edScreenPositive) return false;
  return !(goalLowers(g) && goalBlockedReason('perder', ctx));
}
