import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';

const END = '2026-12-13';
const days = Array.from({ length: 28 }, (_, i) => ({
  date: addDays(END, i - 27),
  kcal: i >= 21 ? 2000 : 0,
  protein_g: i >= 21 ? 140 : 0,
  meals: i >= 21 ? 3 : i >= 18 ? 1 : 0,
  workouts: i === 22 ? 1 : 0,
}));
const progress = {
  end: END,
  days,
  targets: { kcal: 2100, protein_g: 140 },
  weights: [],
  totals: { logged_days: 14, workouts: 1, swim_m: 0 },
};
let reply: () => Promise<any>;
vi.mock('../../src/web/api', () => ({ apiJson: () => reply(), apiFetch: vi.fn() }));
import { Revision } from '../../src/web/screens/Revision';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  reply = async () => progress;
  await Promise.all([localDb.meta.clear(), localDb.table('wellness').clear(), localDb.table('workout').clear()]);
});

it('muestra destacados, números con comparación y el consejo', async () => {
  render(<Revision />);
  expect(await screen.findByText('Registraste comida 7 de 7 días')).toBeTruthy();
  expect(screen.getByText('Llegaste a tu proteína 7 días')).toBeTruthy();
  expect(screen.getByText(/4 más que la anterior/)).toBeTruthy();
  expect(screen.getByLabelText('Para la próxima semana').textContent).toMatch(/Vas muy bien|entreno/);
  expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe('/progreso');
});

/** Simula teléfono sin señal (navigator.onLine) durante una prueba. */
const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true });

it('sin conexión y sin caché: pide abrir Progreso con señal', async () => {
  setOnline(false);
  reply = async () => {
    throw new Error('offline');
  };
  render(<Revision />);
  expect(await screen.findByText('Sin conexión')).toBeTruthy();
  setOnline(true);
});

it('muestra el estado del TDEE adaptativo cuando viene en el progreso', async () => {
  reply = async () => ({
    ...progress,
    tdee_status: {
      confidence: 'media',
      valid_weeks: 3,
      is_adaptive: true,
      tdee_kcal: 2480,
      week_logged_days: 5,
      week_weigh_ins: 1,
      min_logged_days: 5,
      min_weigh_ins: 2,
    },
  });
  render(<Revision />);
  const card = await screen.findByLabelText('Calibración de calorías');
  expect(card.textContent).toMatch(/Metas calibradas · confianza media/);
  expect(card.textContent).toMatch(/Te falta 1 pesaje esta semana/);
});

it('muestra sueño promedio, metros nadados, tendencia de peso EMA y acción sugerida', async () => {
  await localDb.table('wellness').put({ id: '2026-12-10', local_date: '2026-12-10', sleep_h: 6.0 });
  await localDb.table('wellness').put({ id: '2026-12-12', local_date: '2026-12-12', sleep_h: 6.4 });
  await localDb
    .table('workout')
    .put({ id: 'sw_loc', local_date: '2026-12-11', kind: 'swim', distance_m: 2000, duration_min: 50 });
  reply = async () => ({
    ...progress,
    weights: [
      { date: '2026-12-01', kg: 80 },
      { date: '2026-12-12', kg: 79.2 },
    ],
  });

  render(<Revision />);
  const numbers = await screen.findByLabelText('Números');
  expect(numbers.textContent).toMatch(/Natación.*2000 m/);
  expect(numbers.textContent).toMatch(/Sueño promedio.*6 h 12 min/);
  expect(numbers.textContent).toMatch(/Tendencia de peso/);
  const next = screen.getByLabelText('Para la próxima semana');
  expect(next.textContent).toMatch(/Acción sugerida:/);
  expect(next.textContent).toMatch(/Acuéstate 30 minutos antes/);
});
