import { it, expect } from 'vitest';
import { hourInTz } from '../../src/web/today';

it('hora local en la zona del usuario, no la del dispositivo', () => {
  const noonUtc = new Date('2026-12-19T18:00:00.000Z');
  expect(hourInTz('America/Mexico_City', noonUtc)).toBe(12); // UTC-6
  expect(hourInTz('Asia/Tokyo', noonUtc)).toBe(3); // UTC+9, madrugada del día siguiente
  expect(hourInTz('UTC', new Date('2026-12-19T00:30:00.000Z'))).toBe(0); // medianoche es 0, no 24
});
