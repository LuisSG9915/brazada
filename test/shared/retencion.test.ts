import { describe, it, expect } from 'vitest';
import { badgesFor, consistency, travesiaProgress, type Progress } from '../../src/shared/progress';
import { addDays } from '../../src/shared/dates';

const range = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

describe('consistency', () => {
  it('cuenta semanas seguidas con 5 o más días; la semana en curso no rompe la racha', () => {
    // Lunes 2026-11-23 y 2026-11-30 con 5 días; la semana del 7-dic lleva 2.
    const dates = [...range('2026-11-23', 5), ...range('2026-11-30', 5), ...range('2026-12-07', 2)];
    expect(consistency(dates, '2026-12-08')).toEqual({ best_streak: 5, week_streak: 2 });
  });
  it('una semana floja corta la racha', () => {
    const dates = [...range('2026-11-23', 5), ...range('2026-12-07', 5)];
    expect(consistency(dates, '2026-12-13').week_streak).toBe(1);
  });
});

describe('travesiaProgress', () => {
  it('avanza por hitos', () => {
    const t = travesiaProgress(6000);
    expect(t.done.map((x) => x.km)).toEqual([1, 5]);
    expect(t.next?.km).toBe(18);
    expect(t.pct).toBe(33);
    expect(travesiaProgress(40_000).next).toBeNull();
  });
});

it('las insignias de racha no desaparecen al salir de la ventana de 28 días', () => {
  const p: Progress = {
    end: '2026-12-13',
    days: [],
    targets: null,
    weights: [],
    totals: { logged_days: 14, workouts: 0, swim_m: 0, best_streak: 14 },
  };
  expect(badgesFor(p).find((b) => b.id === 'streak-14')!.earned).toBe(true);
});
