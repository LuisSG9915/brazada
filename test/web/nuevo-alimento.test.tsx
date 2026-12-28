import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';
import { toPer100 } from '../../src/web/components/NuevoAlimento';

const created = {
  id: 'f1',
  name_es: 'Queso panela Lala',
  kcal: 240,
  protein_g: 18,
  carbs_g: 3,
  fat_g: 17,
  default_portion_g: 30,
  portion_label: '1 rebanada',
  owner: 'mio',
};
const apiJson = vi.fn(async (path: string, _init?: RequestInit): Promise<any> =>
  path.startsWith('/api/foods?') ? [] : created,
);
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));

vi.mock('../../src/web/components/Camara', () => ({
  Camara: (p: any) => (
    <div>
      {p.mode === 'scan' && <button onClick={() => p.onCode('7501055300075')}>fake-scan</button>}
      {p.mode === 'photo' && <button onClick={() => p.onPhoto('data:image/jpeg;base64,AAA')}>fake-photo</button>}
      <button onClick={p.onClose}>Cerrar</button>
    </div>
  ),
}));

import { NuevoAlimento } from '../../src/web/components/NuevoAlimento';
import { FoodSearch } from '../../src/web/components/FoodSearch';
import { localDb } from '../../src/web/db/local';

beforeEach(() => {
  apiJson.mockClear();
});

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
  for (const [l, v] of [
    ['Calorías', '72'],
    ['Proteína (g)', '5.4'],
    ['Carbohidratos (g)', '0.9'],
    ['Grasa (g)', '5.1'],
  ]) {
    fireEvent.input(screen.getByLabelText(l), { target: { value: v } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
  const [path, init] = apiJson.mock.calls.find((c) => c[0] === '/api/foods')!;
  expect(path).toBe('/api/foods');
  expect(JSON.parse(String(init!.body))).toMatchObject({
    name_es: 'Queso panela Lala',
    kcal: 240,
    protein_g: 18,
    carbs_g: 3,
    fat_g: 17,
    default_portion_g: 30,
    portion_label: '1 rebanada',
  });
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
  for (const [l, v] of [
    ['Calorías', '560'],
    ['Proteína (g)', '60'],
    ['Carbohidratos (g)', '60'],
    ['Grasa (g)', '10'],
  ]) {
    fireEvent.input(screen.getByLabelText(l), { target: { value: v } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  expect(await screen.findByText(/Revisa los valores/)).toBeTruthy();
});

it('si las calorías no cuadran con los macros pregunta antes de guardar', async () => {
  const onCreated = vi.fn();
  render(<NuevoAlimento initialName="Galletas" onCreated={onCreated} onCancel={vi.fn()} />);
  for (const [l, v] of [
    ['Calorías', '1800'],
    ['Proteína (g)', '7'],
    ['Carbohidratos (g)', '75'],
    ['Grasa (g)', '11'],
  ])
    fireEvent.input(screen.getByLabelText(l!), { target: { value: v } });
  const guardar = screen.getByRole('button', { name: 'Guardar alimento' });
  fireEvent.click(guardar);
  expect(await screen.findByText(/darían unas 427 kcal y escribiste 1800/)).toBeTruthy();
  expect(apiJson).not.toHaveBeenCalled();
  // Con los mismos valores, la segunda vez se acepta.
  fireEvent.click(guardar);
  await waitFor(() => expect(onCreated).toHaveBeenCalled());
});

it('el buscador ofrece crear el alimento cuando no hay resultados', async () => {
  const onPick = vi.fn();
  render(<FoodSearch initial="queso panela" onPick={onPick} />);
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Crear alimento «queso panela»' }));
  expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('queso panela');
});

const draft = {
  name_es: 'Galleta',
  brand: 'Marinela',
  barcode: '7501055300075',
  kcal: 450,
  protein_g: 6,
  carbs_g: 70,
  fat_g: 15,
  default_portion_g: 30,
  portion_label: '3 galletas',
  portion_source: 'off',
};
const savedBody = () =>
  JSON.parse(
    String(apiJson.mock.calls.filter((c) => c[0] === '/api/foods' && c[1]?.method === 'POST').at(-1)![1]!.body),
  );
const fillMacros = () => {
  for (const [l, v] of [
    ['Calorías', '200'],
    ['Proteína (g)', '5'],
    ['Carbohidratos (g)', '30'],
    ['Grasa (g)', '5'],
  ])
    fireEvent.input(screen.getByLabelText(l), { target: { value: v } });
};

it('initialDraft llena nombre, marca, código y macros y los manda al guardar', async () => {
  render(<NuevoAlimento initialDraft={draft as any} onCreated={vi.fn()} onCancel={vi.fn()} />);
  expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('Galleta');
  expect((screen.getByLabelText('Marca') as HTMLInputElement).value).toBe('Marinela');
  expect((screen.getByLabelText('Código de barras') as HTMLInputElement).value).toBe('7501055300075');
  expect((screen.getByLabelText('Calorías') as HTMLInputElement).value).toBe('450');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalled());
  expect(savedBody()).toMatchObject({ brand: 'Marinela', barcode: '7501055300075', kcal: 450, portion_source: 'off' });
  expect(savedBody().source).toBeUndefined();
});

it('escanear found llama onCreated sin guardar', async () => {
  const food = { ...created, id: 'f9' };
  apiJson.mockResolvedValueOnce({ status: 'found', food });
  const onCreated = vi.fn();
  render(<NuevoAlimento onCreated={onCreated} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código' }));
  fireEvent.click(screen.getByText('fake-scan'));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith(food));
  expect(apiJson.mock.calls[0][0]).toBe('/api/foods/barcode/7501055300075');
  expect(apiJson.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
});

it('escanear draft llena el formulario', async () => {
  apiJson.mockResolvedValueOnce({ status: 'draft', draft });
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código' }));
  fireEvent.click(screen.getByText('fake-scan'));
  await waitFor(() => expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('Galleta'));
  expect((screen.getByLabelText('Marca') as HTMLInputElement).value).toBe('Marinela');
});

it('escanear not_found deja el código puesto', async () => {
  apiJson.mockResolvedValueOnce({ status: 'not_found', barcode: '7501055300075' });
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código' }));
  fireEvent.click(screen.getByText('fake-scan'));
  await waitFor(() =>
    expect((screen.getByLabelText('Código de barras') as HTMLInputElement).value).toBe('7501055300075'),
  );
});

it('escanear in_review avisa', async () => {
  apiJson.mockResolvedValueOnce({ status: 'in_review' });
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código' }));
  fireEvent.click(screen.getByText('fake-scan'));
  expect(await screen.findByText('Este producto está en revisión. Puedes capturar el tuyo mientras.')).toBeTruthy();
});

it('foto de etiqueta llena campos y guarda con source ai y label_photo_key', async () => {
  apiJson.mockResolvedValueOnce({
    draft: { name_es: 'Atún', kcal: 120, protein_g: 25, carbs_g: 0, fat_g: 2 },
    label_photo_key: 'labels/u/1.jpg',
  });
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Foto de la etiqueta' }));
  fireEvent.click(screen.getByText('fake-photo'));
  expect(await screen.findByText('Revisa los valores antes de guardar')).toBeTruthy();
  expect(apiJson.mock.calls[0][0]).toBe('/api/foods/label');
  expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('Atún');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(apiJson.mock.calls.some((c) => c[0] === '/api/foods')).toBe(true));
  expect(savedBody()).toMatchObject({ source: 'ai', label_photo_key: 'labels/u/1.jpg' });
});

it('foto de etiqueta y luego escaneo con draft: no manda label_photo_key ni source ai', async () => {
  apiJson.mockResolvedValueOnce({
    draft: { name_es: 'Atún', kcal: 120, protein_g: 25, carbs_g: 0, fat_g: 2 },
    label_photo_key: 'labels/u/1.jpg',
  });
  apiJson.mockResolvedValueOnce({ status: 'draft', draft });
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Foto de la etiqueta' }));
  fireEvent.click(screen.getByText('fake-photo'));
  expect(await screen.findByText('Revisa los valores antes de guardar')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código' }));
  fireEvent.click(screen.getByText('fake-scan'));
  await waitFor(() => expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('Galleta'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(apiJson.mock.calls.some((c) => c[0] === '/api/foods')).toBe(true));
  const body = savedBody();
  expect(body.label_photo_key).toBeUndefined();
  expect(body.source).not.toBe('ai');
});

it('foto de etiqueta con cuota agotada explica', async () => {
  apiJson.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 429, body: { error: 'cuota_ia' } }));
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Foto de la etiqueta' }));
  fireEvent.click(screen.getByText('fake-photo'));
  expect(await screen.findByText('Llegaste al límite de IA de hoy.')).toBeTruthy();
});

it('foto de etiqueta no entendida explica', async () => {
  apiJson.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 422, body: { error: 'no_entendido' } }));
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Foto de la etiqueta' }));
  fireEvent.click(screen.getByText('fake-photo'));
  expect(await screen.findByText('No pudimos leer la etiqueta. Captura los valores a mano.')).toBeTruthy();
});

it('el aviso depende del código', () => {
  render(<NuevoAlimento onCreated={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByText(/Solo tú lo verás\./)).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Código de barras'), { target: { value: '7501055300075' } });
  expect(screen.getByText(/Se compartirá cuando se revise\. Mientras, solo tú lo verás\./)).toBeTruthy();
});

it('calcular aproximado estima gramos y marca portion_source ia; editar gramos pasa a usuario', async () => {
  render(<NuevoAlimento initialName="Pan" onCreated={vi.fn()} onCancel={vi.fn()} />);
  const btn = screen.getByRole('button', { name: 'Calcular aproximado' }) as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  fireEvent.input(screen.getByLabelText('Nombre de la porción'), { target: { value: '1 rebanada' } });
  expect(btn.disabled).toBe(false);
  apiJson.mockResolvedValueOnce({ grams: 30 });
  fireEvent.click(btn);
  expect(await screen.findByText('≈ 30 g (aproximado)')).toBeTruthy();
  expect((screen.getByLabelText('Porción (g)') as HTMLInputElement).value).toBe('30');
  const call = apiJson.mock.calls.find((c) => c[0] === '/api/foods/portion-estimate')!;
  expect(JSON.parse(String(call[1]!.body))).toMatchObject({ name_es: 'Pan', portion_label: '1 rebanada' });
  fillMacros();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(apiJson.mock.calls.some((c) => c[0] === '/api/foods')).toBe(true));
  expect(savedBody().portion_source).toBe('ia');
  await waitFor(() =>
    expect((screen.getByRole('button', { name: 'Guardar alimento' }) as HTMLButtonElement).disabled).toBe(false),
  );
  apiJson.mockClear();
  fireEvent.input(screen.getByLabelText('Porción (g)'), { target: { value: '35' } });
  expect(screen.queryByText('≈ 30 g (aproximado)')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(apiJson).toHaveBeenCalled());
  expect(savedBody().portion_source).toBe('usuario');
});
