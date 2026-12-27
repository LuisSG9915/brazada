import { it, expect } from 'vitest';
import {
  trendRange,
  shiftPeriod,
  shiftMonths,
  meanClock,
  aggregateTrend,
  type TrendRow,
} from '../../src/shared/sleep-trends';

const m = (stage: any, a: number, b: number) => ({ stage, start: a * 60_000, end: b * 60_000 });
const st = [m('awake', 0, 24), m('light', 24, 192), m('rem', 192, 288), m('deep', 288, 384), m('light', 384, 480)];
const row = (date: string, over: Partial<TrendRow> = {}): TrendRow => ({
  date,
  sleep_h: 8,
  bed_time: '23:00',
  wake_time: '07:00',
  stages: st,
  ...over,
});

it('rangos: semana lun-dom, mes natural, año con 12 claves', () => {
  expect(trendRange('week', '2026-12-09')).toMatchObject({ start: '2026-12-07', end: '2026-12-13' });
  const mo = trendRange('month', '2026-02-10');
  expect(mo).toMatchObject({ start: '2026-02-01', end: '2026-02-28' });
  expect(mo.keys).toHaveLength(28);
  expect(trendRange('month', '2028-02-10').keys).toHaveLength(29);
  const y = trendRange('year', '2026-12-09');
  expect(y.keys[0]).toBe('2026-01');
  expect(y.keys).toHaveLength(12);
});

it('shiftPeriod y shiftMonths cruzan límites de año', () => {
  expect(shiftPeriod('week', '2026-12-30', 1)).toBe('2027-01-06');
  expect(shiftPeriod('month', '2026-12-15', 1)).toBe('2027-01-01');
  expect(shiftPeriod('month', '2026-01-31', -1)).toBe('2025-12-01');
  expect(shiftPeriod('year', '2026-12-09', -1)).toBe('2025-01-01');
  expect(shiftMonths('2026-01-31', 1)).toBe('2026-02-01');
});

it('meanClock: circular sobre medianoche, ignora nulos', () => {
  expect(meanClock(['23:30', '00:30'])).toBe('00:00');
  expect(meanClock(['06:00', '08:00', null])).toBe('07:00');
  expect(meanClock([null])).toBeNull();
});

it('aggregateTrend semana: buckets por día, promedios y fases', () => {
  const rows = [row('2026-12-07'), row('2026-12-08', { sleep_h: 6, stages: [] }), row('2026-12-20')]; // la última cae fuera
  const r = aggregateTrend(rows, 'week', '2026-12-09');
  expect(r.buckets).toHaveLength(7);
  expect(r.buckets[0]).toMatchObject({ key: '2026-12-07', sleep_h: 8, nights: 1 });
  expect(r.buckets[1].score).toBeNull(); // sin fases
  expect(r.buckets[2]).toMatchObject({ sleep_h: null, nights: 0 });
  expect(r.summary).toMatchObject({ nights: 2, avgH: 7, avgBed: '23:00', avgWake: '07:00' });
  expect(r.summary.stages?.deep.pct).toBe(20);
});

it('aggregateTrend año: promedia por mes y sin datos no inventa nada', () => {
  const r = aggregateTrend(
    [row('2026-03-01', { sleep_h: 7 }), row('2026-03-15', { sleep_h: 8 })],
    'year',
    '2026-06-01',
  );
  expect(r.buckets[2]).toMatchObject({ key: '2026-03', sleep_h: 7.5, nights: 2 });
  expect(r.buckets[0].sleep_h).toBeNull();
  const empty = aggregateTrend([], 'month', '2026-12-09').summary;
  expect(empty).toMatchObject({ nights: 0, avgH: null, avgScore: null, avgBed: null, stages: null });
});

it('aggregateTrend: FC en reposo y VFC (incluye filas sin sueño; no cuentan como noches)', () => {
  const rows = [
    row('2026-12-07', { resting_hr: 60, hrv_ms: 40, spo2_pct: 96 }),
    row('2026-12-08', { resting_hr: 64, hrv_ms: 44.5, spo2_pct: 97.5 }),
    {
      date: '2026-12-09',
      sleep_h: null,
      bed_time: null,
      wake_time: null,
      stages: [],
      resting_hr: 62,
      hrv_ms: null,
    } as TrendRow,
  ];
  const r = aggregateTrend(rows, 'week', '2026-12-09');
  expect(r.summary).toMatchObject({ nights: 2, avgHr: 62, avgHrv: 42.3, avgSpo2: 96.8 });
  expect(r.buckets[2]).toMatchObject({ nights: 0, sleep_h: null, hr: 62, hrv: null });
  expect(r.buckets[0]).toMatchObject({ hr: 60, hrv: 40 });
  expect(aggregateTrend([row('2026-12-07')], 'week', '2026-12-09').summary).toMatchObject({
    avgHr: null,
    avgHrv: null,
  });
});
