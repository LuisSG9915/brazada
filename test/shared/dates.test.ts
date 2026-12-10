import { it, expect } from 'vitest';
import { localDate, addDays, ageOn, isLocalDate, isoForLocalDate, formatShortDateEs } from '../../src/shared/dates';
import { newId } from '../../src/shared/ids';

it('localDate respeta la zona: 23:30 CDMX sigue siendo el mismo día', () => {
  expect(localDate('2026-12-10T05:30:00Z', 'America/Mexico_City')).toBe('2026-12-09');
  expect(localDate('2026-12-10T06:30:00Z', 'America/Mexico_City')).toBe('2026-12-10');
});

it('addDays cruza mes y año', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
});

it('ageOn cumple años el día exacto', () => {
  expect(ageOn('1990-12-10', '2026-12-09')).toBe(35);
  expect(ageOn('1990-12-09', '2026-12-09')).toBe(36);
});

it('newId es un ULID', () => {
  expect(newId()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
});

it('isLocalDate valida formato y fecha real', () => {
  expect(isLocalDate('2026-12-09')).toBe(true);
  expect(isLocalDate('2026-13-01')).toBe(false);
  expect(isLocalDate('2026-02-30')).toBe(false);
  expect(isLocalDate('hoy')).toBe(false);
});

it('isoForLocalDate coincide con el día en cualquier zona horaria', () => {
  for (const tz of ['America/Mexico_City', 'UTC', 'Asia/Tokyo', 'Pacific/Honolulu']) {
    const iso = isoForLocalDate('2026-12-09', tz);
    expect(localDate(iso, tz)).toBe('2026-12-09');
  }
});

it('formatShortDateEs formatea día y mes cortos', () => {
  expect(formatShortDateEs('2026-12-09')).toMatch(/9.*dic/i);
});
