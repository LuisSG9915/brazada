import { addDays } from '../shared/dates';

export const MAX_GOALS = 3;
export const MAX_REFLECTION = 1000;
export const WEEK_GOALS_EVENT = 'brazada:week-goals';

export interface WeekGoal { id: string; text: string; done: boolean }
export interface Reflection { worked: string; change: string }

/** Lunes de la semana que contiene `date`: clave de las metas. */
export function weekKey(date: string): string {
  const dow = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacenamiento */ }
}

export function getGoals(key: string): WeekGoal[] {
  const g = read<WeekGoal[]>(`brazada.week_goals.${key}`, []);
  return Array.isArray(g) ? g.filter((x) => x && typeof x.text === 'string').slice(0, MAX_GOALS) : [];
}

export function saveGoals(key: string, goals: WeekGoal[]): void {
  write(`brazada.week_goals.${key}`, goals.slice(0, MAX_GOALS));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WEEK_GOALS_EVENT));
}

/** Añade una meta (texto recortado). Devuelve false si ya hay 3, está vacía o repetida. */
export function addGoal(key: string, text: string): boolean {
  const t = text.trim().slice(0, 140);
  const goals = getGoals(key);
  if (!t || goals.length >= MAX_GOALS || goals.some((g) => g.text === t)) return false;
  saveGoals(key, [...goals, { id: `${Date.now().toString(36)}${goals.length}`, text: t, done: false }]);
  return true;
}

export function getReflection(weekEnd: string): Reflection {
  const r = read<Partial<Reflection>>(`brazada.reflection.${weekEnd}`, {});
  return { worked: String(r.worked ?? ''), change: String(r.change ?? '') };
}

export function saveReflection(weekEnd: string, r: Reflection): void {
  write(`brazada.reflection.${weekEnd}`, { worked: r.worked.slice(0, MAX_REFLECTION), change: r.change.slice(0, MAX_REFLECTION) });
}
