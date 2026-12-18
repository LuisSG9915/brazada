import { describe, expect, it } from 'vitest';
import { edRescreenDue, goalBlockedReason } from '../../src/shared/safety';
import { sustainedLowMood } from '../../src/shared/mood-support';

describe('hallazgos medios', () => {
  it('sin fecha de nacimiento no se permite déficit', () => {
    expect(goalBlockedReason('perder', { age: null, edScreenPositive: false })).toBe('sin_edad');
    expect(goalBlockedReason('mantener', { age: null, edScreenPositive: false })).toBeNull();
  });
  it('recribado vence a los 180 días', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    expect(edRescreenDue(null, now)).toBe(true);
    expect(edRescreenDue('2026-10-01T00:00:00Z', now)).toBe(false);
    expect(edRescreenDue('2026-05-01T00:00:00Z', now)).toBe(true);
  });
  it('ánimo bajo sostenido: 5 de 7 días con ánimo ≤ 2', () => {
    expect(sustainedLowMood([1, 2, 2, 1, 2, 4, null])).toBe(true);
    expect(sustainedLowMood([1, 2, 2, 1, 3, 4, null])).toBe(false);
    expect(sustainedLowMood([])).toBe(false);
  });
});
