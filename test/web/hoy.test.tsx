import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/preact';
import { addDays } from '../../src/shared/dates';
import { mondayOf } from '../../src/shared/tdee';
import { defaultTrainingProfile } from '../../src/shared/training-profile';
import { todayLocal } from '../../src/web/today';
import { WATER_EVENT } from '../../src/web/water';
import { cacheGentleMode } from '../../src/web/gentle-mode';
import { MEDS_EVENT } from '../../src/web/meds';

const day = {
  date: '2026-12-09',
  consumed: {
    kcal: 1500,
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
  water_logs: [{ id: 'wl1', ml: 250, logged_at: '2026-12-09T10:00:00Z' }],
  targets: { kcal: 2406, protein_g: 144, carbs_g: 314, fat_g: 64, water_ml: 3342 },
  remaining: { kcal: 906, protein_g: 38, carbs_g: 114, fat_g: 24 },
  avg7: { kcal: 2210, protein_g: 131.5 },
  workouts: [],
  wellness: null,
  weight_kg: 80,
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
const minor = vi.fn(async () => false);
vi.mock('../../src/web/consent-gate', () => ({ needsConsent: async () => false, isMinorProfile: () => minor() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

const updateWidget = vi.fn(async (_p: { date: string; water_ml: number; [k: string]: unknown }) => {});
vi.mock('../../src/web/widget', () => ({
  updateWidget: (p: { date: string; water_ml: number; [k: string]: unknown }) => updateWidget(p),
  clearWidget: vi.fn(async () => {}),
}));

import { Hoy } from '../../src/web/screens/Hoy';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  history.replaceState(null, '', '/');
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
  expect(link.getAttribute('href')).toBe('/perfil/cuerpo');
});

it('un vaso de agua registrado desde la barra se suma sin recargar y se puede deshacer', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  window.dispatchEvent(
    new CustomEvent(WATER_EVENT, {
      detail: { id: 'w9', ml: 250, logged_at: '2026-12-09T11:00:00Z', local_date: todayLocal() },
    }),
  );
  await waitFor(() => expect(screen.getByText(/Quitar último vaso \(−250 ml\)/)).toBeTruthy());
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar último vaso de agua' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('water_log', 'w9'));
});

it('permite sumar un vaso de +250 ml en un toque desde la leyenda de Agua', async () => {
  apiJson.mockResolvedValue({ ...day, date: todayLocal() });
  render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  fireEvent.click(screen.getByRole('button', { name: 'Agregar 250 ml de agua' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('water_log', expect.objectContaining({ ml: 250, local_date: todayLocal() })),
  );
  await waitFor(() => expect(screen.getByText(/1000/)).toBeTruthy());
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
  await localDb.table('meal_item').put({
    id: 'mi_loc',
    meal_id: 'm_loc',
    food_id: 'f1',
    grams: 100,
    kcal: 155,
    protein_g: 13,
    carbs_g: 1.1,
    fat_g: 11,
  });
  await localDb
    .table('workout')
    .put({ id: 'w_loc', local_date: d, kind: 'swim', duration_min: 40, rpe: 6, kcal_net: 250 });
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
  const stages = [
    ['awake', '2026-12-01T00:00:00Z', '2026-12-01T00:24:00Z'],
    ['light', '2026-12-01T00:24:00Z', '2026-12-01T03:12:00Z'],
    ['rem', '2026-12-01T03:12:00Z', '2026-12-01T04:48:00Z'],
    ['deep', '2026-12-01T04:48:00Z', '2026-12-01T06:24:00Z'],
    ['light', '2026-12-01T06:24:00Z', '2026-12-01T08:00:00Z'],
  ];
  await localDb.table('wellness').put({
    id: d,
    local_date: d,
    sleep_h: 8,
    bed_time: '23:00',
    sleep_quality: 2,
    hooper: 10,
    sleep_stages: JSON.stringify(stages),
  });
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  const card = await screen.findByRole('link', { name: /^Sueño de anoche: 8 h, puntuación \d+/ });
  expect(card.getAttribute('href')).toBe('/sueno');
  expect(card.textContent).toContain('20%'); // profundo
  expect(card.querySelector('svg.hypno-svg, .hypno svg')).toBeTruthy();
});

it('con conexión también muestra la tarjeta con fases (vienen de la base local)', async () => {
  const d = todayLocal();
  const stages = [
    ['light', '2026-12-01T00:00:00Z', '2026-12-01T04:00:00Z'],
    ['deep', '2026-12-01T04:00:00Z', '2026-12-01T06:00:00Z'],
  ];
  await localDb
    .table('wellness')
    .put({ id: d, local_date: d, sleep_h: 6, bed_time: '23:00', hooper: 10, sleep_stages: JSON.stringify(stages) });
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
    ...day,
    wellness: { hooper: 12, sleep_h: 7.5, sleep_quality: 2 },
    workouts: [
      {
        id: 'w1',
        kind: 'swim',
        stroke: 'crol',
        distance_m: 250,
        duration_min: 8,
        rpe: 5,
        load_srpe: 40,
        kcal_net: 55.2,
      },
    ],
  });
  render(<Hoy />);
  expect((await screen.findByText(/Natación \(crol\)/)).textContent).not.toMatch(/RPE/);
  expect(screen.getByText(/Anoche dormiste/).textContent).not.toMatch(/calidad/);
});

it('lista los entrenos del día con estilo y distancia y permite eliminar uno', async () => {
  localStorage.setItem('brazada.detail_mode', '1');
  apiJson.mockResolvedValue({
    ...day,
    workouts: [
      {
        id: 'w1',
        kind: 'swim',
        stroke: 'crol',
        distance_m: 250,
        duration_min: 8,
        rpe: 5,
        load_srpe: 40,
        kcal_net: 55.2,
      },
    ],
  });
  render(<Hoy />);
  expect((await screen.findByText(/Natación \(crol\)/)).textContent).toMatch(/250 m · 8 min.*RPE 5.*55 kcal/);
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar entreno Natación' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('workout', 'w1'));
});

it('avisa cuando hay registros que el servidor rechazó', async () => {
  await localDb.meta.put({
    key: 'rejected',
    value: [{ id: 'x', entity: 'meal_item', reason: 'datos_invalidos', at: 'now' }],
  });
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
    meals: [
      {
        id: 'm1',
        slot: 'comida',
        eaten_at: '2026-12-09T14:00:00Z',
        photo_key: 'u1/abc.webp',
        kcal: 420,
        protein_g: 32,
        items: ['Pollo', 'Arroz'],
      },
    ],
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
  activities,
  equipment: { natacion: [], gimnasio: [], casa: [] },
  onboarding_state: 'done',
  updated_at: 'x',
  week: Array.from({ length: 7 }, () => entry),
});
const withProfile = (p: unknown, d: unknown = day) =>
  apiJson.mockImplementation(async (path: string) => (path === '/api/training-profile' ? p : d));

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
  withProfile(planProfile(['gimnasio'], { activity: 'gimnasio', minutes: 45, coach: false }), {
    ...day,
    workouts: [{ id: 'w1', kind: 'gym', activity: 'fuerza', duration_min: 40, rpe: 6, kcal_net: null }],
  });
  render(<Hoy />);
  expect(await screen.findByText('Hoy: gimnasio · 45 min · ✓ hecho')).toBeTruthy();
});

it('cada entreno de Hoy despliega sus series', async () => {
  localStorage.clear();
  await localDb.exercises.put({
    id: 'ex_sentadilla',
    name: 'Sentadilla',
    muscle_groups: [],
    place: 'barra',
    images: [],
  } as any);
  await localDb.table('gym_set').put({
    id: 'g1',
    workout_id: 'w1',
    ord: 1,
    exercise_id: 'ex_sentadilla',
    reps: 10,
    weight_kg: 60,
    rir: 2,
    updated_at: 'x',
  });
  apiJson.mockResolvedValue({
    ...day,
    workouts: [{ id: 'w1', kind: 'gym', activity: 'fuerza', duration_min: 40, rpe: 6, kcal_net: null }],
  });
  render(<Hoy />);
  fireEvent.click(await screen.findByText('Ver series'));
  expect(screen.getByText('Sentadilla · 10 × 60 kg')).toBeTruthy();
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

it('stale-while-revalidate: pinta datos locales de Dexie antes de que responda la red y luego reconcilia', async () => {
  const d = todayLocal();
  await localDb.foods.put({ id: 'f_swr', name_es: 'Avena local' });
  await localDb.table('meal').put({ id: 'm_swr', local_date: d, eaten_at: `${d}T08:00:00Z`, slot: 'desayuno' });
  await localDb.table('meal_item').put({
    id: 'mi_swr',
    meal_id: 'm_swr',
    food_id: 'f_swr',
    grams: 50,
    kcal: 190,
    protein_g: 7,
    carbs_g: 32,
    fat_g: 3.5,
  });

  let resolveServer!: (v: unknown) => void;
  apiJson.mockImplementation((path: string) => {
    if (path === `/api/day/${d}`)
      return new Promise((r) => {
        resolveServer = r;
      });
    return Promise.resolve(null);
  });

  render(<Hoy />);
  // Se pinta inmediatamente desde Dexie mientras la red sigue pendiente
  expect(await screen.findByText(/Avena local/)).toBeTruthy();
  expect(screen.queryByText(/Sin conexión/)).toBeNull();

  // Al resolver el servidor, reconcilia con la respuesta fresca
  await waitFor(() => expect(resolveServer).toBeTypeOf('function'));
  resolveServer({
    ...day,
    date: d,
    meals: [
      {
        id: 'm_srv',
        slot: 'comida',
        eaten_at: `${d}T14:00:00Z`,
        photo_key: null,
        kcal: 500,
        protein_g: 40,
        items: ['Salmón fresco'],
      },
    ],
  });
  expect(await screen.findByText(/Salmón fresco/)).toBeTruthy();
});

it('cancela respuestas viejas al cambiar de fecha rápido', async () => {
  const today = todayLocal();
  const yesterday = addDays(today, -1);
  let resolveToday!: (v: unknown) => void;
  let resolveYesterday!: (v: unknown) => void;
  apiJson.mockImplementation((path: string) => {
    if (path === `/api/day/${today}`)
      return new Promise((r) => {
        resolveToday = r;
      });
    if (path === `/api/day/${yesterday}`)
      return new Promise((r) => {
        resolveYesterday = r;
      });
    return Promise.resolve(null);
  });

  // Pre-carga local para hoy para que el botón de navegar esté montado
  await localDb.meta.put({ key: `day:${today}`, value: { ...day, date: today } });
  render(<Hoy />);
  await screen.findByRole('button', { name: 'Día anterior' });
  await waitFor(() => expect(resolveToday).toBeTypeOf('function'));

  fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith(`/api/day/${yesterday}`));

  // Primero llega ayer, luego llega la respuesta tardía de hoy
  resolveYesterday({
    ...day,
    date: yesterday,
    meals: [
      {
        id: 'm_y',
        slot: 'cena',
        eaten_at: `${yesterday}T20:00:00Z`,
        photo_key: null,
        kcal: 300,
        protein_g: 25,
        items: ['Cena de ayer'],
      },
    ],
  });
  expect(await screen.findByText(/Cena de ayer/)).toBeTruthy();

  resolveToday({
    ...day,
    date: today,
    meals: [
      {
        id: 'm_t',
        slot: 'desayuno',
        eaten_at: `${today}T09:00:00Z`,
        photo_key: null,
        kcal: 200,
        protein_g: 10,
        items: ['Respuesta vieja de hoy'],
      },
    ],
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.getByText(/Cena de ayer/)).toBeTruthy();
  expect(screen.queryByText(/Respuesta vieja de hoy/)).toBeNull();
});

it('Dexie v4 expone índices FK en meal_item, recipe_item, swim_set y gym_set', () => {
  expect(localDb.verno).toBeGreaterThanOrEqual(4);
  expect(localDb.table('meal_item').schema.indexes.map((i) => i.name)).toContain('meal_id');
  expect(localDb.table('recipe_item').schema.indexes.map((i) => i.name)).toContain('recipe_id');
  expect(localDb.table('swim_set').schema.indexes.map((i) => i.name)).toContain('workout_id');
  expect(localDb.table('gym_set').schema.indexes.map((i) => i.name)).toContain('workout_id');
});

it('muestra la proyección del plan del día, el fueling_tip y los 6 micronutrientes solo en modo detalle', async () => {
  const richDay = {
    ...day,
    consumed: {
      ...day.consumed,
      fiber_g: 24.5,
      sodium_mg: 1850,
      potassium_mg: 3100,
      magnesium_mg: 340,
      calcium_mg: 920,
      iron_mg: 14.2,
    },
    planned_projection: { active: true, label: 'Incluye tu natación planeada de hoy', exercise_kcal: 310 },
    fueling_tip: 'Pre-alberca: 30–60 min antes, elige carbohidratos fáciles y agua.',
  };
  apiJson.mockResolvedValue(richDay);
  const { unmount } = render(<Hoy />);
  expect(await screen.findByText(/Incluye tu natación planeada de hoy/)).toBeTruthy();
  expect(screen.getByText(/Pre-alberca: 30–60 min antes/)).toBeTruthy();
  expect(screen.queryByText('Ver micronutrientes')).toBeNull();
  expect(screen.getByText('Ver carbohidratos y grasa')).toBeTruthy();
  unmount();

  localStorage.setItem('brazada.detail_mode', '1');
  render(<Hoy />);
  await screen.findByText('24.5 g');
  expect(screen.getByText('Ver micronutrientes')).toBeTruthy();
  const micros = screen.getByLabelText('Micronutrientes');
  expect(micros.textContent).toMatch(/Fibra.*24\.5 g/);
  expect(micros.textContent).toMatch(/Sodio.*1850 mg/);
  expect(micros.textContent).toMatch(/Potasio.*3100 mg/);
  expect(micros.textContent).toMatch(/Magnesio.*340 mg/);
  expect(micros.textContent).toMatch(/Calcio.*920 mg/);
  expect(micros.textContent).toMatch(/Hierro.*14\.2 mg/);
});

it('sodio: "al menos" cuando el día trae un alimento sin sodio conocido; una respuesta vieja sin el dato se ve como antes', async () => {
  localStorage.setItem('brazada.detail_mode', '1');
  const conSodio = { ...day, consumed: { ...day.consumed, sodium_mg: 1850 } };
  apiJson.mockResolvedValue({ ...conSodio, sodium_incomplete: true });
  const { unmount } = render(<Hoy />);
  await screen.findByText('al menos 1850 mg');
  unmount();

  apiJson.mockResolvedValue(conSodio);
  await localDb.meta.clear();
  render(<Hoy />);
  await screen.findByText('1850 mg');
  expect(screen.queryByText(/al menos/)).toBeNull();
});

it('sodio sin conexión: lo decide el alimento guardado en el teléfono, o la última respuesta si no está guardado', async () => {
  localStorage.setItem('brazada.detail_mode', '1');
  apiJson.mockRejectedValue(new TypeError('offline'));
  const d = todayLocal();
  const item = { kcal: 500, protein_g: 20, carbs_g: 50, fat_g: 20, sodium_mg: 300 };
  await localDb.foods.bulkPut([
    { id: 'con', name_es: 'Huevo', sodium_mg: 120 },
    { id: 'sin', name_es: 'Torta', sodium_mg: null },
  ]);
  await localDb.table('meal').put({ id: 'm', local_date: d, eaten_at: `${d}T13:00:00Z`, slot: 'comida' });
  const ver = async (texto: string) => {
    const { unmount } = render(<Hoy />);
    await screen.findByText(/Sin conexión/);
    expect(screen.getByLabelText('Micronutrientes').textContent).toContain(`Sodio${texto}Potasio`);
    unmount();
  };
  await localDb.table('meal_item').put({ id: 'i', meal_id: 'm', food_id: 'con', grams: 100, ...item });
  await ver('300 mg');
  await localDb.table('meal_item').put({ id: 'i', meal_id: 'm', food_id: 'sin', grams: 100, ...item });
  await ver('al menos 300 mg');
  await localDb.table('recipe_item').put({ id: 'ri', recipe_id: 'r', food_id: 'sin', grams: 50 });
  await localDb.table('meal_item').put({ id: 'i', meal_id: 'm', recipe_id: 'r', grams: 100, ...item });
  await ver('al menos 300 mg');
  await localDb.table('meal_item').put({ id: 'i', meal_id: 'm', food_id: 'no_guardado', grams: 100, ...item });
  await ver('300 mg');
  await localDb.meta.put({ key: `day:${d}`, value: { ...day, date: d, sodium_incomplete: true } });
  await ver('al menos 300 mg');
});

// --- Meta de movimiento por perfil ---
const todayDay = () => ({ ...day, date: todayLocal() });
const TP_VACIO = { ...defaultTrainingProfile(), onboarding_state: 'done', updated_at: '2026-12-01T00:00:00Z' };
/** Responde el día y, aparte, el perfil de entrenamiento (null = no disponible). */
const mockApi = (d: unknown, tp: unknown) =>
  apiJson.mockImplementation(async (url: string) => (url === '/api/training-profile' ? tp : d));

it('usuario sin perfil de movimiento ni actividades ve la tarjeta de pasos', async () => {
  mockApi({ ...todayDay(), steps: 7200, active_min: 30, sessions_week: 0 }, TP_VACIO);
  render(<Hoy />);
  expect(await screen.findByText(/7 200 de 6 000 pasos/)).toBeTruthy();
});

it('sin pasos usa minutos activos y no dice 0 pasos', async () => {
  mockApi({ ...todayDay(), steps: null, active_min: 15, sessions_week: 0 }, TP_VACIO);
  render(<Hoy />);
  expect(await screen.findByText(/15 de 20 min activos/)).toBeTruthy();
  expect(screen.queryByText(/0 pasos/)).toBeNull();
});

it('sin active_min ni steps (día viejo o sin red) suma minutos de los entrenos del día', async () => {
  mockApi(
    {
      ...todayDay(),
      workouts: [
        { id: 'w1', kind: 'gym', duration_min: 12.4, rpe: null, kcal_net: null },
        { id: 'w2', kind: 'other', duration_min: 3, rpe: null, kcal_net: null },
      ],
    },
    TP_VACIO,
  );
  render(<Hoy />);
  expect(await screen.findByText(/15 de 20 min activos/)).toBeTruthy();
  expect(screen.queryByText(/pasos/)).toBeNull();
});

it('perfil gym muestra entrenos de la semana', async () => {
  localStorage.setItem('brazada.movement_profile', 'gym');
  apiJson.mockResolvedValue({ ...todayDay(), steps: null, active_min: 0, sessions_week: 2 });
  render(<Hoy />);
  expect(await screen.findByText(/2 de 3 entrenos esta semana/)).toBeTruthy();
});

it('perfil gym sin sessions_week no muestra tarjeta con número falso', async () => {
  localStorage.setItem('brazada.movement_profile', 'gym');
  apiJson.mockResolvedValue(todayDay());
  render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  expect(screen.queryByText(/entrenos esta semana/)).toBeNull();
});

it('sin perfil guardado ni entrenamiento cargado no hay tarjeta y la mascota queda como siempre', async () => {
  mockApi({ ...todayDay(), steps: 7200, active_min: 30, sessions_week: 2 }, null);
  const { container } = render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  await waitFor(() =>
    expect(apiJson.mock.calls.filter((c) => c[0] === '/api/training-profile').length).toBeGreaterThanOrEqual(2),
  );
  await new Promise((r) => setTimeout(r, 0));
  expect(container.querySelector('.movement-goal')).toBeNull();
  expect(container.querySelector('.mascot-swim')).not.toBeNull();
});

it('sin caché usa el perfil de movimiento de la base local', async () => {
  await localDb.table('profile').put({ id: 'profile', movement_profile: 'gym' });
  mockApi({ ...todayDay(), steps: 7200, active_min: 30, sessions_week: 2 }, null);
  render(<Hoy />);
  expect(await screen.findByText(/2 de 3 entrenos esta semana/)).toBeTruthy();
});

it('sin conexión cuenta los entrenos de la semana (lunes a hoy, sin borrados) desde la base local', async () => {
  localStorage.setItem('brazada.movement_profile', 'gym');
  const today = todayLocal(),
    monday = mondayOf(today);
  const w = { kind: 'gym', duration_min: 40 };
  await localDb.table('workout').bulkPut([
    { ...w, id: 'a', local_date: monday },
    { ...w, id: 'b', local_date: today },
    { ...w, id: 'c', local_date: today, deleted_at: '2026-12-01T00:00:00Z' },
    { ...w, id: 'd', local_date: addDays(monday, -1) },
    { ...w, id: 'e', local_date: addDays(today, 1) },
  ]);
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  expect(await screen.findByText(/2 de 3 entrenos esta semana/)).toBeTruthy();
});

it('sin conexión conserva los pasos del último día guardado', async () => {
  localStorage.setItem('brazada.movement_profile', 'sedentario');
  await localDb.meta.put({ key: `day:${todayLocal()}`, value: { ...todayDay(), steps: 4200 } });
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  expect(await screen.findByText(/4 200 de 6 000 pasos/)).toBeTruthy();
});

// Día de 500, 700 y 600 kcal estimadas: 1800 kcal con rango 1550–2050.
const rangeMeals = [
  {
    id: 'r1',
    slot: 'desayuno',
    eaten_at: '2026-12-09T08:00:00Z',
    photo_key: null,
    kcal: 500,
    protein_g: 20,
    items: ['Avena'],
    kcal_err: 125,
  },
  {
    id: 'r2',
    slot: 'comida',
    eaten_at: '2026-12-09T14:00:00Z',
    photo_key: null,
    kcal: 700,
    protein_g: 30,
    items: ['Tacos'],
    kcal_err: 175,
  },
  {
    id: 'r3',
    slot: 'cena',
    eaten_at: '2026-12-09T20:00:00Z',
    photo_key: null,
    kcal: 600,
    protein_g: 25,
    items: ['Sopa'],
    kcal_err: 150,
  },
];
const rangeDay = (target: number) => ({
  ...day,
  consumed: { ...day.consumed, kcal: 1800 },
  targets: { ...day.targets, kcal: target },
  remaining: { ...day.remaining, kcal: target - 1800 },
  meals: rangeMeals,
});

it('rango: leyenda, faltante, cifra de la banda y lista de comidas con la meta fuera del rango', async () => {
  apiJson.mockResolvedValue(rangeDay(2200));
  const { container } = render(<Hoy />);
  expect(await screen.findByText('Faltan entre 150 y 650 kcal')).toBeTruthy();
  expect(container.querySelector('.legend-num')!.textContent).toBe('1550–2050 / 2200 kcal');
  expect(container.querySelector('.band-kcal')!.textContent).toBe('≈400');
  expect(screen.getByText('380–630 kcal')).toBeTruthy();
});

it('rango: con la meta dentro del rango dice que está cerca, sin palomita ni "done"', async () => {
  apiJson.mockResolvedValue(rangeDay(1900));
  const { container } = render(<Hoy />);
  const note = (await screen.findByText('Estás cerca de tu meta')).closest('.gap-note')!;
  expect(note.classList.contains('done')).toBe(false);
  expect(note.querySelector('svg')).toBeNull();
  expect(container.querySelector('.band-kcal')!.textContent).toBe('Cerca');
});

it('rango: con la meta dentro del rango pero lejos del centro dice que quizá ya llegó, sin palomita ni "done"', async () => {
  apiJson.mockResolvedValue(rangeDay(1600));
  render(<Hoy />);
  const note = (await screen.findByText('Puede que ya hayas llegado a tu meta')).closest('.gap-note')!;
  expect(note.classList.contains('done')).toBe(false);
  expect(note.querySelector('svg')).toBeNull();
});

it('rango: con la meta por debajo del rango queda el texto actual de meta cumplida', async () => {
  apiJson.mockResolvedValue(rangeDay(1400));
  const { container } = render(<Hoy />);
  const note = (await screen.findByText('Meta de kcal cumplida (+400 kcal)')).closest('.gap-note')!;
  expect(note.classList.contains('done')).toBe(true);
  expect(container.querySelector('.band-kcal')!.textContent).toBe('≈+400');
});

it('rango: sin meta el centro muestra lo consumido con ≈', async () => {
  apiJson.mockResolvedValue({ ...rangeDay(2200), targets: null, remaining: null, reason: 'perfil_incompleto' });
  const { container } = render(<Hoy />);
  await screen.findByText('380–630 kcal');
  expect(container.querySelector('.band-kcal')!.textContent).toBe('≈1800');
  expect(container.querySelector('.legend-num')!.textContent).toBe('1550–2050 kcal');
});

it('rango: sin conexión, las mismas comidas en la base local dan los mismos textos', async () => {
  const d = todayLocal();
  const slots = [
    ['r1', 'desayuno', 500],
    ['r2', 'comida', 700],
    ['r3', 'cena', 600],
  ] as const;
  for (const [id, slot, kcal] of slots) {
    await localDb.table('meal').put({
      id,
      local_date: d,
      eaten_at: `${d}T1${slots.findIndex((s) => s[0] === id)}:00:00Z`,
      slot,
      input_mode: 'text',
    });
    await localDb.table('meal_item').put({
      id: `i_${id}`,
      meal_id: id,
      grams: 100,
      ai_grams: 100,
      ai_confidence: 0.9,
      grams_source: 'texto',
      kcal,
      protein_g: 10,
      carbs_g: 10,
      fat_g: 5,
    });
  }
  await localDb.meta.put({ key: `day:${d}`, value: { ...rangeDay(2200), date: d } });
  apiJson.mockRejectedValue(new TypeError('offline'));
  const { container } = render(<Hoy />);
  expect(await screen.findByText('Faltan entre 150 y 650 kcal')).toBeTruthy();
  expect(container.querySelector('.legend-num')!.textContent).toBe('1550–2050 / 2200 kcal');
  expect(container.querySelector('.band-kcal')!.textContent).toBe('≈400');
  expect(screen.getByText('380–630 kcal')).toBeTruthy();
});

it('el chip de ánimo guarda el ánimo del día sin tocar sueño ni vitales', async () => {
  const d = todayLocal();
  await localDb.table('wellness').put({
    id: d,
    local_date: d,
    sleep_h: 7.5,
    resting_hr: 54,
    hrv_ms: 61,
    source: 'health_connect',
    updated_at: `${d}T08:00:00.000Z`,
  });
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  fireEvent.click(await screen.findByRole('button', { name: 'Bien' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({
        local_date: d,
        mood: 4,
        mood_note: '',
        sleep_h: 7.5,
        resting_hr: 54,
        hrv_ms: 61,
        source: 'health_connect',
      }),
    ),
  );
});

it('el ánimo guardado se marca como elegido y la nota se guarda al salir del campo', async () => {
  const d = todayLocal();
  await localDb
    .table('wellness')
    .put({ id: d, local_date: d, mood: 2, mood_note: 'día pesado', updated_at: `${d}T08:00:00.000Z` });
  apiJson.mockResolvedValue({ ...day, wellness: { hooper: null, sleep_h: null, mood: 2 } });
  render(<Hoy />);
  // Con ánimo ya elegido la tarjeta se resume; "Cambiar" reabre los emojis.
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar' }));
  const btn = await screen.findByRole('button', { name: 'Mal' });
  await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('true'));
  const note = screen.getByLabelText('Nota (opcional)') as HTMLInputElement;
  expect(note.value).toBe('día pesado');
  fireEvent.input(note, { target: { value: 'día pesado, pero mejor' } });
  fireEvent.blur(note);
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'wellness',
      expect.objectContaining({
        local_date: d,
        mood: 2,
        mood_note: 'día pesado, pero mejor',
      }),
    ),
  );
});

it('la mascota de Hoy muestra los accesorios del progreso cacheado sin red', async () => {
  const d = todayLocal();
  await localDb.meta.put({ key: 'progress:last', value: { totals: { logged_days: 75, workouts: 0, swim_m: 0 } } });
  await localDb.table('meal').put({ id: 'm_gear', local_date: d, eaten_at: `${d}T08:00:00Z`, slot: 'desayuno' });
  apiJson.mockRejectedValue(new TypeError('offline'));
  const { container } = render(<Hoy />);
  await screen.findByText(/Sin conexión/);
  await waitFor(() => expect(container.querySelector('.mascot-gear')).toBeTruthy());
});

it('energía: con 5 días de base muestra puntaje y nivel sin red', async () => {
  const today = todayLocal();
  await localDb.table('wellness').bulkPut([
    ...Array.from({ length: 5 }, (_, i) => ({
      id: addDays(today, -1 - i),
      local_date: addDays(today, -1 - i),
      hrv_ms: 60,
      resting_hr: 55,
    })),
    { id: today, local_date: today, hrv_ms: 80, resting_hr: 50, sleep_h: 8, stress: 2, fatigue: 2, mood: 4 },
  ]);
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  expect(await screen.findByText('Energía alta')).toBeTruthy();
  expect(screen.getByText('96')).toBeTruthy(); // 30 + 25 + 25 + 8.3 + 7.5
  expect(screen.queryByText(/diagnóstico médico/)).toBeTruthy();
});

it('energía: sin datos del día muestra — y ningún nivel', async () => {
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  await screen.findByText('Faltan 38 g de proteína');
  expect(document.querySelector('.band-energy')!.textContent).toBe('—');
  expect(screen.queryByText(/^Energía (alta|normal|baja)$/)).toBeNull();
  expect(screen.queryByText(/diagnóstico médico/)).toBeNull();
});

it('rango: una respuesta guardada sin kcal_err se ve igual que hoy', async () => {
  const sinErr = rangeMeals.map(({ kcal_err: _e, ...m }) => m);
  apiJson.mockResolvedValue({ ...day, meals: sinErr });
  const { container } = render(<Hoy />);
  expect(await screen.findByText('Faltan 906 kcal')).toBeTruthy();
  expect(container.querySelector('.legend-num')!.textContent).toBe('1500 / 2406 kcal');
  expect(container.querySelector('.band-kcal')!.textContent).toBe('906');
  expect(screen.getByText('500 kcal')).toBeTruthy();
});

it('el widget solo recibe el día de hoy, no los días pasados que se consultan', async () => {
  const today = todayLocal();
  updateWidget.mockClear();
  apiJson.mockImplementation(async (path: string) =>
    path.startsWith('/api/day/') ? { ...day, date: path.slice(-10), water_ml: path.endsWith(today) ? 750 : 111 } : null,
  );
  render(<Hoy />);
  await waitFor(() => expect(updateWidget).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith(`/api/day/${addDays(today, -1)}`));
  await new Promise((r) => setTimeout(r, 50));
  fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
  await new Promise((r) => setTimeout(r, 50));
  expect(updateWidget.mock.calls.every(([p]) => p.date === today && p.water_ml !== 111)).toBe(true);
});

it('el widget recibe metas, ánimo, nivel y accesorios, y no se reenvía si nada cambia', async () => {
  updateWidget.mockClear();
  await localDb.meta.put({ key: 'mascot:peak_xp', value: 500 });
  apiJson.mockImplementation(async (path: string) =>
    path.startsWith('/api/day/') ? { ...day, date: path.slice(-10) } : null,
  );
  render(<Hoy />);
  await waitFor(() => expect(updateWidget).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 80));
  // Nunca pasa por el nivel 1 mientras carga el progreso.
  expect(updateWidget.mock.calls.every(([p]) => p.level === 3)).toBe(true);
  expect(updateWidget.mock.calls.at(-1)![0]).toMatchObject({
    kcal_target: day.targets.kcal,
    protein_target_g: day.targets.protein_g,
    mood: expect.any(String),
    gear: ['headband', 'coffee'],
  });
  const n = updateWidget.mock.calls.length;
  window.dispatchEvent(new Event('brazada:tali'));
  await new Promise((r) => setTimeout(r, 50));
  expect(updateWidget.mock.calls.length).toBe(n);
  await localDb.meta.delete('mascot:peak_xp');
});

it('el aviso de rechazados dice qué registro falló y de qué día', async () => {
  await localDb.table('meal').put({ id: 'm9', local_date: '2026-12-09' });
  await localDb.meta.put({
    key: 'rejected',
    value: [
      { id: 'i9', entity: 'workout', reason: 'datos_invalidos', at: 'now' },
      { id: 'm9', entity: 'meal', reason: 'datos_invalidos', at: 'now' },
    ],
  });
  apiJson.mockResolvedValue(day);
  render(<Hoy />);
  expect(await screen.findByText(/^Comida · /)).toBeTruthy();
  expect([...document.querySelectorAll('.rejected-list li')].map((li) => li.textContent)).toEqual([
    'Entreno',
    expect.stringMatching(/^Comida · 9/),
  ]);
});

it('la lista de comidas va justo después de la tarjeta de nutrición', async () => {
  apiJson.mockResolvedValue({
    ...day,
    meals: [{ id: 'm1', slot: 'comida', kcal: 500, protein_g: 30, items: ['Arroz'], photo_key: null }],
  });
  render(<Hoy />);
  const comidas = await screen.findByRole('region', { name: 'Comidas' });
  expect(
    comidas.compareDocumentPosition(document.querySelector('.pillars')!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('el promedio de 7 días va dentro de Nutrición: sin kcal en modo suave y oculto sin historial', async () => {
  apiJson.mockResolvedValue(day);
  const first = render(<Hoy />);
  const card = await screen.findByLabelText('Metas principales');
  expect(card.textContent).toMatch(/Promedio de 7 días: 2210 kcal · 131\.5 g de proteína/);
  first.unmount();

  localStorage.setItem('brazada.gentle_mode', '1');
  const second = render(<Hoy />);
  expect((await screen.findByLabelText('Metas principales')).textContent).toMatch(
    /Promedio de 7 días: 131\.5 g de proteína/,
  );
  second.unmount();
  localStorage.removeItem('brazada.gentle_mode');

  // Primero se pinta la copia local, que sí trae promedio; se va al llegar la respuesta.
  apiJson.mockResolvedValue({ ...day, avg7: { kcal: 0, protein_g: 0 } });
  render(<Hoy />);
  await waitFor(() => expect(screen.getByLabelText('Metas principales').textContent).not.toMatch(/Promedio de 7 días/));
});

it('un error del servidor no se anuncia como falta de conexión', async () => {
  apiJson.mockRejectedValue(Object.assign(new Error('api 500'), { status: 500 }));
  render(<Hoy />);
  expect(await screen.findByText(/No pudimos actualizar tu día/)).toBeTruthy();
  expect(screen.queryByText(/Sin conexión/)).toBeNull();
});

it('sin respuesta del servidor no pide completar un perfil y usa las últimas metas', async () => {
  const d = todayLocal();
  await localDb.meta.put({ key: `day:${addDays(d, -1)}`, value: { ...day, date: addDays(d, -1) } });
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  expect(await screen.findByText(/Sin conexión/)).toBeTruthy();
  expect(screen.queryByRole('link', { name: /Completa tu perfil/ })).toBeNull();
  expect(screen.getByText('Faltan 144 g de proteína')).toBeTruthy();
});

it('una comida que aún no sube sigue visible aunque el servidor responda sin ella', async () => {
  const d = todayLocal();
  await localDb.foods.put({ id: 'f1', name_es: 'Huevo cocido' });
  await localDb.table('meal').put({ id: 'm1', local_date: d, eaten_at: `${d}T13:00:00Z`, slot: 'comida' });
  await localDb
    .table('meal_item')
    .put({ id: 'i1', meal_id: 'm1', food_id: 'f1', grams: 100, kcal: 155, protein_g: 13 });
  await localDb.outbox.add({ id: 'm1', entity: 'meal', op: 'upsert', data: {}, updated_at: `${d}T13:00:00Z` });
  apiJson.mockResolvedValue({ ...day, date: d, meals: [] });
  render(<Hoy />);
  await waitFor(async () => expect(await localDb.meta.get(`day:${d}`)).toBeTruthy());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByText(/Huevo cocido/)).toBeTruthy();
});

it('un rechazo se explica sin códigos, enlaza a corregir y se puede reenviar', async () => {
  const d = todayLocal();
  await localDb.table('meal').put({ id: 'm1', local_date: d, eaten_at: `${d}T13:00:00Z`, slot: 'comida' });
  await localDb.table('meal_item').put({ id: 'i1', meal_id: 'm1', food_id: 'f1', grams: 100 });
  await localDb.meta.put({
    key: 'rejected',
    value: [{ id: 'i1', entity: 'meal_item', reason: 'padre_inexistente', at: 'now' }],
  });
  apiJson.mockResolvedValue({ ...day, date: d });
  render(<Hoy />);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).not.toMatch(/padre_inexistente/);
  expect(alert.querySelector('a')!.getAttribute('href')).toBe('/comida/editar/m1');
  fireEvent.click(screen.getByRole('button', { name: 'Volver a enviar' }));
  await waitFor(() => expect(save.mock.calls.map((c: any[]) => c[0])).toEqual(['meal', 'meal_item']));
});

it('quitar una comida se puede deshacer', async () => {
  const d = todayLocal();
  await localDb
    .table('meal')
    .put({ id: 'm1', local_date: d, eaten_at: `${d}T13:00:00Z`, slot: 'comida', deleted_at: 'x' });
  apiJson.mockResolvedValue({
    ...day,
    date: d,
    meals: [
      {
        id: 'm1',
        slot: 'comida',
        eaten_at: `${d}T13:00:00Z`,
        photo_key: null,
        kcal: 155,
        protein_g: 13,
        items: ['Huevo'],
      },
    ],
  });
  render(<Hoy />);
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar comida Comida' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('meal', 'm1'));
  fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }));
  await waitFor(() => expect(localDb.table('meal').get('m1')).resolves.toMatchObject({ deleted_at: null }));
});

it('Tali y el siguiente paso piden lo mismo, y el ánimo no se pregunta dos veces', async () => {
  apiJson.mockResolvedValue({ ...day, meals: [], wellness: null });
  const { container, unmount } = render(<Hoy />);
  const next = await screen.findByRole('link', { name: /Check-in matutino/ });
  expect(container.querySelector('.mascot-bubble')!.textContent).toBe('Empecemos por cómo amaneciste.');
  expect(container.querySelector('.mood-card')).toBeNull();
  // Va justo después del resumen, antes de los anillos.
  expect(
    next.compareDocumentPosition(container.querySelector('.vitals-strip')!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  unmount();
  apiJson.mockResolvedValue({ ...day, meals: [], wellness: { hooper: 12, sleep_h: null } });
  const again = render(<Hoy />);
  await screen.findByRole('link', { name: /Registra tu primera comida/ });
  expect(again.container.querySelector('.mascot-bubble')!.textContent).toMatch(/primera comida/);
  expect(again.container.querySelector('.mood-card')).toBeTruthy();
});

it('en iPhone, instalar se propone después del primer registro', async () => {
  const ua = vi
    .spyOn(navigator, 'userAgent', 'get')
    .mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
  apiJson.mockResolvedValue({ ...day, meals: [] });
  const first = render(<Hoy />);
  await screen.findByText(/Mostrando|Nutrición/);
  expect(screen.queryByText(/en tu iPhone/)).toBeNull();
  first.unmount();
  const d = todayLocal();
  await localDb.table('meal').put({ id: 'm1', local_date: d, eaten_at: `${d}T13:00:00Z`, slot: 'comida' });
  render(<Hoy />);
  expect(await screen.findByText(/en tu iPhone/)).toBeTruthy();
  ua.mockRestore();
});

describe('«Hoy toca»: el entreno planeado sin hacer', () => {
  const ready = {
    ...day,
    wellness: { sleep_h: 7.5 },
    meals: [{ id: 'm1', slot: 'comida', eaten_at: '2026-12-10T19:00:00Z', items: [] }],
    remaining: null,
  };
  const gym = planProfile(['gimnasio'], { activity: 'gimnasio', minutes: 60, coach: false });
  const step = () => document.querySelector('.next-card')?.textContent ?? '';
  const open = async (p: unknown, d: unknown) => {
    // Sin esto `step()` leería la tarjeta que dejó la prueba anterior.
    cleanup();
    localStorage.clear();
    withProfile(p, d);
    render(<Hoy />);
    await waitFor(() => expect(step()).not.toBe(''));
  };

  const noPlan = planProfile(['gimnasio'], { activity: 'descanso', minutes: 60, coach: false });
  const short = { ...ready, remaining: { kcal: 600, protein_g: 45 } };
  const med = () =>
    localDb.table('medication').put({ id: 'med1', name: 'Hierro', kind: 'suplemento', status: 'activo' });
  const atNoon = async (fn: () => Promise<void>) => {
    const spy = vi.spyOn(Date.prototype, 'getHours').mockReturnValue(12);
    try {
      await fn();
    } finally {
      spy.mockRestore();
    }
  };

  it('con proteína pendiente y una toma sin marcar no dice «Todo al día»', () =>
    atNoon(async () => {
      await med();
      await open(noPlan, short);
      await waitFor(() => expect(step()).toContain('Vas bien. Hoy falta: 45 g de proteína · 1 toma por marcar'));
      expect(document.querySelector('a.next-card')?.getAttribute('href')).toBe('/medicamentos?desde=hoy');
    }));

  it('al marcar la última toma pasa a «Todo al día» sin recargar', () =>
    atNoon(async () => {
      await med();
      await open(noPlan, ready);
      await waitFor(() => expect(step()).toContain('1 toma por marcar'));
      // `save` está simulado en este archivo: la toma se escribe en la tabla y se avisa como lo hace la app.
      const d = todayLocal();
      await localDb.table('medication_log').put({ id: `med1_${d}`, medication_id: 'med1', local_date: d });
      window.dispatchEvent(new Event(MEDS_EVENT));
      await waitFor(() => expect(step()).toContain('Todo al día'));
    }));

  it('solo proteína lleva a cerrar el día; en modo suave no se menciona', () =>
    atNoon(async () => {
      await open(noPlan, short);
      await waitFor(() => expect(step()).toContain('Hoy falta: 45 g de proteína'));
      expect(document.querySelector('a.next-card')?.getAttribute('href')).toBe('/comida/nueva');
      cleanup();
      localStorage.clear();
      withProfile(noPlan, short);
      cacheGentleMode(true);
      render(<Hoy />);
      await waitFor(() => expect(step()).toContain('Todo al día'));
    }));

  it('a una persona menor no se le cuentan tomas', () =>
    atNoon(async () => {
      await med();
      minor.mockResolvedValue(true);
      try {
        await open(noPlan, ready);
        await waitFor(() => expect(step()).toContain('Todo al día'));
      } finally {
        minor.mockResolvedValue(false);
      }
    }));

  it('lo ofrece con su enlace en vez de «Todo al día»', async () => {
    await open(gym, ready);
    await waitFor(() => expect(step()).toContain('Hoy toca: gimnasio · 60 min'));
    expect(document.querySelector('a.next-card')?.getAttribute('href')).toBe('/entreno/sugerido');
  });

  it.each([
    ['hecho', { kind: 'gym', activity: 'fuerza' }],
    ['hecho en casa', { kind: 'gym', activity: 'casa' }],
    ['registrado sin actividad', { kind: 'gym', activity: null }],
  ])('%s: «Todo al día»', async (_n, w) => {
    await open(gym, { ...ready, workouts: [{ id: 'w1', duration_min: 40, rpe: 6, kcal_net: null, ...w }] });
    await waitFor(() => expect(step()).toContain('Todo al día'));
  });

  it('una caminata no da por hecho el gimnasio', async () => {
    await open(gym, {
      ...ready,
      workouts: [{ id: 'w1', kind: 'other', activity: 'caminata', duration_min: 30, rpe: 3, kcal_net: null }],
    });
    await waitFor(() => expect(step()).toContain('Hoy toca: gimnasio'));
  });

  it('si el check-in pide descanso, no empuja a entrenar', async () => {
    await localDb.table('wellness').put({ id: todayLocal(), local_date: todayLocal(), sleep_h: 4, hooper: 25 });
    await open(gym, { ...ready, wellness: { sleep_h: 4, hooper: 25 } });
    await waitFor(() => expect(step()).toContain('Hoy conviene descansar'));
  });

  it('en descanso planeado, una sugerencia de descanso no queda como pendiente', async () => {
    const rest = { id: 's', kind: 'rest', title: 'Descanso o recuperación activa', summary: 'suave', accepted: null };
    await open(planProfile(['gimnasio'], { activity: 'descanso', minutes: 60, coach: false }), {
      ...ready,
      workout_suggestion: rest,
    });
    await waitFor(() => expect(step()).toContain('Todo al día'));
  });

  it.each([
    [18, 'Hoy toca: gimnasio'],
    [20, 'Cierra tu día'],
  ])('con el entreno pendiente, a las %i h: %s', async (hour, text) => {
    const spy = vi.spyOn(Date.prototype, 'getHours').mockReturnValue(hour);
    try {
      await open(gym, { ...ready, remaining: { kcal: 600, protein_g: 40 } });
      await waitFor(() => expect(step()).toContain(text));
    } finally {
      spy.mockRestore();
    }
  });
});

it('cada entreno de Hoy se puede corregir y repetir, y lo rechazado lleva a corregirlo', async () => {
  await localDb.table('workout').put({
    id: 'w1',
    local_date: '2026-12-09',
    kind: 'gym',
    activity: 'fuerza',
    title: 'Mi pecho',
    duration_min: 40,
    updated_at: 'x',
  });
  await localDb.table('gym_set').clear();
  await localDb.table('gym_set').put({
    id: 'g1',
    workout_id: 'w1',
    ord: 1,
    exercise_id: 'ex_sentadilla',
    reps: 10,
    weight_kg: 60,
    updated_at: 'x',
  });
  await localDb.meta.put({
    key: 'rejected',
    value: [{ id: 'g1', entity: 'gym_set', reason: 'datos_invalidos', at: 'now' }],
  });
  apiJson.mockResolvedValue({
    ...day,
    workouts: [
      { id: 'w1', kind: 'gym', activity: 'fuerza', title: 'Mi pecho', duration_min: 40, rpe: 6, kcal_net: null },
    ],
  });
  render(<Hoy />);
  expect((await screen.findByRole('link', { name: 'Corregir entreno Mi pecho' })).getAttribute('href')).toMatch(
    /^\/entreno\/editar\/w1/,
  );
  expect(await screen.findByRole('button', { name: 'Repetir' })).toBeTruthy();
  await waitFor(() =>
    expect(document.querySelector('.rejected-list a')?.getAttribute('href')).toBe('/entreno/editar/w1'),
  );
});

it('Hoy muestra las semanas de entreno cumplidas y la meta de días de su propia semana', async () => {
  const t = todayLocal();
  const monday = mondayOf(t);
  await localDb.table('workout').clear();
  await localDb.meta.delete('training_week_targets');
  for (const k of [-2, -1])
    for (const d of [0, 2])
      await localDb.table('workout').put({
        id: `sem${k}${d}`,
        local_date: addDays(monday, 7 * k + d),
        kind: 'gym',
        activity: 'fuerza',
        duration_min: 40,
        updated_at: 'x',
      });
  const tp = {
    ...TP_VACIO,
    activities: ['gimnasio'],
    week: TP_VACIO.week.map((d: any, i: number) => (i === 0 || i === 2 ? { ...d, activity: 'gimnasio' } : d)),
  };
  localStorage.setItem('brazada.training_profile', JSON.stringify(tp));
  mockApi({ ...todayDay(), sessions_week: 0 }, tp);
  render(<Hoy />);
  expect((await screen.findByRole('link', { name: 'Constancia: 2 semanas cumplidas' })).getAttribute('href')).toBe(
    '/progreso',
  );
  expect(await screen.findByText(/de 2 días con entreno esta semana/)).toBeTruthy();
});

it('sin semana configurada, Hoy cuenta días igual que Progreso', async () => {
  const t = todayLocal();
  await localDb.table('workout').clear();
  await localDb.meta.delete('training_week_targets');
  for (const id of ['d1', 'd2'])
    await localDb
      .table('workout')
      .put({ id, local_date: t, kind: 'gym', activity: 'fuerza', duration_min: 40, updated_at: 'x' });
  localStorage.setItem('brazada.movement_profile', 'gym');
  localStorage.setItem('brazada.training_profile', JSON.stringify(TP_VACIO));
  mockApi({ ...todayDay(), sessions_week: 2 }, TP_VACIO);
  render(<Hoy />);
  expect(await screen.findByText(/1 de 3 días con entreno esta semana/)).toBeTruthy();
});

it('pregunta si el entreno registrado es el mismo que marcó el reloj, también sin señal, y recuerda el «no»', async () => {
  const d = todayLocal();
  await localDb.table('workout').bulkPut([
    { id: 'm1', local_date: d, kind: 'other', activity: 'caminata', duration_min: 30, rpe: 4, source: 'manual' },
    {
      id: 'd1',
      local_date: d,
      kind: 'other',
      activity: 'caminata',
      duration_min: 32,
      distance_m: 2600,
      started_at: `${d}T14:02:00Z`,
      source: 'health_connect',
      external_id: 'hc',
    },
  ]);
  apiJson.mockRejectedValue(new TypeError('offline'));
  render(<Hoy />);
  const q = await screen.findByRole('group', { name: /¿es el mismo que marcó tu reloj\?/ });
  expect(q.textContent).toContain('32 min · 2.6 km');
  fireEvent.click(screen.getByRole('button', { name: 'No, son dos' }));
  await waitFor(() => expect(screen.queryByRole('group', { name: /¿es el mismo/ })).toBeNull());
  expect((await localDb.meta.get('watch_not_same'))?.value).toEqual(['m1:d1']);
});

describe('la fecha que se ve es la fecha en la que se registra', () => {
  beforeEach(() => history.replaceState(null, '', '/'));
  const perDate = () =>
    apiJson.mockImplementation(async (path: string) =>
      path.startsWith('/api/day/') ? { ...day, date: path.slice(-10) } : null,
    );

  it('las flechas cambian la URL, que es de donde la lee la barra', async () => {
    perDate();
    render(<Hoy />);
    fireEvent.click(await screen.findByRole('button', { name: 'Día anterior' }));
    expect(location.search).toBe(`?date=${addDays(todayLocal(), -1)}`);
    fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }));
    expect(location.search).toBe('');
  });

  it('un día lento no enseña los datos del anterior', async () => {
    const yesterday = addDays(todayLocal(), -1);
    apiJson.mockImplementation((path: string) =>
      path === `/api/day/${yesterday}`
        ? new Promise(() => {})
        : Promise.resolve(path.startsWith('/api/day/') ? day : null),
    );
    render(<Hoy />);
    expect(await screen.findByText('Faltan 38 g de proteína')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Día anterior' }));
    await waitFor(() => expect(screen.queryByText('Faltan 38 g de proteína')).toBeNull());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ayer');
  });

  it('pasada la medianoche, al volver a la app se pasa al día nuevo', async () => {
    perDate();
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now');
    render(<Hoy />);
    await screen.findByText('Faltan 38 g de proteína');
    const before = todayLocal();
    clock.mockRestore();
    vi.useFakeTimers({ toFake: ['Date'], now: start + 24 * 3_600_000 });
    try {
      expect(todayLocal()).not.toBe(before);
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(apiJson).toHaveBeenCalledWith(`/api/day/${todayLocal()}`));
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hoy');
    } finally {
      vi.useRealTimers();
    }
  });

  it('se refresca cuando la sincronización trae datos', async () => {
    perDate();
    render(<Hoy />);
    await screen.findByText('Faltan 38 g de proteína');
    await waitFor(() => expect(apiJson).toHaveBeenCalledWith(`/api/day/${todayLocal()}`));
    await new Promise((r) => setTimeout(r, 50));
    const calls = () => apiJson.mock.calls.filter(([p]) => String(p).startsWith('/api/day/')).length;
    const n = calls();
    window.dispatchEvent(new Event('brazada:data-pulled'));
    await waitFor(() => expect(calls()).toBeGreaterThan(n));
  });
});

describe('tarjeta del resumen semanal', () => {
  const SUNDAY = '2026-12-13';
  const open = async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${SUNDAY}T12:00:00`));
    apiJson.mockResolvedValue({ ...day, date: SUNDAY, avg7: { kcal: 0, protein_g: 0 } });
    render(<Hoy />);
    await screen.findByText('Faltan 38 g de proteína');
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sale sin comidas si hubo un entreno', async () => {
    await localDb
      .table('workout')
      .put({ id: 'w1', local_date: '2026-12-10', kind: 'gym', activity: 'fuerza', duration_min: 40 });
    await open();
    expect(await screen.findByText('Tu resumen semanal está listo')).toBeTruthy();
  });

  it('no sale si la semana está vacía', async () => {
    await open();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Tu resumen semanal está listo')).toBeNull();
  });
});
