import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/preact';
import { slotForTime } from '../../src/web/slots';

const tortilla = {
  name_es: 'Tortilla de maíz',
  food_id: 'usda_2707823',
  grams: 60,
  ai_grams: 60,
  confidence: 0.9,
  nutrients: {
    kcal: 130.8,
    protein_g: 3.4,
    carbs_g: 26.8,
    fat_g: 1.7,
    fiber_g: 3.8,
    sodium_mg: 27,
    potassium_mg: 111.6,
    magnesium_mg: 43.2,
    calcium_mg: 48.6,
    iron_mg: 0.7,
  },
};
const misterio = {
  name_es: 'salsa misteriosa',
  food_id: null,
  grams: 30,
  ai_grams: 30,
  confidence: 0.4,
  nutrients: null,
  flag: 'sin_coincidencia',
};

let parseResult: any;
let recipesResult: any[] = [];
let templatesResult: any[] = [];
let mealDetailResult: any = null;
let foodsResult: any[] = [];
const barcodeResult = {
  status: 'found',
  food: {
    id: 'off_7501',
    name_es: 'Yogurt griego natural',
    kcal: 59,
    protein_g: 10,
    carbs_g: 3.6,
    fat_g: 0.4,
    default_portion_g: 150,
    portion_label: '1 vaso',
    barcode: '7501000111209',
  },
};
const apiJson = vi.fn(async (path: string, _init?: RequestInit): Promise<any> => {
  if (path === '/api/meals/parse') return parseResult;
  if (path === '/api/recipes') return recipesResult;
  if (path.startsWith('/api/meals/templates')) return templatesResult;
  if (path === '/api/meals/m_edit') return mealDetailResult;
  if (path.startsWith('/api/foods/barcode/')) return barcodeResult;
  if (path === '/api/foods/frequent' || path.startsWith('/api/foods?')) return foodsResult;
  return [];
});
vi.mock('../../src/web/api', () => ({ apiJson: (...a: any[]) => (apiJson as any)(...a), apiFetch: vi.fn() }));
const save = vi.fn(async () => {});
const remove = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
  remove: (...a: any[]) => (remove as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({
  syncNow: vi.fn(async () => ({ sent: 0, received: 0 })),
  processPendingAi: vi.fn(async () => ({ processed: 0, ready: 0, failed: 0 })),
}));
const compressMealPhoto = vi.fn(async () => 'data:image/webp;base64,AAAA');
vi.mock('../../src/web/image', () => ({ compressMealPhoto: (...a: any[]) => (compressMealPhoto as any)(...a) }));

vi.mock('../../src/web/components/Camara', () => ({
  Camara: (p: any) => (
    <div data-testid="camara" data-mode={p.mode}>
      {p.onPhoto && <button onClick={() => p.onPhoto('data:image/webp;base64,CAM1')}>mock-foto</button>}
      {p.onCode && <button onClick={() => p.onCode('7501000111209')}>mock-codigo</button>}
      <button onClick={p.onClose}>mock-cerrar</button>
    </div>
  ),
}));

import { handOffMealPhoto } from '../../src/web/photo-handoff';
import { NuevaComida } from '../../src/web/screens/NuevaComida';
import { enqueuePendingAi, localDb } from '../../src/web/db/local';

beforeEach(async () => {
  localStorage.removeItem('brazada.meal_draft');
  save.mockClear();
  remove.mockClear();
  apiJson.mockClear();
  compressMealPhoto.mockReset();
  compressMealPhoto.mockResolvedValue('data:image/webp;base64,AAAA');
  parseResult = { items: [tortilla], hidden_additions: [], question: null };
  recipesResult = [];
  templatesResult = [];
  mealDetailResult = null;
  foodsResult = [];
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  await Promise.all(localDb.tables.map((t) => t.clear()));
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
  expect(total()).toMatch(/100–160 kcal/); // estimado: rango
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
  expect(meal).toMatchObject({
    input_mode: 'text',
    raw_input: '2 tortillas',
    slot: expect.any(String),
    local_date: expect.any(String),
  });
  expect(e2).toBe('meal_item');
  expect(item).toMatchObject({
    meal_id: meal.id,
    food_id: 'usda_2707823',
    grams: 75,
    ai_grams: 60,
    ai_confidence: 0.9,
  });
  expect(item.kcal).toBeCloseTo(163.5, 1);
});

it('guardar como receta crea recipe con rendimiento = suma de gramos', async () => {
  await parse();
  fireEvent.click(screen.getByLabelText('Guardar también como receta'));
  fireEvent.input(screen.getByLabelText('Nombre de la receta'), { target: { value: 'Tacos de la casa' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('recipe', expect.objectContaining({ name: 'Tacos de la casa', yield_g: 60 })),
  );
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
  parseResult = {
    items: [tortilla],
    hidden_additions: [],
    question: null,
    ai_run_id: 'run_1',
    photo_key: 'u1/abc.webp',
  };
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
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal',
      expect.objectContaining({
        input_mode: 'photo',
        raw_input: 'sin aceite',
        photo_key: 'u1/abc.webp',
        ai_run_id: 'run_1',
      }),
    ),
  );
});

it('error al comprimir foto muestra mensaje en pantalla', async () => {
  compressMealPhoto.mockRejectedValueOnce(new Error('Selecciona una imagen válida.'));
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  const badFile = new File(['txt'], 'nota.txt', { type: 'text/plain' });
  fireEvent.change(screen.getByLabelText('Foto de tu comida'), { target: { files: [badFile] } });
  expect(await screen.findByText('Selecciona una imagen válida.')).toBeTruthy();
});

it('pestaña Repetir lista Mis recetas, agrega una con recipe_id y permite eliminarla', async () => {
  recipesResult = [
    {
      id: 'rec_1',
      name: 'Avena nocturna',
      yield_g: 250,
      per100: {
        kcal: 140,
        protein_g: 8,
        carbs_g: 20,
        fat_g: 3,
        fiber_g: 3,
        sodium_mg: 40,
        potassium_mg: 150,
        magnesium_mg: 30,
        calcium_mg: 90,
        iron_mg: 1,
      },
    },
  ];
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Repetir' }));
  const btn = await screen.findByRole('button', { name: /^Avena nocturna/ });
  fireEvent.click(btn);
  expect(screen.getByLabelText('Gramos de Avena nocturna')).toBeTruthy();
  expect(screen.queryByLabelText('Guardar también como receta')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal_item',
      expect.objectContaining({
        recipe_id: 'rec_1',
        food_id: null,
        grams: 250,
        kcal: 350,
      }),
    ),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Eliminar receta Avena nocturna' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('recipe', 'rec_1'));
});

it('modo edición carga comida existente, modifica gramos, quita un ítem y guarda cambios', async () => {
  mealDetailResult = {
    id: 'm_edit',
    local_date: '2026-12-08',
    eaten_at: '2026-12-08T14:00:00Z',
    slot: 'comida',
    input_mode: 'text',
    raw_input: '2 tortillas y huevo',
    photo_key: null,
    cooking_method: 'asado',
    ai_run_id: null,
    items: [
      {
        id: 'mi_1',
        food_id: 'usda_2707823',
        recipe_id: null,
        name_es: 'Tortilla de maíz',
        grams: 60,
        ai_grams: 60,
        ai_confidence: 0.9,
        nutrients: tortilla.nutrients,
      },
      {
        id: 'mi_2',
        food_id: 'usda_171287',
        recipe_id: null,
        name_es: 'Huevo entero crudo',
        grams: 100,
        ai_grams: null,
        ai_confidence: null,
        nutrients: { ...tortilla.nutrients, kcal: 143, protein_g: 12.6 },
      },
    ],
  };
  const onDone = vi.fn();
  render(<NuevaComida editId="m_edit" onDone={onDone} />);
  expect(await screen.findByRole('heading', { name: 'Editar comida' })).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Gramos de Tortilla de maíz'), { target: { value: '90' } });
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Huevo entero crudo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    'meal',
    expect.objectContaining({ id: 'm_edit', local_date: '2026-12-08', eaten_at: '2026-12-08T14:00:00Z' }),
  );
  expect(remove).toHaveBeenCalledWith('meal_item', 'mi_2');
  expect(save).toHaveBeenCalledWith('meal_item', expect.objectContaining({ id: 'mi_1', meal_id: 'm_edit', grams: 90 }));
});

it('sin conexión permite guardar texto en pending_ai y muestra confirmación', async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  render(<NuevaComida />);
  expect(await screen.findByText(/Sin conexión\./)).toBeTruthy();
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: '2 huevos con tortilla' } });
  const btn = screen.getByRole('button', { name: 'Guardar para analizar después' }) as HTMLButtonElement;
  expect(btn.disabled).toBe(false);
  fireEvent.click(btn);
  expect(await screen.findByText('Guardado para analizar en cuanto vuelva la señal.')).toBeTruthy();
  const rows = await localDb.pending_ai.toArray();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: 'pending', text: '2 huevos con tortilla' });
  expect(await screen.findByText('Pendiente de conexión')).toBeTruthy();
});

it('pending_ai lista para confirmar carga ítems en el editor y se borra al guardar comida', async () => {
  await enqueuePendingAi({
    id: 'pai_1',
    local_date: '2026-12-09',
    slot: 'desayuno',
    text: '2 tortillas',
    status: 'ready',
    result: { items: [tortilla], hidden_additions: [], question: null, ai_run_id: 'run_off' },
  });
  render(<NuevaComida />);
  expect(await screen.findByText('Lista para confirmar')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Revisar y guardar' }));
  expect(await screen.findByText('Tortilla de maíz')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('meal', expect.objectContaining({ ai_run_id: 'run_off', slot: 'desayuno' })),
  );
  await waitFor(async () => expect(await localDb.pending_ai.get('pai_1')).toBeUndefined());
});

it('parse_meal.question muestra respuesta inline y re-invoca /api/meals/parse con la aclaración', async () => {
  parseResult = { items: [tortilla], hidden_additions: [], question: '¿Las tortillas eran de maíz o harina?' };
  render(<NuevaComida />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: '2 tortillas' } });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  expect(await screen.findByText('¿Las tortillas eran de maíz o harina?')).toBeTruthy();

  parseResult = { items: [tortilla], hidden_additions: [], question: null };
  fireEvent.input(screen.getByLabelText('Responder aclaración'), { target: { value: 'de maíz' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

  await waitFor(() => {
    const parseCalls = apiJson.mock.calls.filter(([p]) => p === '/api/meals/parse');
    expect(parseCalls).toHaveLength(2);
    expect(JSON.parse(String(parseCalls[1][1]!.body))).toMatchObject({ text: '2 tortillas. de maíz' });
  });
  expect(screen.queryByLabelText('Responder aclaración')).toBeNull();
});

it('acceso directo a Código de barras abre Camara en modo scan y agrega el alimento encontrado', async () => {
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('button', { name: 'Escanear código de barras' }));
  const cam = screen.getByTestId('camara');
  expect(cam.getAttribute('data-mode')).toBe('scan');
  fireEvent.click(screen.getByText('mock-codigo'));
  expect(await screen.findByText('Yogurt griego natural')).toBeTruthy();
  expect(apiJson).toHaveBeenCalledWith('/api/foods/barcode/7501000111209');
});

it('bloquea doble envío en Guardar comida mientras está guardando', async () => {
  let resolveSave!: () => void;
  save.mockImplementationOnce(
    () =>
      new Promise<void>((r) => {
        resolveSave = r;
      }),
  );
  await parse();
  const btn = screen.getByRole('button', { name: 'Guardar comida' }) as HTMLButtonElement;
  fireEvent.click(btn);
  fireEvent.click(btn);
  expect(btn.disabled).toBe(true);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  resolveSave();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
});

it('muestra error visible si marca Guardar también como receta sin escribir nombre', async () => {
  await parse();
  fireEvent.click(screen.getByLabelText('Guardar también como receta'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Escribe un nombre para la receta/);
  expect(save).not.toHaveBeenCalled();
});

it('preselecciona el horario desde ?slot= en la URL', () => {
  window.history.pushState({}, '', '/comida/nueva?slot=desayuno');
  render(<NuevaComida />);
  expect((screen.getByLabelText('Horario') as unknown as HTMLSelectElement).value).toBe('desayuno');
  window.history.pushState({}, '', '/');
});

it('pestaña Foto ofrece Tomar foto y Elegir de galería (input#meal-photo)', () => {
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  expect(screen.getByRole('button', { name: 'Tomar foto' })).toBeTruthy();
  const input = screen.getByLabelText('Elegir de galería') as HTMLInputElement;
  expect(input.id).toBe('meal-photo');
});

it('Tomar foto abre la cámara, muestra la vista previa y analiza esa imagen sin otro toque', async () => {
  parseResult = {
    items: [tortilla],
    hidden_additions: [],
    question: null,
    ai_run_id: 'run_2',
    photo_key: 'u1/cam.webp',
  };
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  expect(screen.queryByTestId('camara')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tomar foto' }));
  fireEvent.click(screen.getByText('mock-foto'));
  expect(screen.queryByTestId('camara')).toBeNull();
  const img = (await screen.findByAltText('Vista previa de la comida')) as HTMLImageElement;
  expect(img.src).toBe('data:image/webp;base64,CAM1');
  expect(await screen.findByText('Tortilla de maíz')).toBeTruthy();
  const call = [...apiJson.mock.calls].reverse().find(([path]) => path === '/api/meals/parse');
  expect(JSON.parse(call![1]!.body as string)).toMatchObject({ image: 'data:image/webp;base64,CAM1' });
});

it('avisa cuando la interpretación ya trae porciones ajustadas por calibración', async () => {
  parseResult = {
    items: [{ ...tortilla, grams: 48, ai_grams: 60, calibrated: true }],
    hidden_additions: [],
    question: null,
  };
  await parse();
  expect(await screen.findByText(/Ajustamos algunas porciones/)).toBeTruthy();
});

const lastItem = () => (save.mock.calls as any[]).filter(([e]) => e === 'meal_item').at(-1)[1];

it('un resultado nuevo sin origen se guarda como texto y ningún botón queda marcado', async () => {
  await parse();
  fireEvent.click(screen.getByRole('button', { name: 'Menos' }));
  expect((screen.getByLabelText('Gramos de Tortilla de maíz') as HTMLInputElement).value).toBe('45');
  expect(screen.getByRole('button', { name: 'Menos' }).getAttribute('aria-pressed')).toBe('true');
  parseResult = { items: [tortilla], hidden_additions: [], question: null };
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  await waitFor(() =>
    expect((screen.getByLabelText('Gramos de Tortilla de maíz') as HTMLInputElement).value).toBe('60'),
  );
  expect(screen.getByRole('button', { name: 'Menos' }).getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('button', { name: 'Más' }).getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ grams: 60, grams_source: 'texto' });
});

it('guarda grams_source: contado, ajustado y escrito', async () => {
  parseResult = { items: [{ ...tortilla, grams_source: 'cuenta' }], hidden_additions: [], question: null };
  await parse();
  expect(screen.queryByRole('group', { name: '¿Cuánto fue?' })).toBeNull(); // contado no se ajusta
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem().grams_source).toBe('cuenta');

  save.mockClear();
  cleanup();
  parseResult = { items: [{ ...tortilla, grams_source: 'texto' }], hidden_additions: [], question: null };
  await parse();
  fireEvent.click(screen.getByRole('button', { name: 'Más' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ grams: 75, grams_source: 'ajuste' });

  save.mockClear();
  cleanup();
  await parse();
  fireEvent.input(screen.getByLabelText('Gramos de Tortilla de maíz'), { target: { value: '60' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem().grams_source).toBe('persona');
});

it('editar una comida calibrada muestra rango y conserva el factor', async () => {
  mealDetailResult = {
    id: 'm_edit',
    local_date: '2026-12-08',
    eaten_at: '2026-12-08T14:00:00Z',
    slot: 'comida',
    input_mode: 'text',
    raw_input: 'tortillas',
    photo_key: null,
    cooking_method: null,
    ai_run_id: null,
    items: [
      {
        id: 'mi_1',
        food_id: 'usda_2707823',
        recipe_id: null,
        name_es: 'Tortilla de maíz',
        grams: 120,
        ai_grams: 100,
        ai_confidence: 0.9,
        cal_factor: 1.2,
        grams_source: 'texto',
        nutrients: tortilla.nutrients,
      },
    ],
  };
  render(<NuevaComida editId="m_edit" onDone={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'Editar comida' })).toBeTruthy();
  expect(total()).toMatch(/–/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ id: 'mi_1', cal_factor: 1.2, grams_source: 'texto', grams: 120 });
});

it('una comida de foto vieja sin grams_source carga como foto y se guarda como foto', async () => {
  mealDetailResult = {
    id: 'm_edit',
    local_date: '2026-12-08',
    eaten_at: '2026-12-08T14:00:00Z',
    slot: 'comida',
    input_mode: 'photo',
    raw_input: null,
    photo_key: 'u1/x.webp',
    cooking_method: null,
    ai_run_id: null,
    items: [
      {
        id: 'mi_1',
        food_id: 'usda_2707823',
        recipe_id: null,
        name_es: 'Tortilla de maíz',
        grams: 60,
        ai_grams: 60,
        ai_confidence: 0.9,
        nutrients: tortilla.nutrients,
      },
    ],
  };
  render(<NuevaComida editId="m_edit" onDone={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'Editar comida' })).toBeTruthy();
  expect(total()).toMatch(/90–180 kcal/); // foto: 35 % con confianza alta
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem().grams_source).toBe('foto');
});

it('una receta agregada a mano se guarda como persona', async () => {
  recipesResult = [
    {
      id: 'rec_1',
      name: 'Avena nocturna',
      yield_g: 250,
      per100: {
        kcal: 140,
        protein_g: 8,
        carbs_g: 20,
        fat_g: 3,
        fiber_g: 3,
        sodium_mg: 40,
        potassium_mg: 150,
        magnesium_mg: 30,
        calcium_mg: 90,
        iron_mg: 1,
      },
    },
  ];
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Repetir' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Avena nocturna/ }));
  expect(total()).toMatch(/^350 kcal/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal_item',
      expect.objectContaining({ recipe_id: 'rec_1', grams_source: 'persona' }),
    ),
  );
});

it('una plantilla estimada conserva origen, confianza y factor', async () => {
  await localDb.foods.put({ id: 'usda_2707823', name_es: 'Tortilla de maíz', ...tortilla.nutrients } as any);
  templatesResult = [
    {
      label: 'Tortillas',
      times: 3,
      items: [
        {
          food_id: 'usda_2707823',
          recipe_id: null,
          grams: 60,
          grams_source: 'foto',
          ai_confidence: 0.6,
          cal_factor: 1.1,
        },
      ],
    },
  ];
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Repetir' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Tortillas/ }));
  expect(await screen.findByRole('group', { name: '¿Cuánto fue?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ grams_source: 'foto', ai_confidence: 0.6, cal_factor: 1.1 });
});

const ajustada = (over: Record<string, unknown> = {}) => ({
  id: 'mi_1',
  food_id: 'usda_2707823',
  recipe_id: null,
  name_es: 'Tortilla de maíz',
  grams: 75,
  ai_grams: 100,
  ai_confidence: 0.9,
  cal_factor: null,
  grams_source: 'ajuste',
  nutrients: tortilla.nutrients,
  ...over,
});
const comidaAjustada = (input_mode: string, item: Record<string, unknown>) => ({
  id: 'm_edit',
  local_date: '2026-12-08',
  eaten_at: '2026-12-08T14:00:00Z',
  slot: 'comida',
  input_mode,
  raw_input: 'tortillas',
  photo_key: null,
  cooking_method: null,
  ai_run_id: null,
  items: [item],
});

it('reabrir una comida ajustada: Menos sigue activo y al tocarlo vuelve a la estimación', async () => {
  mealDetailResult = comidaAjustada('text', ajustada());
  render(<NuevaComida editId="m_edit" onDone={vi.fn()} />);
  const menos = await screen.findByRole('button', { name: 'Menos' });
  const grams = screen.getByLabelText('Gramos de Tortilla de maíz') as HTMLInputElement;
  expect(menos.getAttribute('aria-pressed')).toBe('true');
  expect(grams.value).toBe('75');
  fireEvent.click(menos);
  expect(grams.value).toBe('100');
  expect(menos.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ id: 'mi_1', grams: 100, ai_grams: 100, grams_source: 'texto' });
});

it('reabrir y guardar sin tocar nada conserva el ajuste', async () => {
  mealDetailResult = comidaAjustada('text', ajustada());
  render(<NuevaComida editId="m_edit" onDone={vi.fn()} />);
  await screen.findByRole('button', { name: 'Menos' });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ grams: 75, grams_source: 'ajuste' });
});

it('reabrir una foto ajustada usa el factor aprendido y el origen foto', async () => {
  mealDetailResult = comidaAjustada('photo', ajustada({ grams: 150, cal_factor: 1.2 }));
  render(<NuevaComida editId="m_edit" onDone={vi.fn()} />);
  const mas = await screen.findByRole('button', { name: 'Más' });
  expect(mas.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(mas);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastItem()).toMatchObject({ grams: 120, grams_source: 'foto', cal_factor: 1.2 });
});

it('una copia ajustada sin ai_grams se queda como está', async () => {
  mealDetailResult = comidaAjustada('text', ajustada({ ai_grams: null }));
  render(<NuevaComida editId="m_edit" onDone={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'Editar comida' })).toBeTruthy();
  expect(screen.queryByRole('group', { name: '¿Cuánto fue?' })).toBeNull();
});

it('un peso que escribió la persona no ofrece Menos ni Más', async () => {
  parseResult = { items: [{ ...tortilla, grams_source: 'persona' }], hidden_additions: [], question: null };
  await parse('60 g de tortilla');
  expect(screen.queryByRole('group', { name: '¿Cuánto fue?' })).toBeNull();
});

// Aclarar qué platillo es después de una foto
const guisado = {
  ...tortilla,
  name_es: 'Pollo guisado',
  food_id: 'usda_172389',
  food_name: 'Muslo de pollo guisado',
  grams: 220,
  ai_grams: 220,
  confidence: 0.62,
  grams_source: 'foto',
};
const atun = {
  ...tortilla,
  name_es: 'Atún a la mexicana',
  food_id: 'mx_atun_mexicana',
  food_name: 'Atún a la mexicana',
  grams: 210,
  ai_grams: 210,
  confidence: 0.9,
  grams_source: 'foto',
  ref: 0,
};
const PREGUNTA = '¿Es correcto «Pollo guisado»? Si no, escribe qué es.';
const ALGO_MAL = { name: '¿Algo no es correcto?' };
const parseBodies = () =>
  apiJson.mock.calls.filter(([p]) => p === '/api/meals/parse').map(([, init]) => JSON.parse(String(init!.body)));
const fallaParse = (err: unknown) =>
  apiJson.mockImplementationOnce(async () => {
    throw err;
  });

async function elegirFoto() {
  const file = new File(['abc'], 'plato.jpg', { type: 'image/jpeg' });
  fireEvent.change(screen.getByLabelText('Foto de tu comida'), { target: { files: [file] } });
}
async function analizarFoto(result: any, nota = '') {
  parseResult = { hidden_additions: [], question: null, ai_run_id: 'run_1', photo_key: 'u1/abc.webp', ...result };
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  await elegirFoto();
  await screen.findByAltText('Vista previa de la comida');
  if (nota) fireEvent.input(screen.getByLabelText('Nota opcional'), { target: { value: nota } });
  fireEvent.click(screen.getByRole('button', { name: 'Analizar foto' }));
  await screen.findByRole('button', { name: /^(Volver a analizar|Analizar foto)$/ });
  await waitFor(() => expect(parseBodies()).toHaveLength(1));
}
const escribir = (t: string) =>
  fireEvent.input(screen.getByLabelText('Responder aclaración'), { target: { value: t } });
const enviar = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
const nota = () => (screen.getByLabelText('Nota opcional') as HTMLInputElement).value;

it('después de una foto se puede aclarar aunque no haya pregunta', async () => {
  await analizarFoto({ items: [guisado] });
  expect(screen.queryByLabelText('Responder aclaración')).toBeNull();
  fireEvent.click(await screen.findByRole('button', ALGO_MAL));
  expect(screen.getByLabelText('Responder aclaración')).toBeTruthy();
});

it('con texto o al editar una comida guardada no se ofrece aclarar la foto', async () => {
  await parse();
  expect(screen.queryByRole('button', ALGO_MAL)).toBeNull();
  cleanup();
  mealDetailResult = {
    id: 'm_edit',
    local_date: '2026-12-09',
    eaten_at: '2026-12-09T14:00:00Z',
    slot: 'comida',
    input_mode: 'photo',
    raw_input: null,
    photo_key: 'u1/abc.webp',
    cooking_method: null,
    ai_run_id: null,
    items: [
      {
        id: 'i1',
        food_id: 'usda_172389',
        recipe_id: null,
        name_es: 'Muslo de pollo guisado',
        grams: 220,
        ai_grams: 220,
        ai_confidence: 0.6,
        nutrients: tortilla.nutrients,
      },
    ],
  };
  render(<NuevaComida editId="m_edit" />);
  await screen.findByText('Muslo de pollo guisado');
  expect(screen.queryByRole('button', ALGO_MAL)).toBeNull();
});

it('"Está bien" cierra la pregunta de Tali Fitness y nunca bloquea Guardar', async () => {
  await analizarFoto({ items: [guisado], question: PREGUNTA });
  await screen.findByText(PREGUNTA);
  expect((screen.getByRole('button', { name: 'Guardar comida' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Está bien' }));
  expect(screen.queryByText(PREGUNTA)).toBeNull();
});

it('una pregunta de la IA se puede omitir', async () => {
  await analizarFoto({ items: [tortilla], question: '¿Maíz o harina?' });
  await screen.findByText('¿Maíz o harina?');
  expect(screen.queryByRole('button', { name: 'Está bien' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Omitir' }));
  expect(screen.queryByText('¿Maíz o harina?')).toBeNull();
});

it('aclarar cambia el platillo y guarda la foto y lo que la IA propuso primero', async () => {
  await analizarFoto({ items: [guisado], question: PREGUNTA });
  await screen.findByText(PREGUNTA);
  parseResult = { items: [atun], hidden_additions: [], question: null, ai_run_id: 'run_2' };
  escribir('es atún');
  enviar();
  expect(await screen.findByText('Atún a la mexicana')).toBeTruthy();
  expect(screen.queryByText('Pollo guisado')).toBeNull();
  expect(screen.queryByLabelText('Responder aclaración')).toBeNull();
  expect(parseBodies()[1]).toMatchObject({
    image: 'data:image/webp;base64,AAAA',
    text: 'es atún',
    refine: {
      previous_items: [{ ref: 0, name_es: 'Pollo guisado', grams: 220 }],
      correction: 'es atún',
      has_photo: true,
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal',
      expect.objectContaining({ photo_key: 'u1/abc.webp', raw_input: 'es atún' }),
    ),
  );
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal_item',
      expect.objectContaining({
        food_id: 'mx_atun_mexicana',
        grams: 210,
        ai_name: 'Pollo guisado',
        ai_food_id: 'usda_172389',
      }),
    ),
  );
});

it('una aclaración solo de cantidades no reenvía la foto al modelo', async () => {
  await analizarFoto({ items: [guisado], question: PREGUNTA });
  await screen.findByText(PREGUNTA);
  parseResult = {
    items: [{ ...guisado, grams: 110, ai_grams: 110, ref: 0 }],
    hidden_additions: [],
    question: null,
    ai_run_id: 'run_2',
  };
  escribir('la mitad');
  enviar();
  await waitFor(() => expect(parseBodies()).toHaveLength(2));
  expect(parseBodies()[1]).not.toHaveProperty('image');
  expect(parseBodies()[1].refine).toMatchObject({ correction: 'la mitad', has_photo: true });
});

it('lo que la persona agregó sigue en la lista después de aclarar', async () => {
  foodsResult = [barcodeResult.food];
  await analizarFoto({ items: [guisado] });
  await screen.findByText('Pollo guisado');
  fireEvent.click(screen.getByRole('tab', { name: 'Frecuentes' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Yogurt griego natural' }));
  parseResult = { items: [atun], hidden_additions: [], question: null };
  fireEvent.click(screen.getByRole('button', ALGO_MAL));
  escribir('es atún');
  enviar();
  await screen.findByText('Atún a la mexicana');
  expect(screen.getByLabelText('Gramos de Yogurt griego natural')).toBeTruthy();
});

it.each([
  ['error de red', () => fallaParse(new Error('red'))],
  ['límite diario', () => fallaParse(Object.assign(new Error('429'), { status: 429 }))],
  [
    'sin alimentos',
    () => {
      parseResult = { items: [], hidden_additions: [], question: null, error: 'no_entendido' };
    },
  ],
])('una aclaración fallida no cambia nada y se puede reintentar: %s', async (_caso, falla) => {
  await analizarFoto({ items: [guisado], question: PREGUNTA }, 'sin aceite');
  await screen.findByText(PREGUNTA);
  falla();
  escribir('es atún');
  enviar();
  await waitFor(() => expect(parseBodies()).toHaveLength(2));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement).disabled).toBe(false),
  );
  expect(screen.getByText('Pollo guisado')).toBeTruthy();
  expect(screen.getByText(PREGUNTA)).toBeTruthy();
  expect(nota()).toBe('sin aceite');
  expect((screen.getByLabelText('Responder aclaración') as HTMLInputElement).value).toBe('es atún');
  expect(document.querySelector('p.banner[role="status"]')).toBeTruthy();
  parseResult = { items: [atun], hidden_additions: [], question: null };
  enviar();
  await screen.findByText('Atún a la mexicana');
  expect(parseBodies()[2].text).toBe('sin aceite. es atún');
  expect(nota()).toBe('sin aceite. es atún');
});

it.each([
  [
    'elegir otra foto',
    async () => {
      compressMealPhoto.mockResolvedValue('data:image/webp;base64,BBBB');
      await elegirFoto();
    },
  ],
  [
    'quitar la foto',
    async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Quitar foto' }));
    },
  ],
])('%s quita la pregunta y el enlace de la anterior', async (_caso, cambiar) => {
  await analizarFoto({ items: [guisado], question: PREGUNTA });
  await screen.findByText(PREGUNTA);
  await cambiar();
  await waitFor(() => expect(screen.queryByText(PREGUNTA)).toBeNull());
  expect(screen.queryByRole('button', ALGO_MAL)).toBeNull();
});

it('el editor queda deshabilitado mientras llega la aclaración', async () => {
  await analizarFoto({ items: [guisado] });
  fireEvent.click(await screen.findByRole('button', ALGO_MAL));
  let responder!: (v: any) => void;
  apiJson.mockImplementationOnce(
    () =>
      new Promise((ok) => {
        responder = ok;
      }),
  );
  escribir('es atún');
  enviar();
  const editor = () => screen.getByLabelText(/^Gramos de/).closest('fieldset')!;
  await waitFor(() => expect(editor().disabled).toBe(true));
  responder({ items: [atun], hidden_additions: [], question: null });
  await screen.findByText('Atún a la mexicana');
  await waitFor(() => expect(editor().disabled).toBe(false));
});

it('un nombre muy largo de la IA se guarda recortado a 200', async () => {
  await analizarFoto({ items: [{ ...guisado, name_es: 'a'.repeat(300) }] });
  await screen.findByRole('button', ALGO_MAL);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('meal_item', expect.objectContaining({ ai_name: 'a'.repeat(200) })),
  );
});

it('un resultado en cola de una versión anterior se abre, se aclara y se guarda', async () => {
  await enqueuePendingAi({
    id: 'pai_2',
    local_date: '2026-12-09',
    slot: 'comida',
    photo_data_url: 'data:image/webp;base64,COLA',
    photo_mime: 'image/webp',
    status: 'ready',
    result: { items: [tortilla], hidden_additions: [], question: null, photo_key: 'u1/cola.webp' },
  } as any);
  render(<NuevaComida />);
  fireEvent.click(await screen.findByRole('button', { name: 'Revisar y guardar' }));
  expect(await screen.findByText('Tortilla de maíz')).toBeTruthy();
  expect(screen.queryByText(/Calculado con/)).toBeNull();
  expect(screen.getByRole('button', ALGO_MAL)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'meal_item',
      expect.objectContaining({ ai_name: 'Tortilla de maíz', ai_food_id: 'usda_2707823' }),
    ),
  );
});

it('si la foto no dio alimentos, aclarar manda la lista vacía', async () => {
  await analizarFoto({ items: [], error: 'no_entendido', photo_key: undefined });
  parseResult = { items: [{ ...atun, ref: null }], hidden_additions: [], question: null, photo_key: 'u1/segunda.webp' };
  fireEvent.click(await screen.findByRole('button', ALGO_MAL));
  escribir('es atún');
  enviar();
  await screen.findByText('Atún a la mexicana');
  expect(parseBodies()[1].refine).toEqual({ previous_items: [], correction: 'es atún', has_photo: false });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('meal', expect.objectContaining({ photo_key: 'u1/segunda.webp' })),
  );
});

it('si la foto no dio alimentos y se agregó uno a mano, aclarar avisa que falta guardar la foto', async () => {
  foodsResult = [barcodeResult.food];
  await analizarFoto({ items: [], error: 'no_entendido', photo_key: undefined });
  fireEvent.click(screen.getByRole('tab', { name: 'Frecuentes' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Yogurt griego natural' }));
  parseResult = { items: [{ ...atun, ref: null }], hidden_additions: [], question: null, photo_key: 'u1/segunda.webp' };
  fireEvent.click(screen.getByRole('button', ALGO_MAL));
  escribir('es atún');
  enviar();
  await screen.findByText('Atún a la mexicana');
  expect(parseBodies()[1].refine).toMatchObject({
    previous_items: [{ ref: 0, name_es: 'Yogurt griego natural' }],
    has_photo: false,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('meal', expect.objectContaining({ photo_key: 'u1/segunda.webp' })),
  );
});

it('si una aclaración guardó la foto pero no dio alimentos, la siguiente no la vuelve a subir', async () => {
  await analizarFoto({ items: [], error: 'no_entendido', photo_key: undefined });
  parseResult = { items: [], hidden_additions: [], question: null, photo_key: 'u1/segunda.webp' };
  fireEvent.click(await screen.findByRole('button', ALGO_MAL));
  escribir('es atún');
  enviar();
  await waitFor(() => expect(parseBodies()).toHaveLength(2));
  await waitFor(() =>
    expect((screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement).disabled).toBe(false),
  );
  parseResult = { items: [{ ...atun, ref: null }], hidden_additions: [], question: null };
  enviar();
  await screen.findByText('Atún a la mexicana');
  expect(parseBodies()[2].refine.has_photo).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('meal', expect.objectContaining({ photo_key: 'u1/segunda.webp' })),
  );
});

it('la pregunta no tapa el aviso de porciones ajustadas', async () => {
  await analizarFoto({ items: [{ ...guisado, calibrated: true }], question: PREGUNTA });
  expect(await screen.findByText(PREGUNTA)).toBeTruthy();
  expect(screen.getByText(/Ajustamos algunas porciones/)).toBeTruthy();
});

it('quitar el alimento de la pregunta de Tali Fitness la cierra; tocar sus gramos no', async () => {
  await analizarFoto({ items: [guisado, tortilla], question: PREGUNTA });
  await screen.findByText(PREGUNTA);
  fireEvent.input(screen.getByLabelText('Gramos de Pollo guisado'), { target: { value: '200' } });
  expect(screen.getByText(PREGUNTA)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Pollo guisado' }));
  expect(screen.queryByText(PREGUNTA)).toBeNull();
});

it('cambiar el alimento de la pregunta de Tali Fitness la cierra', async () => {
  foodsResult = [barcodeResult.food];
  await analizarFoto({ items: [guisado], question: PREGUNTA });
  await screen.findByText(PREGUNTA);
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar alimento' }));
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  fireEvent.click(await screen.findByRole('button', { name: /Yogurt griego natural/ }));
  expect(screen.queryByText(PREGUNTA)).toBeNull();
});

it('usar una comida repetida quita la pregunta de la foto', async () => {
  templatesResult = [
    { label: 'Lo de siempre', times: 3, items: [{ food_id: 'usda_2707823', recipe_id: null, grams: 60 }] },
  ];
  await analizarFoto({ items: [guisado], question: '¿Maíz o harina?' });
  await screen.findByText('¿Maíz o harina?');
  fireEvent.click(screen.getByRole('tab', { name: 'Repetir' }));
  fireEvent.click(await screen.findByRole('button', { name: /Lo de siempre/ }));
  await waitFor(() => expect(screen.queryByText('Pollo guisado')).toBeNull());
  expect(screen.queryByText('¿Maíz o harina?')).toBeNull();
});

it.each([
  [
    'una comida repetida',
    async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Repetir' }));
      fireEvent.click(await screen.findByRole('button', { name: /Lo de siempre/ }));
      await waitFor(() => expect(screen.queryByText('Pollo guisado')).toBeNull());
    },
  ],
  [
    'un resultado de la cola',
    async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Revisar y guardar' }));
      await screen.findByText('Tortilla de maíz');
    },
  ],
  [
    'otra foto',
    async () => {
      compressMealPhoto.mockResolvedValue('data:image/webp;base64,BBBB');
      await elegirFoto();
      await waitFor(() =>
        expect((screen.getByAltText('Vista previa de la comida') as HTMLImageElement).src).toContain('BBBB'),
      );
    },
  ],
])('una aclaración que llega tarde se ignora si ya se abrió %s', async (_caso, cambiar) => {
  templatesResult = [
    { label: 'Lo de siempre', times: 3, items: [{ food_id: 'usda_2707823', recipe_id: null, grams: 60 }] },
  ];
  await enqueuePendingAi({
    id: 'pai_3',
    local_date: '2026-12-09',
    slot: 'comida',
    text: '2 tortillas',
    status: 'ready',
    result: { items: [tortilla], hidden_additions: [], question: null },
  } as any);
  await analizarFoto({ items: [guisado] });
  fireEvent.click(await screen.findByRole('button', ALGO_MAL));
  let responder!: (v: any) => void;
  apiJson.mockImplementationOnce(
    () =>
      new Promise((ok) => {
        responder = ok;
      }),
  );
  escribir('es atún');
  enviar();
  await waitFor(() => expect(parseBodies()).toHaveLength(2));
  await cambiar();
  responder({ items: [atun], hidden_additions: [], question: null });
  await waitFor(() => expect(document.querySelector<HTMLFieldSetElement>('.items-fields')!.disabled).toBe(false));
  expect(screen.queryByText('Atún a la mexicana')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  expect(nota()).toBe('');
});

it('al editar una comida, la pregunta sobre una foto nueva sí se muestra', async () => {
  mealDetailResult = {
    id: 'm_edit',
    local_date: '2026-12-09',
    eaten_at: '2026-12-09T14:00:00Z',
    slot: 'comida',
    input_mode: 'manual',
    raw_input: null,
    photo_key: null,
    cooking_method: null,
    ai_run_id: null,
    items: [
      {
        id: 'i1',
        food_id: 'usda_172389',
        recipe_id: null,
        name_es: 'Muslo de pollo guisado',
        grams: 220,
        ai_grams: null,
        ai_confidence: null,
        nutrients: tortilla.nutrients,
      },
    ],
  };
  parseResult = { items: [tortilla], hidden_additions: [], question: '¿Maíz o harina?' };
  render(<NuevaComida editId="m_edit" />);
  await screen.findByText('Muslo de pollo guisado');
  fireEvent.click(screen.getByRole('tab', { name: 'Foto' }));
  await elegirFoto();
  await screen.findByAltText('Vista previa de la comida');
  fireEvent.click(screen.getByRole('button', { name: 'Analizar foto' }));
  expect(await screen.findByText('¿Maíz o harina?')).toBeTruthy();
});

it('?captura=foto abre la cámara una sola vez y conserva la fecha', async () => {
  history.replaceState({ previo: 1 }, '', '/comida/nueva?captura=foto&date=2026-12-01');
  const first = render(<NuevaComida />);
  expect(screen.getByTestId('camara').getAttribute('data-mode')).toBe('photo');
  expect(location.search).toBe('?date=2026-12-01');
  expect(history.state).toEqual({ previo: 1 });
  fireEvent.click(screen.getByText('mock-cerrar'));
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Foto');
  first.unmount();
  // Recargar: el parámetro ya se consumió.
  render(<NuevaComida />);
  expect(screen.queryByTestId('camara')).toBeNull();
  history.replaceState(null, '', '/');
});

it('?captura=voz deja listo el campo de texto y no graba solo', async () => {
  history.replaceState(null, '', '/comida/nueva?captura=voz');
  render(<NuevaComida />);
  await waitFor(() =>
    expect(document.activeElement?.closest('form')?.contains(screen.getByLabelText('¿Qué comiste?'))).toBe(true),
  );
  expect(screen.queryByText('Detener')).toBeNull();
  expect(location.search).toBe('');
  history.replaceState(null, '', '/');
});

it('con alimentos en la lista, una foto nueva no se analiza sola (los reemplazaría)', async () => {
  await analizarFoto({ items: [guisado] });
  fireEvent.click(screen.getByRole('button', { name: 'Tomar foto' }));
  fireEvent.click(screen.getByText('mock-foto'));
  expect(await screen.findByRole('button', { name: 'Analizar foto' })).toBeTruthy();
  expect(parseBodies()).toHaveLength(1);
});

it('la foto compartida desde otra app se abre y se analiza al entrar, una sola vez', async () => {
  parseResult = { items: [tortilla], hidden_additions: [], question: null, ai_run_id: 'run_3', photo_key: 'u1/s.webp' };
  handOffMealPhoto('data:image/webp;base64,SHARED');
  const first = render(<NuevaComida />);
  expect(await screen.findByText('Tortilla de maíz')).toBeTruthy();
  expect(parseBodies().at(-1)).toMatchObject({ image: 'data:image/webp;base64,SHARED' });
  first.unmount();
  render(<NuevaComida />);
  expect(screen.queryByAltText('Vista previa de la comida')).toBeNull();
});

it('guardar termina aunque la sincronización nunca responda', async () => {
  const { syncNow } = await import('../../src/web/db/sync');
  vi.mocked(syncNow).mockImplementationOnce(() => new Promise(() => {}));
  const onDone = vi.fn();
  render(<NuevaComida onDone={onDone} />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: 'tortillas' } });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(localStorage.getItem('brazada.meal_draft')).toBeNull();
});

it('lo escrito sigue ahí al salir y volver', () => {
  const first = render(<NuevaComida />);
  fireEvent.input(screen.getByLabelText('¿Qué comiste?'), { target: { value: 'dos quesadillas' } });
  first.unmount();
  render(<NuevaComida />);
  expect((screen.getByLabelText('¿Qué comiste?') as HTMLTextAreaElement).value).toBe('dos quesadillas');
});

it('al agregar desde Buscar avisa qué se agregó y cuántas veces va', async () => {
  foodsResult = [{ id: 'f1', name_es: 'Huevo cocido', kcal: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6 }];
  render(<NuevaComida />);
  fireEvent.click(screen.getByRole('tab', { name: 'Buscar' }));
  fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'huevo' } });
  const hit = await screen.findByRole('button', { name: /^Huevo cocido/ });
  fireEvent.click(hit);
  expect(await screen.findByText('Agregado: Huevo cocido')).toBeTruthy();
  fireEvent.click(hit);
  expect(await screen.findByText('Agregado: Huevo cocido (2 en esta comida)')).toBeTruthy();
});
