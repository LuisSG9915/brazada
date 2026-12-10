import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { slotForTime } from '../../src/web/slots';

const tortilla = { name_es: 'Tortilla de maíz', food_id: 'usda_2707823', grams: 60, ai_grams: 60, confidence: 0.9,
  nutrients: { kcal: 130.8, protein_g: 3.4, carbs_g: 26.8, fat_g: 1.7, fiber_g: 3.8, sodium_mg: 27, potassium_mg: 111.6, magnesium_mg: 43.2, calcium_mg: 48.6, iron_mg: 0.7 } };
const misterio = { name_es: 'salsa misteriosa', food_id: null, grams: 30, ai_grams: 30, confidence: 0.4, nutrients: null, flag: 'sin_coincidencia' };

let parseResult: any;
const apiJson = vi.fn(async (path: string, _init?: RequestInit): Promise<any> => {
  if (path === '/api/meals/parse') return parseResult;
  return [];
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const compressMealPhoto = vi.fn(async () => 'data:image/webp;base64,AAAA');
vi.mock('../../src/web/image', () => ({ compressMealPhoto: (...a: any[]) => (compressMealPhoto as any)(...a) }));

import { NuevaComida } from '../../src/web/screens/NuevaComida';

beforeEach(() => {
  save.mockClear();
  apiJson.mockClear();
  compressMealPhoto.mockReset();
  compressMealPhoto.mockResolvedValue('data:image/webp;base64,AAAA');
  parseResult = { items: [tortilla], hidden_additions: [], question: null };
});
const total = () => document.querySelector('.total')!.textContent!;

it('slot por hora local', () => {
  expect(slotForTime(8, 30)).toBe('desayuno');
  expect(slotForTime(11, 0)).toBe('colacion_am');
  expect(slotForTime(14, 0)).toBe('comida');
  expect(slotForTime(18, 0)).toBe('colacion_pm');
  expect(slotForTime(20, 0)).toBe('cena');
  expect(slotForTime(2, 0)).toBe('cena');
});

async function parse(text = '2 tortillas') {
  render(<NuevaComida />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  return screen.findByText('Tortilla de maíz');
}

it('×1.5 sobre 60 g → 90 g y el total se actualiza', async () => {
  await parse();
  expect(total()).toMatch(/131 kcal/);
  fireEvent.click(screen.getByRole('button', { name: '×1.5 Tortilla de maíz' }));
  expect((screen.getByLabelText('Gramos de Tortilla de maíz') as HTMLInputElement).value).toBe('90');
  expect(total()).toMatch(/196 kcal/);
});

it('ítem sin coincidencia bloquea Guardar', async () => {
  parseResult = { items: [tortilla, misterio], hidden_additions: [], question: null };
  await parse();
  expect(screen.getByText('salsa misteriosa')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Guardar comida' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Quitar salsa misteriosa' }));
  expect((screen.getByRole('button', { name: 'Guardar comida' }) as HTMLButtonElement).disabled).toBe(false);
});

it('guardar crea meal + items conservando ai_grams', async () => {
  await parse();
  fireEvent.input(screen.getByLabelText('Gramos de Tortilla de maíz'), { target: { value: '75' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  const [[e1, meal], [e2, item]] = save.mock.calls as any[];
  expect(e1).toBe('meal');
  expect(meal).toMatchObject({ input_mode: 'text', raw_input: '2 tortillas', slot: expect.any(String), local_date: expect.any(String) });
  expect(e2).toBe('meal_item');
  expect(item).toMatchObject({ meal_id: meal.id, food_id: 'usda_2707823', grams: 75, ai_grams: 60, ai_confidence: 0.9 });
  expect(item.kcal).toBeCloseTo(163.5, 1);
});

it('guardar como receta crea recipe con rendimiento = suma de gramos', async () => {
  await parse();
  fireEvent.click(screen.getByLabelText('Guardar también como receta'));
  fireEvent.input(screen.getByLabelText('Nombre de la receta'), { target: { value: 'Tacos de la casa' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('recipe', expect.objectContaining({ name: 'Tacos de la casa', yield_g: 60 })));
  expect(save).toHaveBeenCalledWith('recipe_item', expect.objectContaining({ food_id: 'usda_2707823', grams: 60 }));
});

it('no entendido muestra cómo seguir', async () => {
  parseResult = { items: [], hidden_additions: [], question: null, error: 'no_entendido' };
  render(<NuevaComida />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: 'asdf' } });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  expect(await screen.findByText(/No pudimos interpretarlo/)).toBeTruthy();
});

it('el campo de gramos se puede vaciar y reescribir (60 → 150)', async () => {
  await parse();
  const input = screen.getByLabelText('Gramos de Tortilla de maíz') as HTMLInputElement;
  fireEvent.input(input, { target: { value: '' } });
  expect(input.value).toBe('');
  fireEvent.input(input, { target: { value: '150' } });
  fireEvent.blur(input);
  expect(input.value).toBe('150');
  expect(total()).toMatch(/327 kcal/);
});

it('gramos vacíos al salir del campo vuelven a 1 y 5000 se limita a 2000', async () => {
  await parse();
  const input = screen.getByLabelText('Gramos de Tortilla de maíz') as HTMLInputElement;
  fireEvent.input(input, { target: { value: '' } });
  fireEvent.blur(input);
  expect(input.value).toBe('1');
  fireEvent.input(input, { target: { value: '5000' } });
  fireEvent.blur(input);
  expect(input.value).toBe('2000');
});

it('pestaña Foto comprime la imagen, la analiza y guarda la comida en modo photo', async () => {
  parseResult = { items: [tortilla], hidden_additions: [], question: null, ai_run_id: 'run_1', photo_key: 'u1/abc.webp' };
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  const file = new File(['abc'], 'plato.jpg', { type: 'image/jpeg' });
  const fileInput = screen.getByLabelText('Foto de tu comida') as HTMLInputElement;
  fireEvent.change(fileInput, { target: { files: [file] } });

  expect(await screen.findByAltText('Vista previa de la comida')).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Nota opcional'), { target: { value: 'sin aceite' } });
  fireEvent.click(screen.getByRole('button', { name: 'Analizar foto' }));

  expect(await screen.findByText('Tortilla de maíz')).toBeTruthy();
  const parseCall = apiJson.mock.calls.find(([path]) => path === '/api/meals/parse');
  expect(parseCall).toBeTruthy();
  expect(JSON.parse(parseCall![1]!.body as string)).toMatchObject({
    image: 'data:image/webp;base64,AAAA',
    text: 'sin aceite',
    slot: expect.any(String),
  });

  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('meal', expect.objectContaining({
    input_mode: 'photo',
    raw_input: 'sin aceite',
    photo_key: 'u1/abc.webp',
    ai_run_id: 'run_1',
  })));
});

it('error al comprimir foto muestra mensaje en pantalla', async () => {
  compressMealPhoto.mockRejectedValueOnce(new Error('Selecciona una imagen válida.'));
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  const badFile = new File(['txt'], 'nota.txt', { type: 'text/plain' });
  fireEvent.change(screen.getByLabelText('Foto de tu comida'), { target: { files: [badFile] } });
  expect(await screen.findByText('Selecciona una imagen válida.')).toBeTruthy();
});
