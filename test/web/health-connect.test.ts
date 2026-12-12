import { it, expect, vi } from 'vitest';
vi.mock('../../src/web/api', () => ({ apiFetch: vi.fn() }));
import { buildPayload, bridgeType } from '../../src/web/health-connect';

const TZ = 'America/Mexico_City';
const s = (o: any) => ({ dataType: 'sleep', unit: 'minute', value: 0, ...o });

it('mapea tipos de Health Connect a los del puente', () => {
  expect(bridgeType('swimmingPool')).toBe('swim_pool');
  expect(bridgeType('traditionalStrengthTraining')).toBe('strength');
  expect(bridgeType('runningTreadmill')).toBe('run');
  expect(bridgeType('yoga')).toBe('yoga');
});

it('arma el día: sueño por día de despertar, FC reposo, VFC promedio y entreno con FC', () => {
  const p = buildPayload('2026-12-09', TZ, {
    sleep: [
      s({ startDate: '2026-12-09T05:40:00Z', endDate: '2026-12-09T12:55:00Z', stages: [{ stage: 'deep', durationMinutes: 85 }, { stage: 'light', durationMinutes: 200 }] }),
      s({ startDate: '2026-12-09T20:00:00Z', endDate: '2026-12-09T20:30:00Z' }), // siesta corta, gana la larga
    ],
    restingHr: [{ startDate: '2026-12-09T14:00:00Z', endDate: '2026-12-09T14:00:00Z', value: 54.4 }] as any,
    hrv: [{ startDate: '2026-12-09T10:00:00Z', value: 40 }, { startDate: '2026-12-09T11:00:00Z', value: 50 }] as any,
    hr: [{ startDate: '2026-12-09T13:35:00Z', value: 130 }, { startDate: '2026-12-09T13:50:00Z', value: 150 }, { startDate: '2026-12-09T18:00:00Z', value: 60 }] as any,
    workouts: [{ workoutType: 'swimmingPool', duration: 3120, totalDistance: 2000.4, totalEnergyBurned: 480, startDate: '2026-12-09T13:30:00Z', endDate: '2026-12-09T14:22:00Z', platformId: 'hc-1' }],
  } as any);
  expect(p).toEqual({
    date: '2026-12-09', source: 'health_connect',
    sleep: { start: '2026-12-09T05:40:00Z', end: '2026-12-09T12:55:00Z', deep_min: 85, light_min: 200 },
    resting_hr: 54, hrv_ms: 45,
    workouts: [{ external_id: 'hc-1', type: 'swim_pool', start: '2026-12-09T13:30:00Z', duration_s: 3120, distance_m: 2000, avg_hr: 140, max_hr: 150, kcal: 480 }],
  });
});

it('sueño con fases: minutos por fase, despertares internos y segmentos', () => {
  const seg = (stage: string, a: string, b: string, m: number) => ({ stage, startDate: a, endDate: b, durationMinutes: m });
  const p: any = buildPayload('2026-12-09', TZ, {
    sleep: [s({ startDate: '2026-12-09T06:00:00Z', endDate: '2026-12-09T09:00:00Z', stages: [
      seg('awake', '2026-12-09T06:00:00Z', '2026-12-09T06:05:00Z', 5),
      seg('light', '2026-12-09T06:05:00Z', '2026-12-09T07:00:00Z', 55),
      seg('awake', '2026-12-09T07:00:00Z', '2026-12-09T07:10:00Z', 10),
      seg('deep', '2026-12-09T07:10:00Z', '2026-12-09T08:00:00Z', 50),
      seg('rem', '2026-12-09T08:00:00Z', '2026-12-09T08:55:00Z', 55),
      seg('awake', '2026-12-09T08:55:00Z', '2026-12-09T09:00:00Z', 5),
    ] })],
    restingHr: [], hrv: [], hr: [], workouts: [],
  } as any);
  expect(p.sleep).toMatchObject({ deep_min: 50, rem_min: 55, light_min: 55, awake_min: 20, awakenings: 1 });
  expect(p.sleep.stages).toHaveLength(6);
  expect(p.sleep.stages[1]).toEqual(['light', '2026-12-09T06:05:00Z', '2026-12-09T07:00:00Z']);
});

it('sin datos del día → null', () => {
  expect(buildPayload('2026-12-09', TZ, { sleep: [], restingHr: [], hrv: [], hr: [], workouts: [] })).toBeNull();
});
