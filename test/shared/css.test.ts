import { it, expect } from 'vitest';
import { cssInputError, cssPace100, swimZones, fmtMmSs, parseMmSs } from '../../src/shared/css';

it('CSS = (t400 − t200) / 2 por 100 m', () => {
  expect(cssPace100({ t400_s: 400, t200_s: 190 })).toBe(105);
  expect(cssPace100({ t400_s: 401, t200_s: 190 })).toBe(105.5);
});

it('zonas: aeróbico = CSS + 8 s (spec §5.2)', () => {
  expect(swimZones(105)).toEqual({ rapido: 100, umbral: 105, aerobico: 113, tecnica: 117 });
});

it('valida tiempos plausibles', () => {
  expect(cssInputError({ t400_s: 400, t200_s: 190 })).toBeNull();
  expect(cssInputError({ t400_s: NaN, t200_s: 190 })).toMatch(/dos tiempos/);
  expect(cssInputError({ t400_s: 100, t200_s: 50 })).toMatch(/400 m/);
  expect(cssInputError({ t400_s: 400, t200_s: 60 })).toMatch(/200 m/);
  expect(cssInputError({ t400_s: 380, t200_s: 190 })).toMatch(/más del doble/);
  expect(cssInputError({ t400_s: 360, t200_s: 200 })).toMatch(/más del doble/);
});

it('formato mm:ss y lectura de texto', () => {
  expect(fmtMmSs(95)).toBe('1:35');
  expect(fmtMmSs(605)).toBe('10:05');
  expect(parseMmSs('6:40')).toBe(400);
  expect(parseMmSs(' 3:05 ')).toBe(185);
  expect(parseMmSs('400')).toBe(400);
  expect(parseMmSs('6:75')).toBeNull();
  expect(parseMmSs('abc')).toBeNull();
  expect(parseMmSs('')).toBeNull();
});
