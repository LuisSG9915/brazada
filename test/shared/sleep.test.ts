import { it, expect } from 'vitest';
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
