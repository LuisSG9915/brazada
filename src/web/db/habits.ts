import {
  HABIT_NAME_MAX,
  HABIT_UNIT_MAX,
  HABIT_VALUE_MAX,
  MAX_HABITS,
  habitLogId,
  habitMet,
  habitValid,
  type Habit,
  type HabitLog,
} from '../../shared/habits';
import { newId } from '../../shared/ids';
import { apiJson } from '../api';
import { localDb, remove, save } from './local';

export const HABITS_EVENT = 'brazada:habits';
const STEPS_KEY = 'habits:steps';
const changed = () => {
  window.dispatchEvent(new Event(HABITS_EVENT));
};

export type HabitDay = {
  date: string;
  value: number | null;
  met: boolean | null;
  /** Viene del teléfono o reloj: no se edita. */ auto: boolean;
};
export type HabitView = { habit: Habit; days: HabitDay[] };

export async function loadHabits(status: Habit['status'] = 'activo'): Promise<Habit[]> {
  return ((await localDb.table('habit').toArray()) as Habit[])
    .filter((h) => !h.deleted_at && h.status === status)
    .sort((a, b) => a.id.localeCompare(b.id));
}

const cachedSteps = async () => ((await localDb.meta.get(STEPS_KEY))?.value ?? {}) as Record<string, number>;

/** Los pasos viven en el servidor (llegan de Health Connect o del token de ingesta); sin red se usa lo último visto. */
export async function refreshSteps(from: string, to: string): Promise<void> {
  try {
    const value = await apiJson<Record<string, number>>(`/api/day/steps?from=${from}&to=${to}`);
    await localDb.meta.put({ key: STEPS_KEY, value });
    changed();
  } catch {
    /* sin red */
  }
}

/** Valor y cumplimiento de cada hábito en esas fechas (en orden). `steps` trae los pasos ya conocidos de algún día. */
export async function habitViews(
  habits: Habit[],
  dates: string[],
  steps: Record<string, number | null | undefined> = {},
): Promise<HabitView[]> {
  if (!habits.length || !dates.length) return [];
  const range = [dates[0]!, dates[dates.length - 1]!] as const;
  const read = async (t: 'habit_log' | 'wellness') =>
    (
      await localDb
        .table(t)
        .where('local_date')
        .between(...range, true, true)
        .toArray()
    ).filter((r) => !r.deleted_at);
  const logs = new Map(((await read('habit_log')) as HabitLog[]).map((l) => [l.id, Number(l.value)]));
  const sleep = new Map(
    habits.some((h) => h.source === 'sleep')
      ? (await read('wellness'))
          .filter((w) => w.sleep_h != null)
          .map((w) => [String(w.local_date), Number(w.sleep_h)] as const)
      : [],
  );
  const cached = habits.some((h) => h.source === 'steps') ? await cachedSteps() : {};
  return habits.map((habit) => ({
    habit,
    days: dates.map((date) => {
      const auto =
        habit.source === 'steps'
          ? (steps[date] ?? cached[date])
          : habit.source === 'sleep'
            ? sleep.get(date)
            : undefined;
      const value = auto ?? logs.get(habitLogId(habit.id, date)) ?? null;
      return { date, value, met: habitMet(habit, value), auto: auto != null };
    }),
  }));
}

export type HabitInput = Pick<Habit, 'name' | 'kind' | 'source'> & { target?: number | null; unit?: string | null };

const DUPLICATE = 'Ya tienes un hábito con ese nombre.';
const FULL = `Máximo ${MAX_HABITS} hábitos activos. Archiva uno para agregar otro.`;

const sameName = (habits: Habit[], name: string, except?: string) =>
  habits.some((h) => h.id !== except && h.name.toLowerCase() === name.toLowerCase());

/** Lee y escribe en una transacción: dos toques seguidos no crean dos iguales. */
const inTransaction = (f: () => Promise<void>) => localDb.transaction('rw', localDb.table('habit'), localDb.outbox, f);

/** Crea un hábito y devuelve su id. Lanza Error con un texto para la persona si no se puede. */
export async function addHabit(input: HabitInput): Promise<string> {
  const name = input.name.trim().slice(0, HABIT_NAME_MAX);
  if (!name) throw new Error('Escribe el nombre del hábito.');
  const habit: Habit = {
    id: newId(),
    name,
    kind: input.kind,
    source: input.source,
    status: 'activo',
    target: input.kind === 'check' ? null : (input.target ?? null),
    unit: input.kind === 'check' ? null : input.unit?.trim().slice(0, HABIT_UNIT_MAX) || null,
  };
  if (!habitValid(habit)) throw new Error('Revisa la cantidad.');
  await inTransaction(async () => {
    const cur = await loadHabits();
    if (sameName(cur, name)) throw new Error(DUPLICATE);
    if (cur.length >= MAX_HABITS) throw new Error(FULL);
    await save('habit', habit);
  });
  changed();
  return habit.id;
}

export async function setHabitStatus(h: Habit, status: Habit['status']): Promise<void> {
  await inTransaction(async () => {
    if (status === 'activo') {
      const cur = await loadHabits();
      if (sameName(cur, h.name, h.id)) throw new Error(DUPLICATE);
      if (cur.length >= MAX_HABITS) throw new Error(FULL);
    }
    await save('habit', { ...h, status });
  });
  changed();
}

/** Cambia nombre y cantidad. La cantidad nueva también vale para los días pasados. */
export async function updateHabit(h: Habit, patch: { name: string; target: number | null }): Promise<void> {
  const name = patch.name.trim().slice(0, HABIT_NAME_MAX);
  if (!name) throw new Error('Escribe el nombre del hábito.');
  const next = { ...h, name, target: h.kind === 'check' ? null : patch.target };
  if (!habitValid(next)) throw new Error('Revisa la cantidad.');
  await inTransaction(async () => {
    if (sameName(await loadHabits(), name, h.id)) throw new Error(DUPLICATE);
    await save('habit', next);
  });
  changed();
}

export async function deleteHabit(h: Habit): Promise<void> {
  // Primero los registros: así no quedan huérfanos si la app se cierra a la mitad.
  for (const l of (await localDb.table('habit_log').where('habit_id').equals(h.id).toArray()) as HabitLog[])
    if (!l.deleted_at) await remove('habit_log', l.id);
  await remove('habit', h.id);
  changed();
}

/** Guarda el valor de un día; null lo quita. */
export async function logHabit(h: Habit, date: string, value: number | null): Promise<void> {
  const id = habitLogId(h.id, date);
  if (value == null) await remove('habit_log', id);
  else
    await save('habit_log', {
      id,
      habit_id: h.id,
      local_date: date,
      value: Math.min(Math.max(value, 0), HABIT_VALUE_MAX),
    });
  changed();
}
