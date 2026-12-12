import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));

import { Progreso } from '../../src/web/screens/Progreso';
import { localDb } from '../../src/web/db/local';

function data(over: Record<string, unknown> = {}) {
  const end = todayLocal();
  const days = Array.from({ length: 28 }, (_, i) => {
    const date = addDays(end, i - 27);
    const logged = i >= 24; // últimos 4 días
    return { date, kcal: logged ? 2000 : 0, protein_g: logged ? 120 : 0, meals: logged ? 2 : 0, workouts: i === 27 ? 1 : 0 };
  });
  return {
    end, days, targets: { kcal: 2400, protein_g: 144 },
    weights: [{ date: addDays(end, -20), kg: 82 }, { date: addDays(end, -10), kg: 81.4 }, { date: end, kg: 80.6 }],
    totals: { logged_days: 12, workouts: 3, swim_m: 400 }, ...over,
  };
}

beforeEach(async () => { apiJson.mockReset(); await Promise.all(localDb.tables.map((t) => t.clear())); });

it('muestra racha, peso e insignias ganadas', async () => {
  apiJson.mockResolvedValue(data());
  render(<Progreso />);
  expect(await screen.findByText('días seguidos')).toBeTruthy();
  expect(screen.getByLabelText('Racha').textContent).toMatch(/4/);
  expect(screen.getByText('80.6 kg')).toBeTruthy();
  expect(screen.getByText(/−1\.4 kg desde/)).toBeTruthy();
  expect(screen.getByLabelText('3 días seguidos: lograda')).toBeTruthy();
  expect(screen.getByLabelText(/Semana completa: Registra comidas 7 días seguidos/)).toBeTruthy();
  expect(screen.getByText(/\/7/)).toBeTruthy();
});

it('sin peso suficiente da una pista en vez de gráfica', async () => {
  apiJson.mockResolvedValue(data({ weights: [] }));
  render(<Progreso />);
  expect(await screen.findByText(/Registra tu peso un par de veces/)).toBeTruthy();
});

it('sin conexión usa lo último guardado', async () => {
  await localDb.meta.put({ key: 'progress:last', value: data() });
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  expect(await screen.findByText(/Sin conexión\. Mostrando lo último guardado/)).toBeTruthy();
  expect(screen.getByText('80.6 kg')).toBeTruthy();
});

it('sin conexión y sin caché lo dice', async () => {
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Progreso />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
});
