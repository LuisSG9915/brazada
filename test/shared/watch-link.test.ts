import { describe, expect, it } from 'vitest';
import { overlapRatio, watchCandidates, watchFill, type LinkRow } from '../../src/shared/watch-link';

const own = (o: Partial<LinkRow> = {}): LinkRow => ({
  id: 'm',
  local_date: '2026-12-26',
  kind: 'other',
  activity: 'caminata',
  source: 'manual',
  external_id: null,
  started_at: null,
  duration_min: 30,
  ...o,
});
const watch = (o: Partial<LinkRow> = {}): LinkRow => ({
  id: 'd',
  local_date: '2026-12-26',
  kind: 'other',
  activity: 'caminata',
  source: 'health_connect',
  external_id: 'x',
  started_at: '2026-12-26T14:00:00Z',
  duration_min: 33,
  avg_hr: 120,
  distance_m: 2500,
  ...o,
});
const ids = (rows: LinkRow[]) => watchCandidates(rows).map((c) => [c.own.id, c.watch.map((w) => w.id)]);

describe('watchCandidates', () => {
  it('pregunta por el del mismo día y deporte', () => {
    expect(ids([own(), watch()])).toEqual([['m', ['d']]]);
    expect(ids([own({ source: 'screenshot' }), watch()])).toEqual([['m', ['d']]]);
    expect(ids([own(), watch({ local_date: '2026-12-25' })])).toEqual([]);
    expect(ids([own(), watch({ kind: 'gym' })])).toEqual([]);
    expect(ids([own(), watch({ activity: 'bici' })])).toEqual([]);
    // Elíptica o remo llegan del reloj como «otro».
    expect(ids([own({ activity: 'cardio' }), watch({ activity: 'otro' })])).toEqual([['m', ['d']]]);
  });
  it('no pregunta por lo ya unido, lo borrado ni lo que claramente no coincide', () => {
    expect(ids([own({ watch_id: 'd' }), watch()])).toEqual([]);
    expect(ids([own(), own({ id: 'n', watch_id: 'd' }), watch()])).toEqual([]);
    expect(ids([own(), watch({ deleted_at: 'x' })])).toEqual([]);
    expect(ids([own({ duration_min: 90 }), watch()])).toEqual([]);
    expect(ids([own({ started_at: '2026-12-26T20:00:00Z' }), watch()])).toEqual([]);
  });
  it('con varios, primero el de duración más parecida', () => {
    expect(ids([own(), watch({ id: 'a', duration_min: 50 }), watch({ id: 'b', duration_min: 31 })])).toEqual([
      ['m', ['b', 'a']],
    ]);
  });
});

describe('watchFill', () => {
  it('al unir mandan las métricas del reloj; lo escrito por la persona se queda', () => {
    expect(watchFill(own({ avg_hr: 90, distance_m: 3000 }), watch(), { first: true })).toEqual({
      avg_hr: 120,
      started_at: '2026-12-26T14:00:00Z',
    });
  });
  it('después solo llena huecos, o pone al día lo que había copiado del reloj', () => {
    const linked = own({ avg_hr: 120, distance_m: 2500, started_at: '2026-12-26T14:00:00Z', kcal_device: 300 });
    const late = watch({ avg_hr: 124, distance_m: 2600, kcal_device: 280, max_hr: 150 });
    expect(watchFill(linked, late)).toEqual({ max_hr: 150 });
    expect(watchFill(linked, late, { prev: watch({ kcal_device: 280 }) })).toEqual({
      avg_hr: 124,
      distance_m: 2600,
      max_hr: 150,
    });
  });
  it('las pesas no toman distancia y la hora no cruza de día', () => {
    expect(watchFill(own({ kind: 'gym' }), watch({ kind: 'gym', local_date: '2026-12-27' }), { first: true })).toEqual({
      avg_hr: 120,
    });
  });
});

it('sin hora no hay solapamiento', () => {
  expect(overlapRatio(own(), watch())).toBe(0);
});
