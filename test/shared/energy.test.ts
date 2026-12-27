import { it, expect } from 'vitest';
import { energyFor, ENERGY_MIN_SAMPLES, type EnergyDay } from '../../src/shared/energy';
import { addDays } from '../../src/shared/dates';

const TODAY = '2026-12-09';
const day = (local_date: string, extra: Partial<EnergyDay> = {}): EnergyDay => ({ local_date, ...extra });

/** Base personal: `n` días previos con VFC 60 y FC en reposo 55. */
const base = (n: number, from = TODAY) =>
  Array.from({ length: n }, (_, i) => day(addDays(from, -1 - i), { hrv_ms: 60, resting_hr: 55 }));

it('sin datos: hasData false y sin puntaje', () => {
  expect(energyFor(null, [])).toMatchObject({ hasData: false, score: null, level: null });
  expect(energyFor(day(TODAY), [])).toMatchObject({ hasData: false, score: null, level: null });
  expect(energyFor(undefined, base(6))).toMatchObject({ hasData: false });
});

it('alta: VFC y FC en reposo mejores que la base, 8 h de sueño, check-in bueno y ánimo alto', () => {
  const r = energyFor(
    day(TODAY, {
      hrv_ms: 80,
      resting_hr: 50,
      sleep_h: 8,
      sleep_quality: 2,
      fatigue: 2,
      stress: 2,
      soreness: 2,
      mood: 5,
    }),
    base(6),
  );
  expect(r.hasData).toBe(true);
  expect(r.baseInsuficiente).toBe(false);
  expect(r.level).toBe('alta');
  expect(r.score).toBeGreaterThanOrEqual(90);
  expect(r.notes).toContain('VFC por encima de tu base');
});

it('baja: VFC y FC en reposo peores que la base, poco sueño, check-in malo y ánimo bajo', () => {
  const r = energyFor(
    day(TODAY, {
      hrv_ms: 40,
      resting_hr: 65,
      sleep_h: 4.5,
      sleep_quality: 6,
      fatigue: 7,
      stress: 6,
      soreness: 7,
      mood: 1,
    }),
    base(6),
  );
  expect(r.level).toBe('baja');
  expect(r.score).toBeLessThanOrEqual(15);
  // Las notas se limitan a 3: las causas más pesadas primero.
  expect(r.notes).toEqual(['VFC por debajo de tu base', 'FC en reposo más alta de lo normal', 'Dormiste poco']);
});

it('normal: día típico con la base personal', () => {
  const r = energyFor(day(TODAY, { hrv_ms: 60, resting_hr: 55, sleep_h: 7, stress: 4, fatigue: 4 }), base(6));
  expect(r.level).toBe('normal');
  expect(r.score).toBeGreaterThanOrEqual(40);
  expect(r.score).toBeLessThan(65);
});

it('base insuficiente: menos de 5 muestras no usa VFC/FC pero sí el resto del día', () => {
  const r = energyFor(day(TODAY, { hrv_ms: 70, resting_hr: 54, sleep_h: 7.5 }), base(ENERGY_MIN_SAMPLES - 1));
  expect(r.hasData).toBe(true);
  expect(r.baseInsuficiente).toBe(true);
  expect(r.notes.join(' ')).toMatch(/historial suficiente/i);
  // Sin base no se compara VFC: el puntaje sale solo del sueño (7.5 h → 87.5).
  expect(r.score).toBe(88);
});

it('la base solo usa los últimos 28 días', () => {
  const vieja = Array.from({ length: 10 }, (_, i) => day(addDays(TODAY, -30 - i), { hrv_ms: 60, resting_hr: 55 }));
  const r = energyFor(day(TODAY, { hrv_ms: 80, resting_hr: 50, sleep_h: 7 }), vieja);
  expect(r.baseInsuficiente).toBe(true);
  expect(r.notes.join(' ')).not.toMatch(/VFC por encima/);
});

it('solo check-in: puntaje con lo que hay sin datos de reloj', () => {
  const r = energyFor(day(TODAY, { stress: 6, fatigue: 6 }), []);
  expect(r.hasData).toBe(true);
  expect(r.baseInsuficiente).toBe(true);
  expect(r.score).toBe(17); // (7-6)/6 ≈ 16.7
  expect(r.level).toBe('baja');
  expect(r.notes).toContain('Estrés o fatiga altos');
});

it('solo ánimo: el ánimo por sí solo da puntaje', () => {
  const r = energyFor(day(TODAY, { mood: 4 }), []);
  expect(r.hasData).toBe(true);
  expect(r.score).toBe(75);
  expect(r.level).toBe('alta');
});

it('valores fuera de rango se ignoran (sueño negativo, ánimo 6, ítems Hooper 8)', () => {
  const r = energyFor(
    day(TODAY, { sleep_h: -1, mood: 6, stress: 8, hrv_ms: -5, resting_hr: 0 } as Partial<EnergyDay>),
    base(6),
  );
  expect(r.hasData).toBe(false);
});
