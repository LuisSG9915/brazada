import { it, expect } from 'vitest';
import { minutesSinceLastWorkout } from '../../src/web/breath/use-suggestion';

const now = Date.parse('2026-12-19T18:00:00.000Z');
const w = (startedMinAgo: number, dur: number, extra: Record<string, unknown> = {}) => ({
  started_at: new Date(now - startedMinAgo * 60_000).toISOString(),
  duration_min: dur,
  ...extra,
});

it('minutos desde el fin del último entreno de hoy', () => {
  expect(minutesSinceLastWorkout([w(90, 30)], now)).toBeCloseTo(60);
  expect(minutesSinceLastWorkout([w(200, 30), w(90, 30)], now)).toBeCloseTo(60); // manda el más reciente
});

it('sin entrenos, sin hora, borrados o en curso → null', () => {
  expect(minutesSinceLastWorkout([], now)).toBeNull();
  expect(minutesSinceLastWorkout([{ duration_min: 30 }], now)).toBeNull();
  expect(minutesSinceLastWorkout([w(90, 30, { deleted_at: '2026-12-19T00:00:00Z' })], now)).toBeNull();
  expect(minutesSinceLastWorkout([w(10, 30)], now)).toBeNull(); // termina en el futuro: sigue en curso
  expect(minutesSinceLastWorkout([{ started_at: 'basura', duration_min: 30 }], now)).toBeNull();
});
