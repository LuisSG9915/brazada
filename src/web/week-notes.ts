import { addDays } from '../shared/dates';

export const MAX_REFLECTION = 1000;
export const WEEK_GOALS_EVENT = 'brazada:week-goals';

export interface LegacyGoal {
  text: string;
  done: boolean;
}
export interface Reflection {
  worked: string;
  change: string;
}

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
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sin almacenamiento */
  }
}

const LEGACY = 'brazada.week_goals.';

/** Metas de texto que versiones anteriores guardaban solo en el teléfono, desde la semana `from`. */
export function legacyGoals(from: string): { week: string; goals: LegacyGoal[] }[] {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(LEGACY) && k.slice(LEGACY.length) >= from)
      .sort()
      .map((k) => {
        const g = read<LegacyGoal[]>(k, []);
        return {
          week: k.slice(LEGACY.length),
          goals: Array.isArray(g) ? g.filter((x) => x && typeof x.text === 'string' && x.text.trim()) : [],
        };
      })
      .filter((w) => w.goals.length > 0);
  } catch {
    return [];
  }
}

/** Las lee y las borra del teléfono, también las de semanas pasadas. */
export function takeLegacyGoals(from: string): { week: string; goals: LegacyGoal[] }[] {
  const out = legacyGoals(from);
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(LEGACY)) localStorage.removeItem(k);
  } catch {
    /* sin almacenamiento */
  }
  return out;
}

export function getReflection(weekEnd: string): Reflection {
  const r = read<Partial<Reflection>>(`brazada.reflection.${weekEnd}`, {});
  return { worked: String(r.worked ?? ''), change: String(r.change ?? '') };
}

export function saveReflection(weekEnd: string, r: Reflection): void {
  write(`brazada.reflection.${weekEnd}`, {
    worked: r.worked.slice(0, MAX_REFLECTION),
    change: r.change.slice(0, MAX_REFLECTION),
  });
}
