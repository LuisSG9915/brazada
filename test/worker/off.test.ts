import { it, expect, vi, afterEach } from 'vitest';
import { fetchOffProduct, type Fetcher } from '../../src/worker/foods/off';

const CODE = '7501000111206';
const URL_OFF = `https://world.openfoodfacts.org/api/v2/product/${CODE}.json?fields=product_name,product_name_es,brands,nutriments,serving_quantity,serving_size`;

const nutr = {
  'energy-kcal_100g': 410,
  proteins_100g: 12,
  carbohydrates_100g: 72,
  fat_100g: 7.5,
  fiber_100g: 4,
  sodium_100g: 0.52,
};
const product = (p: Record<string, unknown>) => ({
  status: 1,
  product: {
    product_name_es: 'Pan tostado clásico',
    brands: 'Bimbo, Grupo Bimbo',
    serving_quantity: 10,
    serving_size: '1 pieza (10 g)',
    nutriments: nutr,
    ...p,
  },
});
const json = (body: unknown, status = 200): Fetcher =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => {
  vi.useRealTimers();
});

it('producto completo → complete con valores por 100 g, marca, sodio en mg y porción', async () => {
  const r = await fetchOffProduct(CODE, json(product({})));
  expect(r.kind).toBe('complete');
  if (r.kind !== 'complete') return;
  expect(r.food).toMatchObject({
    name_es: 'Pan tostado clásico',
    brand: 'Bimbo',
    barcode: CODE,
    kcal: 410,
    protein_g: 12,
    carbs_g: 72,
    fat_g: 7.5,
    fiber_g: 4,
    sodium_mg: 520,
    default_portion_g: 10,
    portion_label: '1 pieza (10 g)',
    portion_source: 'off',
  });
  expect(r.food.aliases).toContain('bimbo');
});

it('sin product_name_es usa product_name', async () => {
  const r = await fetchOffProduct(CODE, json(product({ product_name_es: undefined, product_name: 'Toasted bread' })));
  expect(r.kind === 'complete' && r.food.name_es).toBe('Toasted bread');
});

it('sin porción → portion_source null', async () => {
  const r = await fetchOffProduct(CODE, json(product({ serving_quantity: undefined, serving_size: undefined })));
  expect(r.kind === 'complete' && r.food.portion_source).toBe(null);
});

it('falta grasa → partial con lo demás', async () => {
  const { fat_100g: _, ...sinGrasa } = nutr;
  const r = await fetchOffProduct(CODE, json(product({ nutriments: sinGrasa })));
  expect(r).toMatchObject({
    kind: 'partial',
    draft: { name_es: 'Pan tostado clásico', brand: 'Bimbo', barcode: CODE, kcal: 410 },
  });
  expect(r.kind === 'partial' && 'fat_g' in r.draft).toBe(false);
});

it('valores imposibles (kcal 1200) → partial', async () => {
  const r = await fetchOffProduct(CODE, json(product({ nutriments: { ...nutr, 'energy-kcal_100g': 1200 } })));
  expect(r.kind).toBe('partial');
});

it('status 0, HTTP 404 o fetcher que lanza → missing', async () => {
  expect((await fetchOffProduct(CODE, json({ status: 0 }))).kind).toBe('missing');
  expect((await fetchOffProduct(CODE, json({}, 404))).kind).toBe('missing');
  expect(
    (
      await fetchOffProduct(
        CODE,
        vi.fn(async () => {
          throw new Error('red');
        }),
      )
    ).kind,
  ).toBe('missing');
});

it('timeout → missing a los 4 s', async () => {
  vi.useFakeTimers();
  const hang: Fetcher = (_u, init) =>
    new Promise((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new Error('abort')));
    });
  const p = fetchOffProduct(CODE, hang);
  await vi.advanceTimersByTimeAsync(4000);
  expect((await p).kind).toBe('missing');
});

it('pide la URL exacta con User-Agent genérico', async () => {
  const f = json(product({}));
  await fetchOffProduct(CODE, f);
  const [url, init] = (f as any).mock.calls[0];
  expect(url).toBe(URL_OFF);
  expect(new Headers(init.headers).get('user-agent')).toBe('Brazada/1.0');
});

it('nombre de 100 caracteres → complete con nombre de 80', async () => {
  const r = await fetchOffProduct(CODE, json(product({ product_name_es: 'a'.repeat(100) })));
  expect(r.kind).toBe('complete');
  if (r.kind === 'complete') expect(r.food.name_es).toHaveLength(80);
});

it('marca de 70 caracteres → complete con marca de 60', async () => {
  const r = await fetchOffProduct(CODE, json(product({ brands: 'b'.repeat(70) })));
  expect(r.kind).toBe('complete');
  if (r.kind === 'complete') expect(r.food.brand).toHaveLength(60);
});

it('serving_size de 50 caracteres → complete sin portion_label pero con default_portion_g', async () => {
  const r = await fetchOffProduct(CODE, json(product({ serving_size: 'c'.repeat(50) })));
  expect(r.kind).toBe('complete');
  if (r.kind === 'complete') {
    expect(r.food.portion_label).toBeFalsy();
    expect(r.food.default_portion_g).toBe(10);
  }
});
