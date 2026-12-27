import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));

import { clearLocalData, localDb } from '../../src/web/db/local';
import { PROGRESS_CACHE_KEY, readGearChoice, readTali, refreshTali } from '../../src/web/tali';
import { Vestidor } from '../../src/web/components/Vestidor';
import { Mascot } from '../../src/web/components/Mascot';
import { todayLocal } from '../../src/web/today';

const KEY = 'brazada.tali_gear';
const progress = (logged_days: number, week_streak = 0, end = todayLocal()) =>
  localDb.meta.put({
    key: PROGRESS_CACHE_KEY,
    value: { end, totals: { logged_days, workouts: 0, swim_m: 0, week_streak } },
  });

beforeEach(async () => {
  apiJson.mockReset();
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('sin progreso descargado no inventa un nivel', async () => {
  expect(await readTali()).toBeNull();
  render(<Vestidor open onClose={() => undefined} />);
  expect(screen.getByText('Con señal verás aquí su nivel.')).toBeTruthy();
});

it('romper la racha semanal no quita nivel', async () => {
  await progress(350, 10); // 700 + 200 = 900
  expect(await readTali()).toMatchObject({ level: 4, xp: 900 });
  await progress(350, 0);
  expect(await readTali()).toMatchObject({ level: 4, xp: 900 });
});

it('otra cuenta en el mismo teléfono no hereda nivel ni accesorios', async () => {
  await progress(400);
  await readTali();
  localStorage.setItem(KEY, '{"mano":"coffee"}');
  await clearLocalData();
  expect(await readTali()).toBeNull();
  expect(readGearChoice()).toEqual({});
});

it('una elección corrupta o bloqueada no rompe el dibujo', async () => {
  localStorage.setItem(KEY, '{no es json');
  expect(readGearChoice()).toEqual({});
  localStorage.setItem(KEY, '[1]');
  expect(readGearChoice()).toEqual({});
  localStorage.setItem(KEY, '{"cabeza":"crown"}');
  await progress(75);
  const { container } = render(<Mascot mood="happy" />);
  await waitFor(() => expect(container.querySelector('[data-gear="goggles"]')).toBeTruthy());
  expect(container.querySelector('[data-gear="crown"]')).toBeNull();
});

it('el vestidor equipa, quita y bloquea; Escape cierra', async () => {
  await progress(200); // nivel 3
  const onClose = vi.fn();
  render(<Vestidor open onClose={onClose} />);
  const band = await screen.findByRole('button', { name: 'Banda deportiva', pressed: true });
  expect((screen.getByRole('button', { name: 'Corona · nivel 6' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Lentes de natación' }));
  await screen.findByRole('button', { name: 'Lentes de natación', pressed: true });
  expect(band.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Lentes de natación' }));
  await waitFor(() => expect(readGearChoice()).toEqual({ frente: null }));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});

it('el vestidor cambia momentos interactivos y escenarios del Diorama con limpieza al cerrar sesión', async () => {
  const { readTaliScene } = await import('../../src/web/tali');
  await progress(200);
  render(<Vestidor open onClose={() => undefined} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Abrazar' }));
  expect(screen.getByText(/Un abrazo calientito/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Playa tranquila' }));
  expect(readTaliScene()).toBe('playa');
  expect(screen.getByText('Escenario guardado ✓')).toBeTruthy();

  await clearLocalData();
  expect(readTaliScene()).toBe('pradera');
});

it('actualiza el progreso si falta o es de otro día, y calla sin señal', async () => {
  apiJson.mockResolvedValue({ end: todayLocal(), totals: { logged_days: 75, workouts: 0, swim_m: 0 } });
  await refreshTali();
  expect(await readTali()).toMatchObject({ level: 2 });
  await refreshTali();
  expect(apiJson).toHaveBeenCalledTimes(1);
  await progress(75, 0, '2020-01-01');
  apiJson.mockRejectedValue(new Error('offline'));
  await expect(refreshTali()).resolves.toBeUndefined();
});
