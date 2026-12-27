import { addDays } from './dates';
import { mondayOf } from './tdee';

export type HistoryRange = '3m' | '1a' | 'todo';
export type DayValue = { date: string; value: number };

const monthAdd = (month: string, n: number): string => {
  const [y, m] = month.split('-').map(Number);
  const i = y! * 12 + m! - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};
export { monthAdd };

/** Claves de los periodos que se dibujan: lunes de cada semana en 3 meses; meses en lo demás. */
export function historyKeys(range: HistoryRange, today: string, first: string): string[] {
  if (range === '3m') return Array.from({ length: 13 }, (_, i) => addDays(mondayOf(today), (i - 12) * 7));
  const end = today.slice(0, 7),
    start = range === '1a' ? monthAdd(end, -11) : first.slice(0, 7);
  const keys: string[] = [];
  for (let m = start; m <= end; m = monthAdd(m, 1)) keys.push(m);
  return keys;
}

/**
 * Junta valores por día en periodos. `avg` promedia los días con dato (sin dato = null, la línea se corta);
 * `sum` suma, y un periodo sin registros vale 0. Se recortan los periodos anteriores al primer dato.
 */
export function historyBuckets(
  days: DayValue[],
  range: HistoryRange,
  today: string,
  how: 'avg' | 'sum',
): { key: string; value: number | null }[] {
  const past = days.filter((d) => d.date <= today);
  if (!past.length) return [];
  const first = past.reduce((a, d) => (d.date < a ? d.date : a), past[0]!.date);
  const keyOf = (date: string) => (range === '3m' ? mondayOf(date) : date.slice(0, 7));
  const acc = new Map<string, { sum: number; n: number }>();
  for (const d of past) {
    const a = acc.get(keyOf(d.date)) ?? { sum: 0, n: 0 };
    acc.set(keyOf(d.date), { sum: a.sum + d.value, n: a.n + 1 });
  }
  return historyKeys(range, today, first)
    .filter((k) => k >= keyOf(first))
    .map((key) => {
      const a = acc.get(key);
      return { key, value: a ? (how === 'sum' ? a.sum : a.sum / a.n) : how === 'sum' ? 0 : null };
    });
}

/** Días del mes `YYYY-MM`. */
export function monthDays(month: string): string[] {
  const out: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) out.push(d);
  return out;
}
