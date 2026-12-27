import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const nut = (kcal: number, protein_g: number) => ({
  kcal,
  protein_g,
  carbs_g: 0,
  fat_g: 0,
  fiber_g: 0,
  sodium_mg: 0,
  potassium_mg: 0,
  magnesium_mg: 0,
  calcium_mg: 0,
  iron_mg: 0,
});
const option = {
  name: 'Huevos con tortilla',
  why: 'Alta en proteína y ligera.',
  totals: nut(300, 22),
  items: [
    { food_id: 'usda_171287', name_es: 'Huevo entero', grams: 150, nutrients: nut(215, 19) },
    { food_id: 'usda_2707823', name_es: 'Tortilla de maíz', grams: 40, nutrients: nut(85, 3) },
  ],
};

let reply: () => Promise<any>;
const apiJson = vi.fn(async (_path: string, _init?: RequestInit) => reply());
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { CerrarDia } from '../../src/web/screens/CerrarDia';
import { pickNextStep } from '../../src/web/components/NextStepCard';

beforeEach(() => {
  save.mockClear();
  apiJson.mockClear();
  reply = async () => ({
    date: '2026-12-09',
    remaining: { kcal: 391, protein_g: 24, carbs_g: 40 },
    options: [option],
    ai_run_id: 'r1',
  });
});

it('muestra la opción con sus alimentos y macros, y la registra como comida', async () => {
  const onDone = vi.fn();
  render(<CerrarDia onDone={onDone} />);
  expect(await screen.findByText('Huevos con tortilla')).toBeTruthy();
  expect(screen.getByText('Huevo entero')).toBeTruthy();
  expect(screen.getByText(/Te faltan/).textContent).toMatch(/24.*g de proteína.*391.*kcal/);
  const call = apiJson.mock.calls[0];
  expect(call[0]).toBe('/api/suggestions/close-day');
  expect(JSON.parse(String(call[1]!.body))).toMatchObject({
    date: expect.any(String),
    time_local: expect.stringMatching(/^\d{2}:\d{2}$/),
  });
  fireEvent.click(screen.getByRole('button', { name: /Registrar como/ }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'meal',
    expect.objectContaining({ input_mode: 'manual', ai_run_id: 'r1', raw_input: 'Cerrar el día: Huevos con tortilla' }),
  );
  expect(save).toHaveBeenCalledWith(
    'meal_item',
    expect.objectContaining({ food_id: 'usda_171287', grams: 150, kcal: 215, protein_g: 19 }),
  );
  expect(save.mock.calls.filter((c) => (c as unknown[])[0] === 'meal_item')).toHaveLength(2);
});

it('día ya cerrado: lo celebra sin ofrecer registrar', async () => {
  reply = async () => ({
    date: '2026-12-09',
    remaining: { kcal: 10, protein_g: 2, carbs_g: 0 },
    options: [],
    reason: 'nada_que_cerrar',
  });
  render(<CerrarDia />);
  expect(await screen.findByText('¡Ya cubriste tus metas de hoy!')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Registrar comida' })).toBeNull();
});

it('sin opciones válidas manda a registrar a mano', async () => {
  reply = async () => ({
    date: '2026-12-09',
    remaining: { kcal: 391, protein_g: 24, carbs_g: 40 },
    options: [],
    reason: 'sin_opciones',
  });
  render(<CerrarDia />);
  expect(await screen.findByText(/No encontré una opción/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Registrar comida' }).getAttribute('href')).toBe('/comida/nueva');
});

it('errores: cuota, perfil incompleto y sin conexión', async () => {
  for (const [status, text] of [
    [429, /límite de sugerencias/],
    [409, /Completa tu perfil/],
    [undefined, /necesita conexión/],
  ] as const) {
    reply = async () => {
      throw Object.assign(new Error('x'), { status });
    };
    const { unmount } = render(<CerrarDia />);
    expect((await screen.findByRole('alert')).textContent).toMatch(text);
    unmount();
  }
});

const base = {
  hasTargets: true,
  hasWellness: true,
  mealCount: 2,
  workoutCount: 0,
  hasPlan: false,
  suggestion: null,
  suffix: '',
};
it('Siguiente paso: cerrar el día va después de la primera comida y antes del entreno', () => {
  expect(pickNextStep({ ...base, closeProteinG: 38 })).toEqual({ kind: 'cerrar', href: '/cerrar-dia', proteinG: 38 });
  expect(pickNextStep({ ...base, closeProteinG: 38, suffix: '?date=2026-12-08' })).toMatchObject({
    href: '/cerrar-dia?date=2026-12-08',
  });
  expect(pickNextStep({ ...base, closeProteinG: null }).kind).toBe('entreno');
  expect(pickNextStep({ ...base, mealCount: 0, closeProteinG: 38 }).kind).toBe('comida');
  expect(pickNextStep({ ...base, hasWellness: false, closeProteinG: 38 }).kind).toBe('checkin');
});

it('permite ajustar gramos inline con recálculo inmediato y guarda los nuevos valores y recetas', async () => {
  reply = async () => ({
    date: '2026-12-09',
    remaining: { kcal: 391, protein_g: 24, carbs_g: 40 },
    tomorrow_plan: { activity: 'natacion', minutes: 60, coach: false },
    options: [
      {
        name: 'Omelette casero',
        why: 'Con carbohidratos para tu natación de mañana.',
        totals: nut(300, 22),
        items: [
          { food_id: null, recipe_id: 'rec1', name_es: 'Omelette casero', grams: 100, nutrients: nut(200, 20) },
          { food_id: 'usda_2707823', recipe_id: null, name_es: 'Tortilla de maíz', grams: 50, nutrients: nut(100, 2) },
        ],
      },
    ],
    ai_run_id: 'r2',
  });
  const onDone = vi.fn();
  render(<CerrarDia onDone={onDone} />);
  expect(await screen.findByText(/Mañana tienes natación \(60 min\)/)).toBeTruthy();

  const gramsInput = screen.getByRole('spinbutton', { name: 'Gramos de Omelette casero' }) as HTMLInputElement;
  fireEvent.input(gramsInput, { target: { value: '150' } });

  // 150 g de omelette = 300 kcal, 30 g prot + 50 g tortilla = 100 kcal, 2 g prot -> 400 kcal, 32 g prot
  await waitFor(() => {
    expect(screen.getByText('+32')).toBeTruthy();
    expect(screen.getByText('400')).toBeTruthy();
  });

  fireEvent.click(screen.getByRole('button', { name: /Registrar como/ }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'meal_item',
    expect.objectContaining({
      food_id: null,
      recipe_id: 'rec1',
      grams: 150,
      kcal: 300,
      protein_g: 30,
    }),
  );
});
