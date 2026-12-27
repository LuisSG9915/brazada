import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/preact';

const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({
  apiFetch: vi.fn(),
  apiJson: (...a: any[]) => (apiJson as any)(...a),
}));

import { RevisarAlimentos } from '../../src/web/screens/RevisarAlimentos';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  name_es: 'Galletas Marías',
  brand: 'Gamesa',
  barcode: '7501000000011',
  kcal: 430,
  protein_g: 7,
  carbs_g: 75,
  fat_g: 11,
  fiber_g: 2,
  sodium_mg: 300,
  default_portion_g: 30,
  portion_label: '5 galletas',
  review_status: 'pending',
  portion_source: 'usuario',
  owner: null,
  source: 'ai',
  created_by_email: 'ana@ejemplo.com',
  label_photo_url: '/api/foods/review/f1/label',
  ...over,
});

beforeEach(() => apiJson.mockReset());

it('lista tarjetas con todos los datos', async () => {
  apiJson.mockResolvedValueOnce([
    item(),
    item({ id: 'f2', name_es: 'Pan', source: 'off', label_photo_url: null, created_by_email: 'b@x.com' }),
  ]);
  render(<RevisarAlimentos />);
  expect(await screen.findByText('Galletas Marías')).toBeTruthy();
  const card = screen.getByText('Galletas Marías').closest('article') as HTMLElement;
  expect(within(card).getByText(/Gamesa/)).toBeTruthy();
  expect(within(card).getByText(/7501000000011/)).toBeTruthy();
  expect(within(card).getByText(/430 kcal/)).toBeTruthy();
  expect(within(card).getByText(/5 galletas/)).toBeTruthy();
  expect(within(card).getByText(/Foto de etiqueta/)).toBeTruthy();
  expect(within(card).getByText(/ana@ejemplo.com/)).toBeTruthy();
  expect((card.querySelector('img') as HTMLImageElement).getAttribute('src')).toBe('/api/foods/review/f1/label');
  const card2 = screen.getByText('Pan').closest('article') as HTMLElement;
  expect(within(card2).getByText(/Open Food Facts/)).toBeTruthy();
  expect(card2.querySelector('img')).toBeNull();
});

it('Aprobar y Ocultar mandan la acción y quitan la tarjeta', async () => {
  apiJson.mockResolvedValueOnce([item(), item({ id: 'f2', name_es: 'Pan' })]);
  render(<RevisarAlimentos />);
  await screen.findByText('Galletas Marías');
  apiJson.mockResolvedValue({});
  const c1 = screen.getByText('Galletas Marías').closest('article') as HTMLElement;
  fireEvent.click(within(c1).getByRole('button', { name: 'Aprobar' }));
  await waitFor(() => expect(screen.queryByText('Galletas Marías')).toBeNull());
  expect(apiJson).toHaveBeenCalledWith('/api/foods/review/f1', {
    method: 'POST',
    body: JSON.stringify({ action: 'aprobar' }),
  });
  const c2 = screen.getByText('Pan').closest('article') as HTMLElement;
  fireEvent.click(within(c2).getByRole('button', { name: 'Ocultar' }));
  await waitFor(() => expect(screen.queryByText('Pan')).toBeNull());
  expect(apiJson).toHaveBeenCalledWith('/api/foods/review/f2', {
    method: 'POST',
    body: JSON.stringify({ action: 'ocultar' }),
  });
  expect(await screen.findByText('No hay alimentos por revisar.')).toBeTruthy();
});

it('Corregir abre el formulario y guardar manda aprobar con values', async () => {
  apiJson.mockResolvedValueOnce([item()]);
  render(<RevisarAlimentos />);
  await screen.findByText('Galletas Marías');
  fireEvent.click(screen.getByRole('button', { name: 'Corregir' }));
  const name = (await screen.findByLabelText('Nombre')) as HTMLInputElement;
  expect(name.value).toBe('Galletas Marías');
  apiJson.mockResolvedValue({ id: 'f1' });
  fireEvent.input(name, { target: { value: 'Galletas Marías 170 g' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/foods/review/f1', expect.objectContaining({ method: 'POST' })),
  );
  const call = apiJson.mock.calls.find((c) => c[0] === '/api/foods/review/f1')!;
  const body = JSON.parse(call[1].body);
  expect(body.action).toBe('aprobar');
  expect(body.values).toMatchObject({
    name_es: 'Galletas Marías 170 g',
    kcal: 430,
    brand: 'Gamesa',
    barcode: '7501000000011',
  });
  await waitFor(() => expect(screen.queryByText('Galletas Marías 170 g')).toBeNull());
  expect(apiJson.mock.calls.some((c) => c[0] === '/api/foods')).toBe(false);
});

it('lista vacía', async () => {
  apiJson.mockResolvedValueOnce([]);
  render(<RevisarAlimentos />);
  expect(await screen.findByText('No hay alimentos por revisar.')).toBeTruthy();
});

it('403 muestra aviso de solo revisores', async () => {
  apiJson.mockRejectedValueOnce(
    Object.assign(new Error('api 403'), { status: 403, body: { error: 'solo_revisores' } }),
  );
  render(<RevisarAlimentos />);
  expect(await screen.findByText('Solo los revisores pueden ver esta sección.')).toBeTruthy();
});
