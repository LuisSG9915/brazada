// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';

vi.mock('../../src/web/today', async (orig) => ({
  ...(await orig<typeof import('../../src/web/today')>()),
  todayLocal: () => '2026-12-26',
}));

import { BuenasNoches } from '../../src/web/screens/BuenasNoches';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('ejecuta los 4 ciclos completos de 4-7-8 (76 s) y permite reiniciar', () => {
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  expect(screen.getByText('Ciclo 1 de 4')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar 4-7-8' }));

  act(() => {
    vi.advanceTimersByTime(4_000);
  });
  expect(screen.getByText(/Sostén con calma/)).toBeTruthy();

  act(() => {
    vi.advanceTimersByTime(7_000);
  });
  expect(screen.getByText(/Exhala largo/)).toBeTruthy();

  // Avanzar los 65 s restantes para completar los 4 ciclos
  act(() => {
    vi.advanceTimersByTime(65_000);
  });
  expect(screen.getByText(/4 ciclos completos/)).toBeTruthy();
  expect(screen.getByText('4 de 4')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Reiniciar' }));
  expect(screen.getByText('Ciclo 1 de 4')).toBeTruthy();
});

it('guarda checkboxes y estado nocturno en brazada.night_ritual', () => {
  render(
    <LocationProvider>
      <BuenasNoches />
    </LocationProvider>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Dejé el celular en silencio' }));
  fireEvent.click(screen.getByRole('button', { name: 'En calma' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar la noche' }));

  expect(screen.getByText(/Buenas noches\. Que descanses con calma\./)).toBeTruthy();
  const saved = JSON.parse(localStorage.getItem('brazada.night_ritual') ?? '{}');
  expect(saved).toMatchObject({ date: '2026-12-26', checks: ['phone'], mood: 'En calma' });
});
