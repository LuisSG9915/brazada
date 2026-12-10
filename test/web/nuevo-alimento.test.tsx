import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { toPer100 } from '../../src/web/components/NuevoAlimento';

const created = { id: 'f1', name_es: 'Queso panela Lala', kcal: 240, protein_g: 18, carbs_g: 3, fat_g: 17, default_portion_g: 30, portion_label: '1 rebanada', owner: 'mio' };
const apiJson = vi.fn(async (path: string, _init?: RequestInit): Promise<any> => (path.startsWith('/api/foods?') ? [] : created));
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));

import { NuevoAlimento } from '../../src/web/components/NuevoAlimento';
import { FoodSearch } from '../../src/web/components/FoodSearch';
import { localDb } from '../../src/web/db/local';

beforeEach(() => { apiJson.mockClear(); });

it('toPer100 convierte valores de etiqueta por porción', () => {
  expect(toPer100({ kcal: 72, protein_g: 5.4 }, 30)).toEqual({ kcal: 240, protein_g: 18 });
  expect(toPer100({ kcal: 72 }, 100)).toEqual({ kcal: 72 });
});

it('captura por porción y manda valores por 100 g', async () => {
  const onCreated = vi.fn();
  render(<NuevoAlimento initialName="queso panela" onCreated={onCreated} onCancel={vi.fn()} />);
  expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('queso panela');
  fireEvent.input(screen.getByLabelText('Nombre'), { target: { value: 'Queso panela Lala' } });
  fireEvent.input(screen.getByLabelText('Porción (g)'), { target: { value: '30' } });
  fireEvent.input(screen.getByLabelText('Nombre de la porción'), { target: { value: '1 rebanada' } });
  fireEvent.click(screen.getByLabelText('Por porción'));
  for (const [l, v] of [['Calorías', '72'], ['Proteína (g)', '5.4'], ['Carbohidratos (g)', '0.9'], ['Grasa (g)', '5.1']]) {
    fireEvent.input(screen.getByLabelText(l), { target: { value: v } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
  const [path, init] = apiJson.mock.calls.find((c) => c[0] === '/api/foods')!;
  expect(path).toBe('/api/foods');
  expect(JSON.parse(String(init!.body))).toMatchObject({ name_es: 'Queso panela Lala', kcal: 240, protein_g: 18, carbs_g: 3, fat_g: 17, default_portion_g: 30, portion_label: '1 rebanada' });
  expect(await localDb.foods.get('f1')).toMatchObject({ name_es: 'Queso panela Lala' });
});

it('sin calorías no deja guardar y explica', async () => {
  render(<NuevoAlimento initialName="x" onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  expect(await screen.findByText('Escribe al menos calorías, proteína, carbohidratos y grasa.')).toBeTruthy();
  expect(apiJson).not.toHaveBeenCalled();
});

it('error del servidor muestra cómo seguir', async () => {
  apiJson.mockRejectedValueOnce(Object.assign(new Error('api 400'), { status: 400 }));
  render(<NuevoAlimento initialName="Tortilla rara" onCreated={vi.fn()} onCancel={vi.fn()} />);
  for (const [l, v] of [['Calorías', '200'], ['Proteína (g)', '60'], ['Carbohidratos (g)', '60'], ['Grasa (g)', '10']]) {
    fireEvent.input(screen.getByLabelText(l), { target: { value: v } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  expect(await screen.findByText(/Revisa los valores/)).toBeTruthy();
});

it('el buscador ofrece crear el alimento cuando no hay resultados', async () => {
  const onPick = vi.fn();
  render(<FoodSearch initial="queso panela" onPick={onPick} />);
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Crear alimento «queso panela»' }));
  expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('queso panela');
});
