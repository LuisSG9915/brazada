import { describe, it, expect } from 'vitest';
import { summarizeBreathHistory, type PracticeHistoryRow } from '../../src/shared/breath/history';

const mk = (over: Partial<PracticeHistoryRow>): PracticeHistoryRow => ({
  id: 'r1',
  local_date: '2026-12-25',
  kind: 'respiracion',
  pattern: 'caja',
  minutes: 3,
  logged_at: '2026-12-25T10:00:00.000Z',
  ...over,
});

describe('summarizeBreathHistory', () => {
  it('devuelve resumen vacío cuando no hay sesiones', () => {
    expect(summarizeBreathHistory([], '2026-12-25')).toEqual({
      week: { sessions: 0, minutes: 0, moodSamples: 0, avgMoodDelta: null },
      recent: [],
    });
  });

  it('filtra kind !== respiracion, borradas, días fuera de ventana [today-6d, today] y fechas futuras', () => {
    const rows: PracticeHistoryRow[] = [
      mk({ id: 'ok-today', local_date: '2026-12-25', minutes: 2.5, logged_at: '2026-12-25T12:00:00Z' }),
      mk({ id: 'ok-d6', local_date: '2026-12-19', minutes: 1.5, logged_at: '2026-12-19T12:00:00Z' }),
      mk({ id: 'out-d7', local_date: '2026-12-18', minutes: 10, logged_at: '2026-12-18T12:00:00Z' }),
      mk({ id: 'future', local_date: '2026-12-26', minutes: 5, logged_at: '2026-12-26T12:00:00Z' }),
      mk({ id: 'descanso', kind: 'descanso', local_date: '2026-12-25', minutes: 8 }),
      mk({ id: 'deleted', local_date: '2026-12-25', minutes: 4, deleted_at: '2026-12-25T13:00:00Z' }),
    ];
    const snap = summarizeBreathHistory(rows, '2026-12-25');
    expect(snap.week.sessions).toBe(2);
    expect(snap.week.minutes).toBe(4);
    // `recent` incluye todas las vivas de respiración (máx 5) ordenadas por logged_at desc.
    expect(snap.recent.map((r) => r.id)).toEqual(['future', 'ok-today', 'ok-d6', 'out-d7']);
  });

  it('calcula avgMoodDelta solo cuando hay al menos 2 muestras completas', () => {
    const oneSample = [
      mk({ id: 'a', mood_before: 2, mood_after: 4 }),
      mk({ id: 'b', mood_before: 3 }),
    ];
    expect(summarizeBreathHistory(oneSample, '2026-12-25').week).toMatchObject({
      moodSamples: 1,
      avgMoodDelta: null,
    });

    const twoSamples = [
      mk({ id: 'a', mood_before: 2, mood_after: 4 }), // +2
      mk({ id: 'b', mood_before: 3, mood_after: 4 }), // +1
      mk({ id: 'c', mood_before: 4, mood_after: 4 }), // 0
    ];
    expect(summarizeBreathHistory(twoSamples, '2026-12-25').week).toMatchObject({
      moodSamples: 3,
      avgMoodDelta: 1,
    });
  });

  it('ordena recent por Date.parse(logged_at) descendente y limita a 5', () => {
    const rows: PracticeHistoryRow[] = [
      mk({ id: 's1', logged_at: '2026-12-20T09:00:00.000Z' }),
      mk({ id: 's2', logged_at: '2026-12-24T09:00:00.000Z' }),
      mk({ id: 's3', logged_at: '2026-12-25T10:00:00+00:00' }),
      mk({ id: 's4', logged_at: '2026-12-25T12:00:00+01:00' }), // 11:00Z (más reciente que s3)
      mk({ id: 's5', logged_at: '2026-12-22T09:00:00.000Z' }),
      mk({ id: 's6', logged_at: '2026-12-21T09:00:00.000Z' }),
    ];
    expect(summarizeBreathHistory(rows, '2026-12-25').recent.map((r) => r.id)).toEqual([
      's4', 's3', 's2', 's5', 's6',
    ]);
  });
});
