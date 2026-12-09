import { it, expect } from 'vitest';
import { srpe, hooper } from '../../src/shared/load';

it('srpe = RPE × minutos', () => expect(srpe(6, 52)).toBe(312));

it('hooper suma 4 ítems', () => {
  expect(hooper({ sleep_quality: 3, fatigue: 4, stress: 2, soreness: 5 })).toBe(14);
});

it('hooper null si falta un ítem', () => {
  expect(hooper({ sleep_quality: 3, fatigue: undefined, stress: 2, soreness: 5 })).toBeNull();
});

it('hooper fuera de 1–7 lanza RangeError', () => {
  expect(() => hooper({ sleep_quality: 3, fatigue: 4, stress: 8, soreness: 5 })).toThrow(RangeError);
});
