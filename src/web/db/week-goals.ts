import { addDays } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { mondayOf } from '../../shared/tdee';
import {
  MAX_WEEK_GOALS,
  WEEK_GOAL_TEXT_MAX,
  isFoodWeekGoal,
  weekGoalCount,
  weekGoalValid,
  type WeekData,
  type WeekGoal,
  type WeekGoalKind,
} from '../../shared/week-goals';
import { isGentleMode } from '../gentle-mode';
import { WEEK_GOALS_EVENT, takeLegacyGoals } from '../week-notes';
import { localDb, remove, save } from './local';

export type WeekGoalView = { goal: WeekGoal; /** null en las de texto. */ count: number | null; reached: boolean };
export type WeekGoalInput = {
  kind: WeekGoalKind;
  target?: number | null;
  threshold?: number | null;
  text?: string | null;
};

type Dated = { local_date: string; deleted_at?: string | null };
const table = () => localDb.table('week_goal');
const changed = () => {
  window.dispatchEvent(new Event(WEEK_GOALS_EVENT));
};

async function weekRows<T extends Dated>(
  name: 'workout' | 'day_status' | 'meal' | 'water_log' | 'wellness',
  week: string,
): Promise<T[]> {
  const rows = (await localDb
    .table(name)
    .where('local_date')
    .between(week, addDays(week, 6), true, true)
    .toArray()) as T[];
  return rows.filter((r) => !r.deleted_at);
}

/** Lee solo lo que piden las metas de la semana. */
async function loadWeekData(goals: WeekGoal[], week: string): Promise<WeekData> {
  const has = (k: WeekGoalKind) => goals.some((g) => g.kind === k);
  const add = (m: Map<string, number>, date: string, v: number) => m.set(date, (m.get(date) ?? 0) + v);
  const data: WeekData = { workouts: [], complete: [], protein: new Map(), water: new Map(), sleep: new Map() };
  if (has('workouts')) data.workouts = await weekRows('workout', week);
  if (has('complete_days')) data.complete = await weekRows('day_status', week);
  if (has('water_days'))
    for (const w of await weekRows<Dated & { ml: number }>('water_log', week))
      add(data.water, w.local_date, Number(w.ml) || 0);
  if (has('sleep_nights'))
    for (const w of await weekRows<Dated & { sleep_h?: number | null }>('wellness', week))
      add(data.sleep, w.local_date, Number(w.sleep_h) || 0);
  if (has('protein_days')) {
    const meals = new Map((await weekRows<Dated & { id: string }>('meal', week)).map((m) => [m.id, m.local_date]));
    const items = await localDb
      .table('meal_item')
      .where('meal_id')
      .anyOf([...meals.keys()])
      .toArray();
    for (const i of items) if (!i.deleted_at) add(data.protein, meals.get(i.meal_id)!, Number(i.protein_g) || 0);
  }
  return data;
}

/** Metas de la semana que empieza en `week`, con su avance hasta `today`. */
export async function loadWeekGoals(week: string, today: string): Promise<WeekGoalView[]> {
  const gentle = isGentleMode();
  const goals = ((await table().where('week_start').equals(week).toArray()) as WeekGoal[])
    .filter((g) => !g.deleted_at && !(gentle && isFoodWeekGoal(g.kind)))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!goals.length) return [];
  const data = await loadWeekData(goals, week);
  return goals.map((goal) => {
    const count = weekGoalCount(goal, data, today);
    return { goal, count, reached: count == null ? goal.done === 1 : count >= (goal.target ?? Infinity) };
  });
}

/** Añade una meta. Lanza Error con un texto para la persona si no se puede. */
export async function addWeekGoal(week: string, input: WeekGoalInput): Promise<void> {
  const goal: WeekGoal = {
    id: newId(),
    week_start: week,
    kind: input.kind,
    target: input.target ?? null,
    threshold: input.threshold ?? null,
    text: input.text?.trim().slice(0, WEEK_GOAL_TEXT_MAX) || null,
    done: 0,
  };
  if (!weekGoalValid(goal))
    throw new Error(goal.kind === 'text' ? 'Escribe tu meta.' : 'Revisa las cifras de tu meta.');
  await localDb.transaction('rw', table(), localDb.outbox, async () => {
    const gentle = isGentleMode();
    const cur = ((await table().where('week_start').equals(week).toArray()) as WeekGoal[]).filter(
      (g) => !g.deleted_at && !(gentle && isFoodWeekGoal(g.kind)),
    );
    if (cur.some((g) => g.kind === goal.kind && (g.kind !== 'text' || g.text === goal.text)))
      throw new Error('Ya tienes esa meta esta semana.');
    if (cur.length >= MAX_WEEK_GOALS) throw new Error(`Máximo ${MAX_WEEK_GOALS} metas por semana.`);
    await save('week_goal', goal);
  });
  changed();
}

export async function toggleWeekGoal(id: string): Promise<void> {
  const g = (await table().get(id)) as WeekGoal | undefined;
  if (!g || g.deleted_at) return;
  await save('week_goal', { ...g, done: g.done ? 0 : 1 });
  changed();
}

export async function removeWeekGoal(id: string): Promise<void> {
  await remove('week_goal', id);
  changed();
}

/** Pasa a la cuenta las metas de texto que versiones anteriores dejaban solo en el teléfono. */
export async function importLegacyGoals(today: string): Promise<void> {
  // Se sacan del almacenamiento antes de guardar: dos toques seguidos no las duplican.
  for (const { week, goals } of takeLegacyGoals(mondayOf(today))) {
    for (const g of goals)
      await save('week_goal', {
        id: newId(),
        week_start: week,
        kind: 'text',
        target: null,
        threshold: null,
        text: g.text.slice(0, WEEK_GOAL_TEXT_MAX),
        done: g.done ? 1 : 0,
      });
  }
  changed();
}

/** Mínimo sugerido: la meta diaria más reciente que calculó el servidor. null si aún no hay ninguna. */
export async function suggestedThreshold(kind: WeekGoalKind): Promise<number | null> {
  if (kind === 'sleep_nights') return 7;
  if (kind !== 'protein_days' && kind !== 'water_days') return null;
  const rows = await localDb.meta.where('key').startsWith('day:').reverse().sortBy('key');
  for (const r of rows) {
    const t = (r.value as { targets?: { protein_g?: number; water_ml?: number } | null } | null)?.targets;
    const v = kind === 'protein_days' ? t?.protein_g : t?.water_ml;
    if (v) return Math.round(v);
  }
  return null;
}
