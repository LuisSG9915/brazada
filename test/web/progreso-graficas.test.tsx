import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('offline');
  }),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));
import { StrengthCard } from '../../src/web/components/Strength';
import { TrainingWeekCard } from '../../src/web/components/TrainingWeekCard';
import { localDb } from '../../src/web/db/local';
import { cacheGentleMode } from '../../src/web/gentle-mode';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';
import { setUnits } from '../../src/web/units';

let n = 0;
const W = async (date: string, over = {}) => {
  const id = `w${++n}`;
  await localDb
    .table('workout')
    .put({ id, local_date: date, kind: 'gym', activity: 'fuerza', duration_min: 60, source: 'manual', ...over });
  return id;
};
const S = (workout_id: string, weight_kg: number, exercise_id = 'sq') =>
  localDb.table('gym_set').put({ id: `s${++n}`, workout_id, ord: 1, exercise_id, reps: 5, weight_kg });
const bench = () =>
  localDb.exercises.put({ id: 'sq', name: 'Sentadilla', muscle_groups: ['pecho'], images: [] } as never);

beforeEach(async () => {
  localStorage.clear();
  setUnits('metric');
  cacheGentleMode(false);
  await Promise.all(localDb.tables.map((t) => t.clear()));
  // Miércoles a mediodía.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-16T18:00:00Z') });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const bars = () => screen.findByRole('img', { name: /^Minutos por día/ });

it('la semana: siete días, con descanso, futuro y sesión sin duración', async () => {
  await W('2026-12-14', { duration_min: 45 });
  await W('2026-12-16', { duration_min: 0 });
  render(<TrainingWeekCard />);
  const chart = await bars();
  expect(chart.getAttribute('aria-label')).toBe(
    'Minutos por día: lunes 45, martes descanso, miércoles 1 sesión sin duración',
  );
  expect(chart.querySelectorAll('[data-day]')).toHaveLength(7);
  expect([...chart.querySelectorAll('[data-day]')].map((d) => d.getAttribute('data-day'))).toEqual([
    'si',
    'descanso',
    'si',
    'futuro',
    'futuro',
    'futuro',
    'futuro',
  ]);
});

it('series por músculo: marca de lo habitual, que el modo suave no muestra ni menciona', async () => {
  await bench();
  for (const d of ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']) await S(await W(d), 60);
  render(<TrainingWeekCard />);
  await waitFor(() => expect(document.querySelector('.muscle-usual')).toBeTruthy());
  cleanup();
  cacheGentleMode(true);
  render(<TrainingWeekCard />);
  await waitFor(() => expect(document.querySelector('.muscle-bar')).toBeTruthy());
  expect(document.querySelector('.muscle-usual')).toBeNull();
  expect(document.body.innerHTML).not.toContain('habitual');
});

const line = () => document.querySelector('.spark polyline');

it('fuerza: línea con dos sesiones de los últimos 90 días; ninguna con una', async () => {
  await bench();
  await S(await W('2026-08-01'), 100);
  await S(await W('2026-12-01'), 60);
  render(<StrengthCard />);
  await screen.findByRole('link', { name: /Sentadilla/ });
  expect(line()).toBeNull();
  cleanup();
  await S(await W('2026-12-15'), 70);
  render(<StrengthCard />);
  await waitFor(() => expect(line()).toBeTruthy());
  expect(line()!.getAttribute('points')!.split(' ')).toHaveLength(2);
});

it('fuerza: una serie sin cambios sale plana, y lo descargado aparece sin reabrir', async () => {
  render(<StrengthCard />);
  await bench();
  await S(await W('2026-11-20'), 60);
  await S(await W('2026-12-15'), 60);
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  await waitFor(() => expect(line()).toBeTruthy());
  const ys = line()!
    .getAttribute('points')!
    .split(' ')
    .map((p) => p.split(',')[1]);
  expect(ys[0]).toBe(ys[1]);
  expect(line()!.getAttribute('points')).not.toContain('NaN');
});

it('hoy sin entreno todavía no es descanso', async () => {
  await W('2026-12-14', { duration_min: 45 });
  render(<TrainingWeekCard />);
  const chart = await bars();
  expect(chart.getAttribute('aria-label')).toBe(
    'Minutos por día: lunes 45, martes descanso, miércoles aún sin entreno',
  );
  expect(chart.querySelectorAll('[data-day]')[2]!.getAttribute('data-day')).toBe('pendiente');
});
