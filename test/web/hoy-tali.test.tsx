import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Hoy } from '../../src/web/screens/Hoy';
import { localDb } from '../../src/web/db/local';

const day = {
  consumed: {
    kcal: 2520,
    protein_g: 106,
    carbs_g: 200,
    fat_g: 40,
    fiber_g: 0,
    sodium_mg: 0,
    potassium_mg: 0,
    magnesium_mg: 0,
    calcium_mg: 0,
    iron_mg: 0,
  },
  water_ml: 750,
  water_logs: [],
  targets: { kcal: 2400, protein_g: 144, carbs_g: 314, fat_g: 64, water_ml: 3342 },
  remaining: { kcal: -120, protein_g: 38, carbs_g: 114, fat_g: 24 },
  avg7: { kcal: 2210, protein_g: 131 },
  workouts: [],
  meals: [],
  wellness: null,
};
const finding = { id: 'f1', title: 'Duermes mejor los días que entrenas', detail: '7.4 h contra 6.6 h', samples: 14 };

function api(over: Record<string, unknown> = {}, findings: unknown[] = []) {
  apiJson.mockImplementation(async (url: string) => {
    if (url.startsWith('/api/progress/findings/')) return { days_logged: 20, findings };
    if (url.startsWith('/api/progress/'))
      return { end: todayLocal(), totals: { logged_days: 400, workouts: 0, swim_m: 0 } };
    if (url.startsWith('/api/day/')) return { ...day, date: url.split('/').pop(), ...over };
    throw new Error('sin ruta');
  });
}
const calls = (part: string) => apiJson.mock.calls.filter(([u]) => String(u).includes(part)).length;

beforeEach(async () => {
  history.replaceState(null, '', '/');
  localStorage.clear();
  apiJson.mockReset();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('la banda muestra lo que pasa de la meta y la proteína contra su meta', async () => {
  api();
  const { container } = render(<Hoy />);
  await waitFor(() => expect(container.querySelector('.band-kcal')?.textContent).toBe('+120'));
  expect(screen.getByLabelText('Resumen del día').textContent).toMatch(/106 gde 144 g/);
});

it('cada elemento del diorama aparece con su registro', async () => {
  api({
    meals: [{ id: 'm', slot: 'comida', eaten_at: '', photo_key: null, kcal: 500, protein_g: 30, items: [] }],
    wellness: { hooper: null, sleep_h: 7 },
  });
  const { container } = render(<Hoy />);
  await waitFor(() => expect(container.querySelector('[data-item="food"]')).toBeTruthy());
  expect(container.querySelector('[data-item="workout"]')).toBeNull();
  expect(container.querySelector('[data-item="recovery"]')).toBeNull();
  expect(screen.getByText('Ya registraste: comida.')).toBeTruthy();
});

it('los brotes salen al guardar el ánimo, sin volver a pedir el día', async () => {
  api({ wellness: { hooper: null, sleep_h: 7 } });
  const { container } = render(<Hoy />);
  fireEvent.click(await screen.findByRole('button', { name: 'Bien' }));
  await waitFor(() => expect(container.querySelector('[data-item="recovery"]')).toBeTruthy());
  expect(calls('/api/day/')).toBe(1);
});

it('muestra un hallazgo real y lo conserva sin red', async () => {
  api({}, [finding]);
  const first = render(<Hoy />);
  expect(await screen.findByText(finding.title)).toBeTruthy();
  first.unmount();
  apiJson.mockRejectedValue(new Error('offline'));
  render(<Hoy />);
  expect(await screen.findByText(finding.title)).toBeTruthy();
});

it('sin evidencia no hay hallazgo, ni siquiera uno viejo guardado', async () => {
  await localDb.meta.put({ key: 'findings:first', value: finding });
  api({}, []);
  render(<Hoy />);
  await waitFor(() => expect(calls('/findings/')).toBe(1));
  await waitFor(() => expect(screen.queryByText(finding.title)).toBeNull());
});

it('un día pasado: tarde, sin pedir hallazgos y con la fecha en la captura', async () => {
  const yesterday = addDays(todayLocal(), -1);
  history.replaceState(null, '', `/?date=${yesterday}`);
  api({}, [finding]);
  const { container } = render(<Hoy />);
  expect((await screen.findByRole('link', { name: 'Foto de comida' })).getAttribute('href')).toBe(
    `/comida/nueva?captura=foto&date=${yesterday}`,
  );
  expect(screen.getByRole('link', { name: 'Añadir comida' }).getAttribute('href')).toBe(
    `/comida/nueva?date=${yesterday}`,
  );
  expect(container.querySelector('.diorama')!.getAttribute('data-time')).toBe('afternoon');
  await waitFor(() => expect(calls('/api/progress/')).toBe(1)); // solo el nivel
  expect(calls('/findings/')).toBe(0);
});

it('cambiar de fecha no arrastra la energía del otro día', async () => {
  const today = todayLocal();
  await localDb.table('wellness').put({ id: today, local_date: today, sleep_h: 8, deleted_at: null });
  api();
  const { container } = render(<Hoy />);
  await waitFor(() => expect(container.querySelector('.band-energy')?.textContent).toBe('100'));
  fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }));
  // Mientras carga el otro día no se ve ningún dato; después, el suyo.
  expect(container.querySelector('.band-energy')?.textContent).not.toBe('100');
  await waitFor(() => expect(container.querySelector('.band-energy')?.textContent).toBe('—'));
  history.replaceState(null, '', '/');
});

it('Hoy descarga el nivel sin haber abierto Progreso, y Tali abre su vestidor', async () => {
  api();
  render(<Hoy />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir vestidor de Tali' }));
  expect(await screen.findByText(/nivel 4 de 6/)).toBeTruthy();
});

it('un entreno registrado se resume y no se ofrece marcarlo', async () => {
  api({ workouts: [{ id: 'w', kind: 'gym', duration_min: 45, rpe: null, kcal_net: null }] });
  render(<Hoy />);
  expect((await screen.findByLabelText('Pilar de entreno')).textContent).toMatch(/1 sesión · 45 min/);
  expect(screen.getByRole('button', { name: 'Ver lo registrado' })).toBeTruthy();
});
