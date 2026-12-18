import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(), apiFetch: vi.fn() }));

import { Respiracion } from '../../src/web/screens/Respiracion';
import { todayLocal } from '../../src/web/today';

beforeEach(() => {
  save.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('muestra los patrones y duraciones propios', () => {
  render(<Respiracion />);
  expect(screen.getByRole('button', { name: 'Caja 4-4-4-4' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '4-7-8' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Suave 4-6' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '1 min' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '5 min' })).toBeTruthy();
  expect(screen.getByText(/Inhala, sostén, exhala/)).toBeTruthy();
});

const phaseText = () => document.querySelector('.breath-phase')?.textContent ?? '';
/** Vacía la cola de renders y luego las microtareas de la cadena guardado → syncNow → mensaje. */
const flush = async () => {
  await act(async () => {});
  await act(async () => { await Promise.resolve(); });
};

it('Empezar muestra la fase guía y la cuenta regresiva', () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  expect(phaseText()).toBe('Inhala');
  expect(screen.getByText('1:00')).toBeTruthy();
  act(() => { vi.advanceTimersByTime(4000); });
  expect(phaseText()).toBe('Sostén');
  expect(screen.getByText('0:56')).toBeTruthy();
});

it('elegir otro patrón y duración cambia la guía antes de empezar', () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: '4-7-8' }));
  fireEvent.click(screen.getByRole('button', { name: '3 min' }));
  expect(screen.getByRole('button', { name: '4-7-8' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  expect(screen.getByText('3:00')).toBeTruthy();
  expect(phaseText()).toBe('Inhala');
});

it('completar 1 minuto registra la sesión y lo celebra', async () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  await flush();
  expect(save).toHaveBeenCalledWith('practice_log', expect.objectContaining({
    kind: 'respiracion', pattern: 'caja', minutes: 1, local_date: todayLocal(),
  }));
  expect(screen.getByText(/Sesión de 1 minuto registrada/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Empezar' })).toBeTruthy();
});

it('Terminar antes de 30 segundos descarta la sesión', () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  act(() => { vi.advanceTimersByTime(10_000); });
  fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
  expect(save).not.toHaveBeenCalled();
});

it('Terminar después de 30 segundos guarda la sesión corta', async () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  act(() => { vi.advanceTimersByTime(40_000); });
  fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
  await flush();
  expect(save).toHaveBeenCalledWith('practice_log', expect.objectContaining({
    kind: 'respiracion', pattern: 'caja', minutes: 0.7,
  }));
});

it('Pausa detiene el contador y Continuar lo retoma', () => {
  render(<Respiracion />);
  fireEvent.click(screen.getByRole('button', { name: 'Empezar' }));
  act(() => { vi.advanceTimersByTime(10_000); });
  fireEvent.click(screen.getByRole('button', { name: 'Pausa' }));
  expect(screen.getByText('En pausa')).toBeTruthy();
  act(() => { vi.advanceTimersByTime(5_000); });
  expect(screen.getByText('0:50')).toBeTruthy(); // el tiempo no corrió en pausa
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  act(() => { vi.advanceTimersByTime(2000); });
  expect(screen.getByText('0:48')).toBeTruthy();
});
