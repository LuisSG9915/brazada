import 'fake-indexeddb/auto';
import { waitFor, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextProgramDate, programSteps, programWorkoutId } from '../../src/shared/programs';
import { localDb } from '../../src/web/db/local';
import { Plan } from '../../src/web/screens/Plan';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('sin red');
  }),
  apiFetch: vi.fn(),
}));

// Sábado a mediodía.
const T = '2026-12-19';
beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-19T18:00:00Z') });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const programPlan = (over = {}) =>
  localDb.table('plan').put({
    id: 'p1',
    name: 'De cero a correr 30 minutos',
    program: 'cero_a_5k',
    program_days: '135',
    start_date: '2026-12-14',
    weeks: 9,
    days_per_week: 3,
    status: 'activo',
    ...over,
  });

it('los pasos salen de la sesión: tramos agrupados y segundos al colgarse', () => {
  expect(programSteps('cero_a_5k', 1)).toEqual([
    'Camina 5 min',
    '8 veces: corre 1 min y camina 1 min 30 s',
    'Camina 5 min',
  ]);
  expect(programSteps('cero_a_5k', 19)).toEqual(['Camina 5 min', 'Corre 20 min seguidos', 'Camina 5 min']);
  expect(programSteps('primera_dominada', 1)).toEqual([
    'Colgarse de la barra: 3 × 15 s',
    'Dominada escapular: 3 × 6',
    'Remo invertido: 3 × 8',
  ]);
});

it('el próximo día sale de los días marcados; sin días no hay fecha', () => {
  expect(nextProgramDate('135', T)).toBe('2026-12-21');
  expect(nextProgramDate('6', T)).toBe(T);
  expect(nextProgramDate('', T)).toBeNull();
});

it('el primer día de cada programa se ve antes de elegir, y al elegir dice cuándo empiezas', async () => {
  render(<Plan />);
  expect(await screen.findByText('8 veces: corre 1 min y camina 1 min 30 s')).toBeTruthy();
  expect(screen.getByText('Colgarse de la barra: 3 × 15 s')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Elegir' })[0]!);
  expect(screen.getByText('Empiezas el lunes 21 dic.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sábado' }));
  expect(screen.getByText('Empiezas hoy.')).toBeTruthy();
  for (const d of ['Lunes', 'Miércoles', 'Viernes', 'Sábado']) fireEvent.click(screen.getByRole('button', { name: d }));
  expect(screen.queryByText(/Empiezas/)).toBeNull();
});

it('en el programa activo dice qué día toca; con la sesión de hoy hecha, uno posterior', async () => {
  await programPlan();
  render(<Plan />);
  expect(await screen.findByText(/Hoy no es día de programa\. Toca el lunes 21 dic\./)).toBeTruthy();
  cleanup();
  await programPlan({ program_days: '16' });
  await localDb
    .table('workout')
    .put({ id: programWorkoutId('p1', 1, 'a'), local_date: T, activity: 'carrera', rpe: 5 });
  render(<Plan />);
  expect(await screen.findByText(/Ya hiciste la sesión de hoy\. La siguiente toca el lunes 21 dic\./)).toBeTruthy();
});

it('el programa y su avance aparecen al sincronizar, sin salir de la pantalla', async () => {
  render(<Plan />);
  await screen.findByRole('heading', { name: 'Programas para empezar' });
  await programPlan();
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  expect(await screen.findByRole('progressbar', { name: 'Avance del programa' })).toBeTruthy();
  await localDb
    .table('workout')
    .put({ id: programWorkoutId('p1', 1, 'a'), local_date: '2026-12-16', activity: 'carrera', rpe: 5 });
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  expect(await screen.findByRole('button', { name: 'Empezar sesión 2' })).toBeTruthy();
});

it('los días cambiados en otro teléfono llegan y no se pisan al tocar uno', async () => {
  await programPlan();
  render(<Plan />);
  await screen.findByText(/Toca el lunes 21 dic/);
  await programPlan({ program_days: '24', name: 'Nombre nuevo' });
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  expect(await screen.findByText(/Toca el martes 22 dic/)).toBeTruthy();
});

it('cambiar los días no pisa lo que ya cambió en la base', async () => {
  await programPlan();
  render(<Plan />);
  await screen.findByText(/Toca el lunes 21 dic/);
  await programPlan({ name: 'Nombre nuevo' });
  fireEvent.click(screen.getAllByRole('button', { pressed: false }).find((b) => b.classList.contains('chip'))!);
  await waitFor(async () => {
    const row = await localDb.table('plan').get('p1');
    expect(row.program_days).not.toBe('135');
    expect(row.name).toBe('Nombre nuevo');
  });
});
