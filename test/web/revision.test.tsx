import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';

const END = '2026-12-13';
const days = Array.from({ length: 28 }, (_, i) => ({ date: addDays(END, i - 27), kcal: i >= 21 ? 2000 : 0, protein_g: i >= 21 ? 140 : 0, meals: i >= 21 ? 3 : i >= 18 ? 1 : 0, workouts: i === 22 ? 1 : 0 }));
const progress = { end: END, days, targets: { kcal: 2100, protein_g: 140 }, weights: [], totals: { logged_days: 14, workouts: 1, swim_m: 0 } };
let reply: () => Promise<any>;
vi.mock('../../src/web/api', () => ({ apiJson: () => reply(), apiFetch: vi.fn() }));
import { Revision } from '../../src/web/screens/Revision';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => { reply = async () => progress; await localDb.meta.clear(); });

it('muestra destacados, números con comparación y el consejo', async () => {
  render(<Revision />);
  expect(await screen.findByText('Registraste comida 7 de 7 días')).toBeTruthy();
  expect(screen.getByText('Llegaste a tu proteína 7 días')).toBeTruthy();
  expect(screen.getByText(/\+4 días vs. semana anterior/)).toBeTruthy();
  expect(screen.getByLabelText('Para la próxima semana').textContent).toMatch(/Vas muy bien|entreno/);
  expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe('/progreso');
});

it('sin conexión y sin caché: pide abrir Progreso con señal', async () => {
  reply = async () => { throw new Error('offline'); };
  render(<Revision />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
});
