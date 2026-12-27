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

import { sleepScore, regularity, scoreBand } from '../../src/shared/sleep';

describe('puntuación de sueño', () => {
  const seg = (stage: any, a: number, b: number) => ({ stage, start: a * 60_000, end: b * 60_000 });
  // 8 h: 5% despierto, 20% REM, 20% profundo, resto ligero
  const good = [
    seg('awake', 0, 24),
    seg('light', 24, 192),
    seg('rem', 192, 288),
    seg('deep', 288, 384),
    seg('light', 384, 480),
  ];
  const bad = [seg('awake', 0, 40), seg('light', 40, 220), seg('rem', 220, 240)]; // 4 h, sin profundo, poco REM

  it('noche buena puntúa alto y mala puntúa bajo', () => {
    const a = sleepScore({ sleep_h: 8, bed_time: '23:00', stages: good })!;
    const b = sleepScore({ sleep_h: 4, bed_time: '03:00', stages: bad })!;
    expect(a.score).toBeGreaterThanOrEqual(90);
    expect(b.score).toBeLessThan(40);
    expect(a.parts.regularity).toBeNull();
    expect(scoreBand(a.score)).toBe('great');
    expect(scoreBand(b.score)).toBe('low');
  });
  it('null sin fases o sin duración', () => {
    expect(sleepScore({ sleep_h: 8, bed_time: null, stages: [] })).toBeNull();
    expect(sleepScore({ sleep_h: null, bed_time: null, stages: good })).toBeNull();
  });
  it('regularidad: horas parecidas (incluso cruzando medianoche) → alta; dispersas → baja; pocas noches → null', () => {
    expect(regularity(['23:30', '00:00', '23:45', '00:15'])).toBeGreaterThan(0.9);
    expect(regularity(['21:00', '02:00', '23:00', '04:00'])).toBeLessThan(0.1);
    expect(regularity(['23:00', null, '23:10'])).toBeNull();
  });
  it('con ventana regular sube o mantiene respecto a sin ventana', () => {
    const base = sleepScore({ sleep_h: 6, bed_time: '23:00', stages: good })!;
    const reg = sleepScore({ sleep_h: 6, bed_time: '23:00', stages: good }, ['23:00', '23:10', '22:50'])!;
    expect(reg.parts.regularity).toBeGreaterThan(0.9);
    expect(reg.score).toBeGreaterThanOrEqual(base.score);
  });
});

import { scoreWithHistory } from '../../src/shared/sleep';

it('scoreWithHistory: promedio de noches previas (≥3) y actual con regularidad', () => {
  const m = (stage: any, a: number, b: number) => ({ stage, start: a * 60_000, end: b * 60_000 });
  const st = [m('awake', 0, 24), m('light', 24, 192), m('rem', 192, 288), m('deep', 288, 384), m('light', 384, 480)];
  const rows = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].map((date) => ({
    date,
    sleep_h: 8,
    bed_time: '23:00',
    stages: st,
  }));
  const r = scoreWithHistory(rows, '2026-12-09');
  expect(r.nights).toBe(4);
  expect(r.avg).toBeGreaterThanOrEqual(90);
  expect(r.current?.parts.regularity).toBeGreaterThan(0.9);
  expect(scoreWithHistory(rows.slice(3), '2026-12-09').avg).toBeNull(); // solo 1 noche previa
  expect(scoreWithHistory(rows, '2026-12-20').current).toBeNull();
});

import { zoneFor, personalRange, STAGE_RANGE } from '../../src/shared/sleep';

describe('zonas', () => {
  it('zoneFor clasifica contra el rango (extremos incluidos en Estable)', () => {
    expect(zoneFor(13, STAGE_RANGE.deep)).toBe('ok');
    expect(zoneFor(12, STAGE_RANGE.deep)).toBe('low');
    expect(zoneFor(24, STAGE_RANGE.deep)).toBe('high');
    expect(zoneFor(0, STAGE_RANGE.awake)).toBe('ok');
    expect(zoneFor(11, STAGE_RANGE.awake)).toBe('high');
  });
  it('personalRange: null con pocos datos, media ± sd, y ancho mínimo si todo es igual', () => {
    expect(personalRange([60, 62, 61])).toBeNull();
    const r = personalRange([58, 60, 62, 60, 58, 62, 60, null])!;
    expect(r.low).toBeLessThan(60);
    expect(r.high).toBeGreaterThan(60);
    const flat = personalRange([50, 50, 50, 50, 50, 50, 50])!;
    expect(flat.high - flat.low).toBeGreaterThan(0);
  });
});

import { scoreAll } from '../../src/shared/sleep';
import { weekOf } from '../../src/shared/dates';

it('weekOf: lunes a domingo, también si date cae en domingo o lunes', () => {
  expect(weekOf('2026-12-09')).toEqual([
    '2026-12-07',
    '2026-12-08',
    '2026-12-09',
    '2026-12-10',
    '2026-12-11',
    '2026-12-12',
    '2026-12-13',
  ]);
  expect(weekOf('2026-12-13')[0]).toBe('2026-12-07');
  expect(weekOf('2026-12-07')[6]).toBe('2026-12-13');
  expect(weekOf('2026-12-30')[6]).toBe('2027-01-03');
});

it('scoreAll: puntúa por fecha y deja null sin fases', () => {
  const m = (stage: any, a: number, b: number) => ({ stage, start: a * 60_000, end: b * 60_000 });
  const st = [m('awake', 0, 24), m('light', 24, 192), m('rem', 192, 288), m('deep', 288, 384), m('light', 384, 480)];
  const r = scoreAll([
    { date: '2026-12-08', sleep_h: 8, bed_time: '23:00', stages: st },
    { date: '2026-12-09', sleep_h: 7, bed_time: null, stages: [] },
  ]);
  expect(r['2026-12-08']?.score).toBeGreaterThan(80);
  expect(r['2026-12-09']).toBeNull();
});
