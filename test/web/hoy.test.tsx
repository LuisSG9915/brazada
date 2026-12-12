import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';
import { WATER_EVENT } from '../../src/web/water';

const day = {
  date: '2026-12-09',
  consumed: { kcal: 1500, protein_g: 106, carbs_g: 200, fat_g: 40, fiber_g: 0, sodium_mg: 0, potassium_mg: 0, magnesium_mg: 0, calcium_mg: 0, iron_mg: 0 },
  water_ml: 750,
  water_logs: [{ id: 'wl1', ml: 250, logged_at: '2026-12-09T10:00:00Z' }],
  targets: { kcal: 2406, protein_g: 144, carbs_g: 314, fat_g: 64, water_ml: 3342 },
  remaining: { kcal: 906, protein_g: 38, carbs_g: 114, fat_g: 24 },
  avg7: { kcal: 2210, protein_g: 131.5 },
  workouts: [], wellness: null, weight_kg: 80,
};

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiJson: (...a: unknown[]) => apiJson(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
const remove = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
  remove: (...a: any[]) => (remove as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Hoy } from '../../src/web/screens/Hoy';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  localStorage.clear();
  apiJson.mockReset();
  save.mockClear();
  remove.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('muestra lo que falta de proteína y kcal', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  expect(await screen.findByText('Faltan 38 g de proteína')).toBeTruthy();
  expect(screen.getByText('Faltan 906 kcal')).toBeTruthy();
  expect(screen.getByText(/131\.5 g/)).toBeTruthy();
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

it('un vaso de agua registrado desde la barra se suma sin recargar y se puede deshacer', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  window.dispatchEvent(new CustomEvent(WATER_EVENT, { detail: { id: 'w9', ml: 250, logged_at: '2026-12-09T11:00:00Z', local_date: todayLocal() } }));
  await waitFor(() => expect(screen.getByText(/Quitar último vaso \(−250 ml\)/)).toBeTruthy());
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar último vaso de agua' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('water_log', 'w9'));
});

it('sin check-in de hoy muestra el aviso', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  expect((await screen.findByRole('link', { name: /Check-in matutino/ })).getAttribute('href')).toBe('/checkin');
});

it('sin conexión muestra comidas, entrenos y sueño guardados en el teléfono', async () => {
  const d = todayLocal();
  await localDb.foods.put({ id: 'f1', name_es: 'Huevo cocido' });
  await localDb.table('meal').put({ id: 'm_loc', local_date: d, eaten_at: `${d}T13:00:00Z`, slot: 'comida' });
  await localDb.table('meal_item').put({ id: 'mi_loc', meal_id: 'm_loc', food_id: 'f1', grams: 100, kcal: 155, protein_g: 13, carbs_g: 1.1, fat_g: 11 });
  await localDb.table('workout').put({ id: 'w_loc', local_date: d, kind: 'swim', duration_min: 40, rpe: 6, kcal_net: 250 });
  await localDb.table('wellness').put({ id: d, local_date: d, sleep_h: 7.5, sleep_quality: 2, hooper: 10 });
  apiJson.mockRejectedValue(new TypeError('offline'));

  render(<Hoy />);
  expect(await screen.findByText(/Sin conexión/)).toBeTruthy();
  expect(screen.getByText(/Huevo cocido/)).toBeTruthy();
  expect(screen.getByText(/Natación/)).toBeTruthy();
  expect(screen.getByText(/7 h 30 min/)).toBeTruthy();
});

it('con fases guardadas, la tarjeta de sueño muestra puntuación, hipnograma y % por fase y enlaza al detalle', async () => {
  const d = todayLocal();
  const stages = [['awake', '2026-12-01T00:00:00Z', '2026-12-01T00:24:00Z'], ['light', '2026-12-01T00:24:00Z', '2026-12-01T03:12:00Z'], ['rem', '2026-12-01T03:12:00Z', '2026-12-01T04:48:00Z'], ['deep', '2026-12-01T04:48:00Z', '2026-12-01T06:24:00Z'], ['light', '2026-12-01T06:24:00Z', '2026-12-01T08:00:00Z']];
  await localDb.table('wellness').put({ id: d, local_date: d, sleep_h: 8, bed_time: '23:00', sleep_quality: 2, hooper: 10, sleep_stages: JSON.stringify(stages) });
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  const card = await screen.findByRole('link', { name: /^Sueño de anoche: 8 h, puntuación \d+/ });
  expect(card.getAttribute('href')).toBe('/sueno');
  expect(card.textContent).toContain('20%'); // profundo
  expect(card.querySelector('svg.hypno-svg, .hypno svg')).toBeTruthy();
});

it('con conexión también muestra la tarjeta con fases (vienen de la base local)', async () => {
  const d = todayLocal();
  const stages = [['light', '2026-12-01T00:00:00Z', '2026-12-01T04:00:00Z'], ['deep', '2026-12-01T04:00:00Z', '2026-12-01T06:00:00Z']];
  await localDb.table('wellness').put({ id: d, local_date: d, sleep_h: 6, bed_time: '23:00', hooper: 10, sleep_stages: JSON.stringify(stages) });
  apiJson.mockResolvedValue({ ...day, date: d, wellness: { hooper: 10, sleep_h: 6, sleep_quality: null } });
  render(<Hoy />);
  expect(await screen.findByRole('link', { name: /^Sueño de anoche: 6 h/ })).toBeTruthy();
});

it('sin sinc de fases la tarjeta de sueño sigue siendo la línea simple', async () => {
  const d = todayLocal();
  await localDb.table('wellness').put({ id: d, local_date: d, sleep_h: 7, hooper: 10 });
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  expect(await screen.findByText(/Anoche dormiste/)).toBeTruthy();
  expect(screen.queryByRole('link', { name: /^Sueño de anoche/ })).toBeNull();
});

it('sin modo detalle el entreno no muestra RPE ni calidad de sueño', async () => {
  apiJson.mockResolvedValue({
    ...day, wellness: { hooper: 12, sleep_h: 7.5, sleep_quality: 2 },
    workouts: [{ id: 'w1', kind: 'swim', stroke: 'crol', distance_m: 250, duration_min: 8, rpe: 5, load_srpe: 40, kcal_net: 55.2 }],
  });
  render(<Hoy />);
  expect((await screen.findByText(/Natación \(crol\)/)).textContent).not.toMatch(/RPE/);
  expect(screen.getByText(/Anoche dormiste/).textContent).not.toMatch(/calidad/);
});

it('lista los entrenos del día con estilo y distancia y permite eliminar uno', async () => {
  localStorage.setItem('brazada.detail_mode', '1');
  apiJson.mockResolvedValue({
    ...day,
    workouts: [{ id: 'w1', kind: 'swim', stroke: 'crol', distance_m: 250, duration_min: 8, rpe: 5, load_srpe: 40, kcal_net: 55.2 }],
  });
  render(<Hoy />);
  expect((await screen.findByText(/Natación \(crol\)/)).textContent).toMatch(/250 m · 8 min.*RPE 5.*55 kcal/);
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar entreno Natación' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('workout', 'w1'));
});

it('avisa cuando hay registros que el servidor rechazó', async () => {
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

it('lista las comidas del día con miniatura, enlace Editar y botón Quitar', async () => {
  apiJson.mockResolvedValue({
    ...day,
    meals: [{ id: 'm1', slot: 'comida', eaten_at: '2026-12-09T14:00:00Z', photo_key: 'u1/abc.webp', kcal: 420, protein_g: 32, items: ['Pollo', 'Arroz'] }],
  });
  render(<Hoy />);
  const img = (await screen.findByAltText('Comida')) as HTMLImageElement;
  expect(img.getAttribute('src')).toBe('/api/meals/photo/u1/abc.webp');
  expect(screen.getByText(/Pollo, Arroz/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Editar' }).getAttribute('href')).toBe('/comida/editar/m1');
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar comida Comida' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('meal', 'm1'));
});

it('navega al día anterior y bloquea avanzar al futuro desde Hoy', async () => {
  const today = todayLocal();
  const yesterday = addDays(today, -1);
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  const nextBtn = (await screen.findByRole('button', { name: 'Día siguiente' })) as HTMLButtonElement;
  expect(nextBtn.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith(`/api/day/${yesterday}`));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ayer');
  expect(nextBtn.disabled).toBe(false);
});

const planProfile = (activities: string[], entry: Record<string, unknown>) => ({
  activities, equipment: { natacion: [], gimnasio: [], casa: [] }, onboarding_state: 'done', updated_at: 'x',
  week: Array.from({ length: 7 }, () => entry),
});
const withProfile = (p: unknown, d: unknown = day) => apiJson.mockImplementation(async (path: string) => (path === '/api/training-profile' ? p : d));

it('Hoy muestra "Hoy: natación · con entrenador · 60 min" según el horario', async () => {
  localStorage.clear();
  withProfile(planProfile(['natacion'], { activity: 'natacion', minutes: 60, coach: true }));
  render(<Hoy />);
  const link = await screen.findByRole('link', { name: 'Hoy: natación · con entrenador · 60 min' });
  expect(link.getAttribute('href')).toContain('/entreno/sugerido');
});

it('Hoy muestra "Hoy: descanso" y nada de alberca para un usuario solo de caminata y casa en día de descanso', async () => {
  localStorage.clear();
  withProfile(planProfile(['caminata', 'casa'], { activity: 'descanso', minutes: 30, coach: false }));
  render(<Hoy />);
  expect(await screen.findByText('Hoy: descanso')).toBeTruthy();
  expect(screen.queryByText(/natación/i)).toBeNull();
  expect(screen.queryByText(/alberca/i)).toBeNull();
});

it('Hoy marca el plan como hecho si hay un entreno de esa actividad en el día', async () => {
  localStorage.clear();
  withProfile(planProfile(['gimnasio'], { activity: 'gimnasio', minutes: 45, coach: false }),
    { ...day, workouts: [{ id: 'w1', kind: 'gym', activity: 'fuerza', duration_min: 40, rpe: 6, kcal_net: null }] });
  render(<Hoy />);
  expect(await screen.findByText('Hoy: gimnasio · 45 min · ✓ hecho')).toBeTruthy();
});

it('Hoy muestra la racha desde las comidas locales y no muestra nada sin racha', async () => {
  apiJson.mockResolvedValue(day);
  const { container, unmount } = render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  expect(container.querySelector('.streak-badge')).toBeNull();
  unmount();
  for (const n of [0, 1, 2]) await localDb.table('meal').put({ id: `sm${n}`, local_date: addDays(todayLocal(), -n) });
  render(<Hoy />);
  expect(await screen.findByRole('link', { name: 'Racha: 3 días seguidos' })).toBeTruthy();
});
