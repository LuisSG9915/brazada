import { addDays } from '../../shared/dates';
import { activePlan, dayEntryOf, programOf, weekNumberFor, type PlanRow } from '../../shared/plan';
import { mondayOf } from '../../shared/tdee';
import { planForDate, weekdayIndex, type DayPlanEntry } from '../../shared/training-profile';
import { countsWalks, type WeekWorkout } from '../../shared/training-week';
import {
  adjustedDays,
  planVsDone,
  sameEntry,
  weekAdjustment,
  withAdjustment,
  type PlanVsDone,
  type WeekAdjustment,
} from '../../shared/week-plan';
import { isGentleMode } from '../gentle-mode';
import { loadLocalContext } from '../local-context';
import { refreshLocalReminders } from '../local-reminders';
import {
  cachedTrainingProfile,
  fetchFreshTrainingProfile,
  fetchTrainingProfile,
  saveTrainingProfile,
} from '../training-profile';
import { reviewEnd } from '../week-review-seen';
import { localDb } from './local';
import { localTrainings } from './programs';

/** Lo que tocaba cada día. El perfil no tiene historial: sin esta copia, cambiar la semana cambiaría también el pasado. */
export const WEEK_PLANS_KEY = 'training_week_plans';
type WeekPlans = Record<string, DayPlanEntry | null>;
const KEEP_DAYS = 28;

const range = (from: string, days: number) => Array.from({ length: days }, (_, i) => addDays(from, i));
const plannedOn = async (dates: string[]) => (await localTrainings(dates)).map(dayEntryOf);
const hasWeek = () => (cachedTrainingProfile()?.activities.length ?? 0) > 0;

/**
 * Anota lo que toca de hoy al domingo de la semana siguiente. Lo pasado no se toca; guardar también la siguiente cubre
 * los días en que no se abre la app. Nunca lanza.
 */
export async function rememberWeekPlans(today: string): Promise<void> {
  try {
    if (!hasWeek()) return;
    const first = range(mondayOf(today), 14).filter((d) => d >= today);
    const entries = await plannedOn(first);
    const oldest = addDays(today, -KEEP_DAYS);
    await localDb.transaction('rw', localDb.meta, async () => {
      const saved = ((await localDb.meta.get(WEEK_PLANS_KEY))?.value ?? {}) as WeekPlans;
      const kept = Object.entries(saved).filter(([d]) => d >= oldest);
      const value: WeekPlans = Object.fromEntries([...kept, ...first.map((d, i) => [d, entries[i] ?? null])]);
      await localDb.meta.put({ key: WEEK_PLANS_KEY, value });
    });
  } catch {
    /* sin almacenamiento: la revisión usará la semana actual */
  }
}

export type WeekCheck = {
  monday: string;
  sunday: string;
  /** null sin semana configurada. */
  view: PlanVsDone | null;
  /** Se sabe qué tocaba los 7 días; si no, los que faltan salen de la semana actual. */
  exact: boolean;
  /** La semana del perfil con la que se propone el ajuste. */
  week: DayPlanEntry[];
  adjustment: WeekAdjustment | null;
};

/** Con dolor, cansancio o modo suave no se propone entrenar más. */
async function canRaise(today: string): Promise<boolean> {
  if (isGentleMode()) return false;
  const { readiness, constraints_before_today } = await loadLocalContext(today);
  return readiness.pain.length === 0 && constraints_before_today.volume_factor >= 1;
}

/** Planeado y hecho de la semana que se revisa, y el ajuste que pide si lo hay. */
export async function loadWeekCheck(today: string): Promise<WeekCheck> {
  // Se puede entrar directo desde el aviso, sin pasar por Hoy.
  if (!cachedTrainingProfile()) await fetchTrainingProfile();
  await rememberWeekPlans(today);
  const monday = mondayOf(reviewEnd(today));
  const lastMonday = addDays(monday, -7);
  const [saved, workouts, plans] = await Promise.all([
    localDb.meta.get(WEEK_PLANS_KEY).then((r) => (r?.value ?? {}) as WeekPlans),
    localDb.table('workout').where('local_date').between(lastMonday, today, true, true).toArray() as Promise<
      WeekWorkout[]
    >,
    localDb.table('plan').toArray() as Promise<PlanRow[]>,
  ]);
  const profile = cachedTrainingProfile();
  const compare = async (from: string) => {
    const dates = range(from, 7);
    const now = await plannedOn(dates);
    const exact = dates.every((d) => Object.hasOwn(saved, d));
    const planned = dates.map((date, i) => ({ date, entry: Object.hasOwn(saved, date) ? saved[date]! : now[i]! }));
    return { exact, view: planVsDone({ planned, workouts, walks: countsWalks(profile), today }) };
  };

  const current = await compare(monday);
  const base = {
    monday,
    sunday: addDays(monday, 6),
    view: current.view.total > 0 ? current.view : null,
    exact: current.exact,
    week: profile?.week ?? [],
    adjustment: null,
  };
  // Un plan o programa tiene su propia progresión: aquí solo se ajusta la semana del perfil.
  const plan = activePlan(plans, today);
  const planned = plan != null && (programOf(plan) != null || weekNumberFor(plan, today) != null);
  const reviewDay = weekdayIndex(today) === 6 || weekdayIndex(today) === 0;
  if (!profile || !base.view || !current.exact || planned || !reviewDay || weekMarked(ADJUSTED_KEY, monday))
    return base;
  const previous = await compare(lastMonday);
  if (!previous.exact) return base;
  return {
    ...base,
    adjustment: weekAdjustment({
      current: current.view,
      previous: previous.view,
      week: range(monday, 7).map((d) => planForDate(profile, d)),
      today,
      canRaise: await canRaise(today).catch(() => false),
    }),
  };
}

/** En la semana que se revisa hubo comidas, entrenos o sueño. */
export async function weekHasActivity(today: string): Promise<boolean> {
  const end = reviewEnd(today);
  const rows = await Promise.all(
    (['meal', 'workout', 'wellness'] as const).map(
      (t) =>
        localDb.table(t).where('local_date').between(mondayOf(end), end, true, true).toArray() as Promise<
          { deleted_at?: string | null; sleep_h?: number | null }[]
        >,
    ),
  );
  return rows.some((list, i) => list.some((r) => !r.deleted_at && (i < 2 || r.sleep_h != null)));
}

/** `error`: el servidor lo rechazó; no es falta de conexión. */
export type ChangeFailure = 'cambio' | 'sin_red' | 'error';
export type UndoResult = 'ok' | ChangeFailure;
export type ApplyResult = { ok: true; undo: () => Promise<UndoResult> } | { ok: false; reason: ChangeFailure };

/**
 * Pone `to` en esos días si en el servidor siguen como en `from`. Parte del perfil del servidor, para no borrar lo que se
 * haya cambiado en otro teléfono.
 */
async function changeDays(
  days: number[],
  from: DayPlanEntry[],
  to: DayPlanEntry[],
  today: string,
): Promise<UndoResult> {
  const fresh = await fetchFreshTrainingProfile();
  if (!fresh) return 'sin_red';
  if (!days.every((d) => sameEntry(fresh.week[d], from[d]))) return 'cambio';
  const { updated_at: _u, ...rest } = fresh;
  try {
    await saveTrainingProfile({ ...rest, week: fresh.week.map((e, i) => (days.includes(i) ? to[i]! : e)) });
  } catch (e) {
    // Pudo guardarse y perderse solo la respuesta: manda lo que diga el servidor.
    const now = await fetchFreshTrainingProfile();
    if (!now || !days.every((d) => sameEntry(now.week[d], to[d])))
      return (e as { status?: number }).status ? 'error' : 'sin_red';
  }
  await rememberWeekPlans(today);
  // Solo reprograma con la configuración guardada; nunca la reescribe.
  void refreshLocalReminders();
  return 'ok';
}

/** Aplica el ajuste a la semana del perfil. `base`: la semana con la que se propuso. */
export async function applyAdjustment(base: DayPlanEntry[], a: WeekAdjustment, today: string): Promise<ApplyResult> {
  const days = adjustedDays(a);
  const next = withAdjustment(base, a);
  const result = await changeDays(days, base, next, today);
  if (result !== 'ok') return { ok: false, reason: result };
  const monday = mondayOf(reviewEnd(today));
  setWeekMark(ADJUSTED_KEY, monday);
  return {
    ok: true,
    undo: async () => {
      const undone = await changeDays(days, next, base, today);
      if (undone === 'ok') setWeekMark(ADJUSTED_KEY, null);
      return undone;
    },
  };
}

const DISMISSED_KEY = 'brazada.week_adjust_dismissed';
/** Semana que ya se ajustó: el lunes no se propone otro cambio sobre el del domingo. */
const ADJUSTED_KEY = 'brazada.week_adjust_applied';

function setWeekMark(key: string, monday: string | null): void {
  try {
    if (monday) localStorage.setItem(key, monday);
    else localStorage.removeItem(key);
  } catch {
    /* sin almacenamiento */
  }
}
function weekMarked(key: string, monday: string): boolean {
  try {
    return localStorage.getItem(key) === monday;
  } catch {
    return false;
  }
}

/** «Ahora no»: no se vuelve a proponer al revisar la semana que empezó ese lunes. */
export const dismissAdjustment = (monday: string): void => setWeekMark(DISMISSED_KEY, monday);
export const adjustmentDismissed = (monday: string): boolean => weekMarked(DISMISSED_KEY, monday);
