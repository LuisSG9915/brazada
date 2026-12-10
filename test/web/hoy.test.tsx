import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const day = {
  date: '2026-12-09',
  consumed: { kcal: 1500, protein_g: 106, carbs_g: 200, fat_g: 40, fiber_g: 0, sodium_mg: 0, potassium_mg: 0, magnesium_mg: 0, calcium_mg: 0, iron_mg: 0 },
  water_ml: 750,
  targets: { kcal: 2406, protein_g: 144, carbs_g: 314, fat_g: 64, water_ml: 3342 },
  remaining: { kcal: 906, protein_g: 38, carbs_g: 114, fat_g: 24 },
  avg7: { kcal: 2210, protein_g: 131.5 },
  workouts: [], wellness: null, weight_kg: 80,
};

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Hoy } from '../../src/web/screens/Hoy';

beforeEach(() => { apiJson.mockReset(); save.mockClear(); });

it('muestra lo que falta de proteína y kcal', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  expect(await screen.findByText('Faltan 38 g de proteína')).toBeTruthy();
  expect(screen.getByText('Faltan 906 kcal')).toBeTruthy();
  expect(screen.getByText(/131\.5 g/)).toBeTruthy(); // promedio 7 días
});

it('meta superada se dice en positivo', async () => {
  apiJson.mockResolvedValue({ ...day, remaining: { ...day.remaining, protein_g: -6 } });
  render(<Hoy />);
  expect(await screen.findByText('Meta de proteína cumplida (+6 g)')).toBeTruthy();
});

it('sin metas pide completar el perfil', async () => {
  apiJson.mockResolvedValue({ ...day, targets: null, remaining: null, reason: 'perfil_incompleto' });
  render(<Hoy />);
  const link = await screen.findByRole('link', { name: /Completa tu perfil/ });
  expect(link.getAttribute('href')).toBe('/perfil');
});

it('+250 ml guarda un water_log', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  fireEvent.click(await screen.findByRole('button', { name: '+250 ml de agua' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('water_log', expect.objectContaining({ ml: 250, local_date: expect.any(String), id: expect.any(String) })));
});

it('sin check-in de hoy muestra el aviso', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  expect((await screen.findByRole('link', { name: /Check-in matutino/ })).getAttribute('href')).toBe('/checkin');
});

it('sin conexión muestra lo guardado en el teléfono', async () => {
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  expect(await screen.findByText(/Sin conexión/)).toBeTruthy();
});

it('lista los entrenos del día', async () => {
  apiJson.mockResolvedValue({ ...day, workouts: [{ id: 'w1', kind: 'swim', duration_min: 52, rpe: 6, load_srpe: 312, kcal_net: 315.3 }] });
  render(<Hoy />);
  expect((await screen.findByText(/Natación/)).textContent).toMatch(/52 min.*RPE 6.*315 kcal/);
});

it('avisa cuando hay registros que el servidor rechazó', async () => {
  const { localDb } = await import('../../src/web/db/local');
  await localDb.meta.put({ key: 'rejected', value: [{ id: 'x', entity: 'meal_item', reason: 'datos_invalidos', at: 'now' }] });
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  expect(await screen.findByText(/1 registro no se pudo guardar/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
  await waitFor(async () => expect(await localDb.meta.get('rejected')).toBeUndefined());
});

it('muestra el sueño de anoche', async () => {
  apiJson.mockResolvedValue({ ...day, wellness: { hooper: 12, sleep_h: 7.25, sleep_quality: 2 } });
  render(<Hoy />);
  expect((await screen.findByText(/Anoche dormiste/)).textContent).toMatch(/7 h 15 min/);
});

it('lista las comidas del día con miniatura cuando tienen photo_key', async () => {
  apiJson.mockResolvedValue({
    ...day,
    meals: [{ id: 'm1', slot: 'comida', eaten_at: '2026-12-09T14:00:00Z', photo_key: 'u1/abc.webp', kcal: 420, protein_g: 32, items: ['Pollo', 'Arroz'] }],
  });
  render(<Hoy />);
  const img = (await screen.findByAltText('Comida')) as HTMLImageElement;
  expect(img.getAttribute('src')).toBe('/api/meals/photo/u1/abc.webp');
  expect(screen.getByText(/Pollo, Arroz/)).toBeTruthy();
});
