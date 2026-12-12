import { it, expect, describe } from 'vitest';
import { sleepHours, formatHours } from '../../src/shared/sleep';

it('sleepHours cruza la medianoche', () => {
  expect(sleepHours('23:30', '06:45')).toBe(7.25);
  expect(sleepHours('01:00', '07:00')).toBe(6);
  expect(sleepHours('22:10', '05:55')).toBe(7.75);
});

it('sleepHours inválido o vacío → null', () => {
  expect(sleepHours('', '07:00')).toBeNull();
  expect(sleepHours('25:00', '07:00')).toBeNull();
  expect(sleepHours('07:00', '07:00')).toBeNull();
});

it('formatHours en horas y minutos', () => {
  expect(formatHours(7.25)).toBe('7 h 15 min');
  expect(formatHours(8)).toBe('8 h');
  expect(formatHours(0.5)).toBe('30 min');
});

import { parseSleepStages, stageTotals } from '../../src/shared/sleep';

describe('fases de sueño', () => {
  const raw = JSON.stringify([
    ['deep', '2026-12-09T07:10:00Z', '2026-12-09T08:00:00Z'],
    ['light', '2026-12-09T06:00:00Z', '2026-12-09T07:10:00Z'],
    ['nap', '2026-12-09T08:00:00Z', '2026-12-09T09:00:00Z'],
    ['rem', '2026-12-09T09:00:00Z', '2026-12-09T08:00:00Z'],
    ['awake', '2026-12-09T08:00:00Z', '2026-12-09T08:10:00Z'],
  ]);
  it('parsea, descarta inválidos y ordena', () => {
    expect(parseSleepStages(raw).map((s) => s.stage)).toEqual(['light', 'deep', 'awake']);
    expect(parseSleepStages('no json')).toEqual([]);
    expect(parseSleepStages(null)).toEqual([]);
  });
  it('totales por fase con % de la sesión', () => {
    const t = stageTotals(parseSleepStages(raw));
    expect(t.total_min).toBe(130);
    expect(t.stages.light).toEqual({ min: 70, pct: 54 });
    expect(t.stages.deep).toEqual({ min: 50, pct: 38 });
    expect(t.stages.awake).toEqual({ min: 10, pct: 8 });
    expect(t.stages.rem).toEqual({ min: 0, pct: 0 });
  });
});
