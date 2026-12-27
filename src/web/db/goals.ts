import { hasPregnancyOrLactation, parseConditions } from '../../shared/clinical';
import { addDays } from '../../shared/dates';
import {
  MAX_ACTIVE_GOALS,
  goalLowers,
  goalProgress,
  goalSafetyError,
  goalShapeError,
  goalStart,
  goalVisible,
  isBodyGoal,
  workoutsThisWeek,
  type BodyRecord,
  type Goal,
  type GoalBody,
  type GoalProgress,
  type GoalRecords,
  type GymSetRecord,
  type SwimSetRecord,
  type WorkoutRecord,
} from '../../shared/goals';
import { newId } from '../../shared/ids';
import { mondayOf } from '../../shared/tdee';
import { ageFromBirthDate, bmiOf, type SafetyContext } from '../../shared/safety';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { isGentleMode } from '../gentle-mode';
import { localDb, save } from './local';

export type GoalView = { goal: Goal; progress: GoalProgress; exerciseName: string | null };
export type GoalsState = {
  active: GoalView[];
  done: GoalView[];
  /** Cumplidas en esta misma lectura: se celebran una sola vez. */
  justReached: GoalView[];
  /** Entrenos de la semana en curso. */
  week: number;
};

const table = () => localDb.table('goal');
const alive = <T extends { deleted_at?: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

/** Registros desde `from`; peso y medidas, todos (son pocos y dan el punto de partida). */
async function loadRecords(from: string): Promise<GoalRecords> {
  const [body, workouts] = await Promise.all([
    localDb.table('body_metric').toArray() as Promise<BodyRecord[]>,
    localDb.table('workout').where('local_date').aboveOrEqual(from).toArray() as Promise<WorkoutRecord[]>,
  ]);
  const ids = alive(workouts).map((w) => w.id);
  const [gymSets, swimSets] = await Promise.all([
    localDb.table('gym_set').where('workout_id').anyOf(ids).toArray() as Promise<GymSetRecord[]>,
    localDb.table('swim_set').where('workout_id').anyOf(ids).toArray() as Promise<SwimSetRecord[]>,
  ]);
  return { body, workouts, gymSets, swimSets };
}

async function safety(rec: GoalRecords, today: string): Promise<{ ctx: SafetyContext; body: GoalBody }> {
  const p = (await localDb.table('profile').get('profile')) as
    | {
        birth_date?: string | null;
        ed_screen_positive?: number | null;
        conditions?: string | null;
        height_cm?: number | null;
      }
    | undefined;
  const weightKg = goalStart({ kind: 'weight', target_value: 0 }, rec, today);
  const heightCm = p?.height_cm ?? null;
  return {
    ctx: {
      age: ageFromBirthDate(p?.birth_date ?? null, today),
      edScreenPositive: p?.ed_screen_positive === 1,
      pregnantOrLactating: hasPregnancyOrLactation(parseConditions(p?.conditions ?? null)),
      bmi: bmiOf(weightKg, heightCm),
    },
    body: { weightKg, heightCm },
  };
}

async function exerciseNames(goals: Goal[]): Promise<Map<string, string>> {
  const ids = goals.flatMap((g) => (g.exercise_id ? [g.exercise_id] : []));
  const read = async () =>
    new Map((await localDb.exercises.bulkGet(ids)).flatMap((x) => (x ? [[x.id, String(x.name)] as const] : [])));
  if (!ids.length) return new Map();
  const names = await read();
  // Teléfono nuevo: la meta llegó antes que el catálogo.
  return ids.every((i) => names.has(i)) ? names : refreshExerciseCatalog(true).then(read);
}

/** Lee las metas, calcula su avance y marca las recién cumplidas. */
export async function loadGoals(today: string): Promise<GoalsState> {
  const all = alive((await table().toArray()) as Goal[]);
  if (!all.length) return { active: [], done: [], justReached: [], week: 0 };
  const from = mondayOf(all.map((g) => g.start_date).reduce((a, b) => (a < b ? a : b)));
  const rec = await loadRecords(from);
  const { ctx } = await safety(rec, today);
  const visible = all.filter((g) => goalVisible(g, ctx, isGentleMode())).sort((a, b) => a.id.localeCompare(b.id));
  const names = await exerciseNames(visible);
  const views = visible.map((goal): GoalView => ({
    goal,
    progress: goalProgress(goal, rec, today),
    exerciseName: goal.exercise_id ? (names.get(goal.exercise_id) ?? null) : null,
  }));
  const justReached: GoalView[] = [];
  const recheck = await readRecheck();
  const late = views.filter(
    (v) => recheck[v.goal.id] && v.goal.completed_at && !v.progress.reached && !isBodyGoal(v.goal.kind),
  );
  if (late.length) {
    await localDb.transaction('rw', table(), localDb.outbox, localDb.meta, () =>
      reopenGoals(late.map((v) => v.goal.id)),
    );
    for (const v of late) v.goal = { ...v.goal, completed_at: null };
  }
  const settled = views.filter((v) => recheck[v.goal.id] && v.progress.reached).map((v) => v.goal.id);
  if (settled.length) {
    await localDb.meta.put({
      key: RECHECK_KEY,
      value: Object.fromEntries(Object.entries(recheck).filter(([id]) => !settled.includes(id))),
    });
  }
  for (const v of views) {
    if (v.goal.completed_at || !v.progress.reached) continue;
    // Se relee dentro de la transacción: dos pantallas a la vez no la celebran dos veces.
    const mine = await localDb.transaction('rw', table(), localDb.outbox, async () => {
      const cur = (await table().get(v.goal.id)) as Goal | undefined;
      if (!cur || cur.deleted_at || cur.completed_at) return null;
      const { reopen: _r, ...open } = cur as Goal & { reopen?: boolean };
      const next = { ...open, completed_at: new Date().toISOString() };
      await save('goal', next);
      return next;
    });
    if (mine) {
      v.goal = mine;
      justReached.push(v);
    }
  }
  return {
    active: views.filter((v) => !v.goal.completed_at),
    done: views
      .filter((v) => v.goal.completed_at)
      .sort((a, b) => b.goal.completed_at!.localeCompare(a.goal.completed_at!)),
    justReached,
    week: workoutsThisWeek(rec, today),
  };
}

/** Metas que una corrección dejó sin cumplir. Otro teléfono pudo marcarlas antes de enterarse: se revisan un tiempo. */
const RECHECK_KEY = 'goals:recheck';
const RECHECK_DAYS = 7;
async function readRecheck(): Promise<Record<string, number>> {
  const all = ((await localDb.meta.get(RECHECK_KEY))?.value ?? {}) as Record<string, number>;
  return Object.fromEntries(Object.entries(all).filter(([, at]) => at > Date.now() - RECHECK_DAYS * 86_400_000));
}

/** Metas que los registros de hoy dan por alcanzadas. Las de peso y medidas no: subir después no las deshace. */
export async function stillReached(today: string): Promise<Set<string>> {
  const done = alive((await table().toArray()) as Goal[]).filter((g) => !isBodyGoal(g.kind));
  if (!done.length) return new Set();
  const rec = await loadRecords(mondayOf(done.map((g) => g.start_date).reduce((a, b) => (a < b ? a : b))));
  return new Set(done.filter((g) => goalProgress(g, rec, today).reached).map((g) => g.id));
}

/** Vuelve a abrir metas que se cumplieron con un registro corregido o quitado. `reopen` lo pide de forma explícita al servidor. */
export async function reopenGoals(ids: string[]): Promise<{ id: string; completed_at: string }[]> {
  if (!ids.length) return [];
  await localDb.meta.put({
    key: RECHECK_KEY,
    value: { ...(await readRecheck()), ...Object.fromEntries(ids.map((i) => [i, Date.now()])) },
  });
  const out: { id: string; completed_at: string }[] = [];
  for (const id of ids) {
    const g = (await table().get(id)) as Goal | undefined;
    if (!g?.completed_at || g.deleted_at) continue;
    out.push({ id, completed_at: g.completed_at });
    await save('goal', { ...g, completed_at: null, reopen: true });
  }
  return out;
}

/** Deja la meta cumplida con su fecha original, sin volver a celebrarla. */
export async function recompleteGoals(list: { id: string; completed_at: string }[]): Promise<void> {
  for (const { id, completed_at } of list) {
    const { reopen: _r, ...g } = ((await table().get(id)) ?? {}) as Goal & { reopen?: boolean };
    if (g.id && !g.deleted_at && !g.completed_at) await save('goal', { ...g, completed_at });
  }
}

export type GoalInput = Pick<
  Goal,
  'kind' | 'metric' | 'exercise_id' | 'target_value' | 'target_reps' | 'target_weeks' | 'target_date'
>;

const NO_START: Partial<Record<Goal['kind'], string>> = {
  weight: 'Registra primero tu peso: será tu punto de partida.',
  measure: 'Registra primero esa medida: será tu punto de partida.',
  swim_pace: 'Registra primero un nado de al menos 400 m con su duración: será tu punto de partida.',
};

/** Punto de partida que tendría la meta; null si falta un registro. */
export async function previewStart(
  g: Pick<Goal, 'kind' | 'metric' | 'exercise_id' | 'target_value' | 'target_reps'>,
  today: string,
): Promise<number | null> {
  return goalStart(g, await loadRecords(addDays(today, -90)), today);
}

/** Crea la meta. Lanza Error con un texto para la persona si no se puede. */
export async function createGoal(input: GoalInput, today: string): Promise<void> {
  const active = (await loadGoals(today)).active;
  if (active.length >= MAX_ACTIVE_GOALS)
    throw new Error(`Puedes tener ${MAX_ACTIVE_GOALS} metas activas. Quita una para crear otra.`);
  const rec = await loadRecords(addDays(today, -90));
  const start = goalStart(input, rec, today);
  if (start == null) throw new Error(NO_START[input.kind] ?? 'Falta un registro de partida.');
  const goal: Goal = { ...input, id: newId(), start_value: start, start_date: today, completed_at: null };
  if (goal.target_date && goal.target_date <= today) throw new Error('Elige una fecha a partir de mañana.');
  if (goalShapeError(goal)) throw new Error('Revisa la cifra de tu meta.');
  const reached =
    goal.kind !== 'weekly' &&
    (goal.target_value === start ||
      (!isBodyGoal(goal.kind) && (goalLowers(goal) ? start < goal.target_value : start > goal.target_value)));
  if (reached) throw new Error('Ya llegaste a esa cifra. Elige una nueva.');
  const { ctx, body } = await safety(rec, today);
  const unsafe = goalSafetyError(goal, ctx, body, start, today);
  if (unsafe) throw new Error(unsafe);
  await save('goal', goal);
}

/** Cambia o quita la fecha. Mismas reglas de seguridad que al crear. */
export async function moveGoalDate(id: string, date: string | null, today: string): Promise<void> {
  const goal = (await table().get(id)) as Goal | undefined;
  if (!goal || goal.deleted_at || goal.completed_at) return;
  if (date && date <= today) throw new Error('Elige una fecha a partir de mañana.');
  const next = { ...goal, target_date: date };
  const rec = await loadRecords(goal.start_date);
  const { ctx, body } = await safety(rec, today);
  const unsafe = goalSafetyError(next, ctx, body, isBodyGoal(goal.kind) ? goalStart(goal, rec, today) : null, today);
  if (unsafe) throw new Error(unsafe);
  await save('goal', next);
}
