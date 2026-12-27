import { expect, it } from 'vitest';
import { habitMet, habitStep, habitValid } from '../../src/shared/habits';
import { historyBuckets, monthAdd, monthDays } from '../../src/shared/history';

it('periodos: semanas en 3 meses, meses en lo demás, sin inventar datos', () => {
  const today = '2026-12-21';
  const d = [
    { date: '2024-11-05', value: 80 },
    { date: '2026-10-10', value: 70 },
    { date: '2026-10-20', value: 72 },
    { date: '2026-12-21', value: 69 },
    { date: '2027-01-01', value: 1 },
  ];
  const all = historyBuckets(d, 'todo', today, 'avg');
  expect(all).toHaveLength(26);
  expect(all[0]).toEqual({ key: '2024-11', value: 80 });
  expect(all.at(-3)).toEqual({ key: '2026-10', value: 71 });
  expect(all.at(-2)).toEqual({ key: '2026-11', value: null });
  expect(historyBuckets(d, '1a', today, 'sum').map((b) => b.value)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 142, 0, 69]);
  const weeks = historyBuckets(d, '3m', today, 'avg');
  expect(weeks).toHaveLength(13);
  expect(weeks.at(-1)).toEqual({ key: '2026-12-21', value: 69 });
  // Quien empezó hace poco no ve meses vacíos antes de su primer registro.
  expect(historyBuckets(d.slice(3, 4), '1a', today, 'sum')).toEqual([{ key: '2026-12', value: 69 }]);
  expect(historyBuckets([], 'todo', today, 'avg')).toEqual([]);
});

it('meses: cruzan de año y respetan los bisiestos', () => {
  expect(monthAdd('2026-12', 1)).toBe('2027-01');
  expect(monthAdd('2026-01', -1)).toBe('2025-12');
  expect(monthDays('2028-02')).toHaveLength(29);
});

it('hábitos: sin registro no es cumplido ni fallado, tampoco en los de máximo', () => {
  expect(habitMet({ kind: 'max', target: 0 }, null)).toBeNull();
  expect(habitMet({ kind: 'max', target: 0 }, 0)).toBe(true);
  expect(habitMet({ kind: 'max', target: 1 }, 2)).toBe(false);
  expect(habitMet({ kind: 'min', target: 7 }, 7)).toBe(true);
  expect(habitMet({ kind: 'check' }, 1)).toBe(true);
  expect(habitValid({ kind: 'max', target: 5, source: 'steps' })).toBe(false);
  expect(habitValid({ kind: 'check', target: 3, source: 'manual' })).toBe(false);
  expect([1, 60, 7000].map(habitStep)).toEqual([1, 10, 500]);
});
