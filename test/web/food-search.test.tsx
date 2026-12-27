import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const apiJson = vi.fn(async (_p: string, _i?: RequestInit): Promise<any> => []);
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
vi.mock('../../src/web/components/Camara', () => ({
  Camara: (p: any) => (
    <div>
      <button onClick={() => p.onCode('7501055300075')}>fake-scan</button>
      <button onClick={p.onClose}>Cerrar</button>
    </div>
  ),
}));
vi.mock('../../src/web/components/NuevoAlimento', () => ({
  NuevoAlimento: (p: any) => <div data-testid="nuevo">{JSON.stringify({ d: p.initialDraft, n: p.initialName })}</div>,
}));

import { FoodSearch } from '../../src/web/components/FoodSearch';
import { localDb } from '../../src/web/db/local';

const pan = {
  id: 'p1',
  name_es: 'Pan tostado clásico',
  brand: 'Bimbo',
  barcode: '7501055300075',
  kcal: 380,
  protein_g: 10,
  carbs_g: 70,
  fat_g: 5,
  default_portion_g: null,
  portion_label: null,
};

beforeEach(async () => {
  apiJson.mockReset();
  await localDb.foods.clear();
});

async function scan() {
  fireEvent.click(screen.getByRole('button', { name: 'Escanear' }));
  fireEvent.click(await screen.findByText('fake-scan'));
}

it('found llama onPick y cachea', async () => {
  apiJson.mockResolvedValue({ status: 'found', food: pan });
  const onPick = vi.fn();
  render(<FoodSearch onPick={onPick} />);
  await scan();
  await waitFor(() => expect(onPick).toHaveBeenCalledWith(pan));
  expect(apiJson).toHaveBeenCalledWith('/api/foods/barcode/7501055300075');
  expect(await localDb.foods.get('p1')).toMatchObject({ barcode: '7501055300075' });
});

it('draft abre Nuevo alimento con el borrador y el código', async () => {
  apiJson.mockResolvedValue({ status: 'draft', draft: { name_es: 'Galleta', kcal: 400 } });
  render(<FoodSearch onPick={vi.fn()} />);
  await scan();
  const t = await screen.findByTestId('nuevo');
  expect(JSON.parse(t.textContent!).d).toEqual({ name_es: 'Galleta', kcal: 400, barcode: '7501055300075' });
});

it('not_found abre Nuevo alimento con código y nombre buscado', async () => {
  apiJson.mockResolvedValue({ status: 'not_found', barcode: '7501055300075' });
  render(<FoodSearch initial="galleta" onPick={vi.fn()} />);
  await scan();
  const j = JSON.parse((await screen.findByTestId('nuevo')).textContent!);
  expect(j).toEqual({ d: { barcode: '7501055300075' }, n: 'galleta' });
});

it('in_review muestra aviso y botón Crear alimento', async () => {
  apiJson.mockResolvedValue({ status: 'in_review' });
  render(<FoodSearch onPick={vi.fn()} />);
  await scan();
  expect(await screen.findByText('Este producto está en revisión. Puedes capturar el tuyo mientras.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Crear alimento' }));
  expect(JSON.parse((await screen.findByTestId('nuevo')).textContent!).d).toEqual({ barcode: '7501055300075' });
});

it('marca como estimados los platillos globales sin verificar y no los alimentos propios', async () => {
  apiJson.mockResolvedValueOnce([
    {
      id: 'mx_mollete',
      name_es: 'Mollete',
      kcal: 246,
      protein_g: 11,
      carbs_g: 27,
      fat_g: 10,
      default_portion_g: 120,
      portion_label: '1 pieza',
      verified: 0,
      owner: 'global',
    },
    {
      id: 'usda_manzana',
      name_es: 'Manzana',
      kcal: 52,
      protein_g: 0.3,
      carbs_g: 14,
      fat_g: 0.2,
      default_portion_g: 180,
      portion_label: '1 pieza',
      verified: 1,
      owner: 'global',
    },
    {
      id: 'mio',
      name_es: 'Mi pan',
      kcal: 250,
      protein_g: 8,
      carbs_g: 40,
      fat_g: 4,
      default_portion_g: 30,
      portion_label: '1 rebanada',
      verified: 0,
      owner: 'mio',
    },
  ]);
  render(<FoodSearch onPick={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Buscar alimento'), { target: { value: 'pan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  const mollete = await screen.findByRole('button', { name: /Mollete/ });
  expect(mollete.textContent).toMatch(/estimado/);
  expect(screen.getByRole('button', { name: /Manzana/ }).textContent).not.toMatch(/estimado/);
  expect(screen.getByRole('button', { name: /Mi pan/ }).textContent).not.toMatch(/estimado/);
});

it('avisa cuando un resultado contiene un alérgeno del perfil', async () => {
  await localDb.table('profile').put({ id: 'profile', allergies: '["leche"]' });
  apiJson.mockResolvedValueOnce([
    {
      id: 'queso',
      name_es: 'Queso panela',
      kcal: 240,
      protein_g: 18,
      carbs_g: 3,
      fat_g: 18,
      default_portion_g: 30,
      portion_label: '1 rebanada',
      verified: 1,
      owner: 'global',
    },
    {
      id: 'manzana',
      name_es: 'Manzana',
      kcal: 52,
      protein_g: 0.3,
      carbs_g: 14,
      fat_g: 0.2,
      default_portion_g: 180,
      portion_label: '1 pieza',
      verified: 1,
      owner: 'global',
    },
  ]);
  render(<FoodSearch onPick={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Buscar alimento'), { target: { value: 'pan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  const queso = await screen.findByRole('button', { name: /Queso panela/ });
  await waitFor(() => expect(queso.textContent).toMatch(/contiene Leche/));
  expect(screen.getByRole('button', { name: /Manzana/ }).textContent).not.toMatch(/contiene/);
  await localDb.table('profile').clear();
});

it('sin red usa el caché local por código', async () => {
  await localDb.foods.put({ ...pan });
  apiJson.mockRejectedValue(new TypeError('fail'));
  const onPick = vi.fn();
  render(<FoodSearch onPick={onPick} />);
  await scan();
  await waitFor(() => expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' })));
});

it('sin red y sin caché avisa', async () => {
  apiJson.mockRejectedValue(new TypeError('fail'));
  render(<FoodSearch onPick={vi.fn()} />);
  await scan();
  expect(await screen.findByText('Escanear necesita conexión la primera vez')).toBeTruthy();
});

it('error HTTP no se trata como sin red', async () => {
  apiJson.mockRejectedValue(Object.assign(new Error('x'), { status: 400 }));
  await localDb.foods.put({ ...pan });
  const onPick = vi.fn();
  render(<FoodSearch onPick={onPick} />);
  await scan();
  expect(await screen.findByText('No se pudo leer ese código')).toBeTruthy();
  expect(onPick).not.toHaveBeenCalled();
});

it('resultados muestran marca y en revisión', async () => {
  apiJson.mockResolvedValue([pan, { ...pan, id: 'p2', name_es: 'Otro', brand: null, review_status: 'pendiente' }]);
  render(<FoodSearch onPick={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Buscar alimento'), { target: { value: 'pan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByText(/Pan tostado clásico · Bimbo/)).toBeTruthy();
  expect(screen.getByText('en revisión')).toBeTruthy();
});

const CREDITO = 'Catálogo base: USDA FoodData Central y recetas estándar de Tali Fitness';

it('con resultados muestra el crédito fuera de la lista de resultados', async () => {
  apiJson.mockResolvedValue([pan]);
  render(<FoodSearch onPick={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Buscar alimento'), { target: { value: 'pan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  const credito = await screen.findByText(CREDITO);
  expect(credito.closest('ul')).toBeNull();
  expect(credito.closest('li')).toBeNull();
  expect(credito.closest('button')).toBeNull();
});

it('sin resultados no muestra el crédito', async () => {
  apiJson.mockResolvedValue([]);
  render(<FoodSearch onPick={vi.fn()} />);
  fireEvent.input(screen.getByLabelText('Buscar alimento'), { target: { value: 'zzz' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByText(/Nada con ese nombre/)).toBeTruthy();
  expect(screen.queryByText(CREDITO)).toBeNull();
});

const type = (value: string) => fireEvent.input(screen.getByLabelText('Buscar alimento'), { target: { value } });

it('busca al escribir, una sola vez y sin pedir la búsqueda con IA', async () => {
  apiJson.mockReset().mockResolvedValue([pan]);
  render(<FoodSearch onPick={vi.fn()} />);
  type('p');
  type('pa');
  type('pan');
  expect(await screen.findByText(/Pan tostado clásico/)).toBeTruthy();
  expect(apiJson.mock.calls.map((c: any[]) => c[0])).toEqual(['/api/foods?q=pan&parcial=1']);
});

it('una respuesta vieja no pisa a la nueva ni aparece tras vaciar el campo', async () => {
  const pending: Record<string, (v: unknown) => void> = {};
  apiJson.mockReset().mockImplementation(
    (url: string) =>
      new Promise((r) => {
        pending[url] = r;
      }),
  );
  render(<FoodSearch onPick={vi.fn()} />);
  type('pan');
  await waitFor(() => expect(pending['/api/foods?q=pan&parcial=1']).toBeTruthy());
  type('panela');
  await waitFor(() => expect(pending['/api/foods?q=panela&parcial=1']).toBeTruthy());
  pending['/api/foods?q=panela&parcial=1']([{ ...pan, id: 'p9', name_es: 'Queso panela' }]);
  expect(await screen.findByText(/Queso panela/)).toBeTruthy();
  pending['/api/foods?q=pan&parcial=1']([pan]);
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByText(/Pan tostado clásico/)).toBeNull();
  type('');
  expect(screen.queryByText(/Queso panela/)).toBeNull();
});
