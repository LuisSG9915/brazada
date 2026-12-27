import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import { ItemEditor, fromFood, fromRecipe, type EditItem } from '../../src/web/components/ItemEditor';
import type { FoodLite } from '../../src/web/components/FoodSearch';
import { parsePortions } from '../../src/shared/foods-api';

vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(async () => []), apiFetch: vi.fn() }));

const base: EditItem = {
  key: 'k1',
  name_es: 'Galleta',
  food_id: 'f1',
  grams: 10,
  base_grams: 10,
  ai_grams: null,
  ai_confidence: null,
  per100: { kcal: 400, protein_g: 5 },
};

function setup(item: EditItem) {
  let items = [item];
  const onChange = vi.fn((n: EditItem[]) => {
    items = n;
    view.rerender(<ItemEditor items={items} onChange={onChange} />);
  });
  const view = render(<ItemEditor items={items} onChange={onChange} />);
  return { onChange, get: () => items[0] };
}

it('muestra botones por porción y fija los gramos', () => {
  const s = setup({ ...base, portion_g: 10, portion_label: '1 pieza', portion_source: 'off' });
  for (const t of ['½ pieza', '1 pieza', '2 piezas', '3 piezas'])
    expect(screen.getByRole('button', { name: t })).toBeTruthy();
  expect(screen.getByText('10 g c/u')).toBeTruthy();
  expect(screen.queryByText('×1.5')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '2 piezas' }));
  expect(s.get().grams).toBe(20);
  expect((screen.getByLabelText('Gramos de Galleta') as HTMLInputElement).value).toBe('20');
});

it('marca con ≈ cuando la porción la estimó la IA', () => {
  setup({ ...base, portion_g: 10, portion_label: '1 pieza', portion_source: 'ia' });
  expect(screen.getByText('≈ 10 g c/u')).toBeTruthy();
});

it('el campo de gramos sigue editable', () => {
  const s = setup({ ...base, portion_g: 10, portion_label: '1 pieza', portion_source: 'off' });
  fireEvent.input(screen.getByLabelText('Gramos de Galleta'), { target: { value: '25' } });
  expect(s.get().grams).toBe(25);
});

it('sin porción conserva ×0.5 ×1 ×1.5', () => {
  setup(base);
  for (const t of ['×0.5', '×1', '×1.5']) expect(screen.getByText(t)).toBeTruthy();
  expect(screen.queryByText(/c\/u/)).toBeNull();
});

it('con portions aparecen botones extra que fijan sus gramos', () => {
  const s = setup({
    ...base,
    portion_g: 15,
    portion_label: '1 plato',
    portion_source: 'usuario',
    portions: [
      { label: '1 cucharada', grams: 12 },
      { label: '1/2 taza', grams: 80 },
    ],
  });
  for (const t of ['½ plato', '1 plato', '2 platos', '3 platos', '1 cucharada de Galleta', '1/2 taza de Galleta'])
    expect(screen.getByRole('button', { name: t })).toBeTruthy();
  expect(screen.getByText('1 cucharada')).toBeTruthy(); // el texto visible no cambia
  fireEvent.click(screen.getByRole('button', { name: '1 cucharada de Galleta' }));
  expect(s.get().grams).toBe(12);
  expect((screen.getByLabelText('Gramos de Galleta') as HTMLInputElement).value).toBe('12');
});

it('portions con JSON inválido o ausente no rompe: fromFood tolera alimentos viejos del teléfono', () => {
  expect(parsePortions(undefined)).toEqual([]);
  expect(parsePortions(null)).toEqual([]);
  expect(parsePortions('{no json')).toEqual([]);
  expect(parsePortions('[{"label":"1 taza","grams":80},{"label":"x","grams":-1}]')).toEqual([
    { label: '1 taza', grams: 80 },
  ]);
  const viejo = {
    id: 'f',
    name_es: 'Viejo',
    kcal: 1,
    protein_g: 1,
    carbs_g: 1,
    fat_g: 1,
    default_portion_g: 10,
    portion_label: '1 pieza',
  } as FoodLite;
  expect(fromFood(viejo).portions).toEqual([]);
  const nuevo = { ...viejo, portions: '[{"label":"1 taza","grams":80}]' } as FoodLite;
  expect(fromFood(nuevo).portions).toEqual([{ label: '1 taza', grams: 80 }]);
});

it('cambiar de alimento reemplaza los botones de porción y no toca los gramos', async () => {
  vi.resetModules();
  const pozole = {
    id: 'p',
    name_es: 'Pozole',
    kcal: 80,
    protein_g: 6,
    carbs_g: 9,
    fat_g: 2,
    default_portion_g: 370,
    portion_label: '1 plato',
    portion_source: 'ia',
    portions: '[{"label":"1 plato grande","grams":500}]',
  } as FoodLite;
  const search = await import('../../src/web/components/FoodSearch');
  vi.spyOn(search, 'FoodSearch').mockImplementation(({ onPick }: any) => (
    <button type="button" onClick={() => onPick(pozole)}>
      elegir pozole
    </button>
  ));
  const { ItemEditor: Editor } = await import('../../src/web/components/ItemEditor');
  let items: EditItem[] = [
    {
      ...base,
      name_es: 'Tortilla de maíz',
      grams: 45,
      portion_g: 30,
      portion_label: '1 tortilla',
      portion_source: 'off',
      portions: [{ label: '1 paquete', grams: 300 }],
    },
  ];
  const onChange = vi.fn((n: EditItem[]) => {
    items = n;
    view.rerender(<Editor items={items} onChange={onChange} />);
  });
  const view = render(<Editor items={items} onChange={onChange} />);
  expect(screen.getByRole('button', { name: '1 paquete de Tortilla de maíz' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar alimento' }));
  fireEvent.click(screen.getByRole('button', { name: 'elegir pozole' }));
  expect(screen.queryByRole('button', { name: /1 paquete/ })).toBeNull();
  expect(screen.queryByRole('button', { name: '2 tortillas' })).toBeNull();
  for (const t of ['½ plato', '1 plato', '2 platos', '1 plato grande de Pozole'])
    expect(screen.getByRole('button', { name: t })).toBeTruthy();
  expect(screen.getByText('≈ 370 g c/u')).toBeTruthy();
  expect(items[0].grams).toBe(45);
});

// Rango y ajuste de un toque
const est: EditItem = {
  ...base,
  name_es: 'Arroz',
  grams: 100,
  base_grams: 100,
  ai_confidence: 0.9,
  grams_source: 'texto',
  base_source: 'texto',
  per100: { kcal: 400, protein_g: 5 },
};
const itemLabel = () => document.querySelector('.item-row .num')!.textContent!;
const totalText = () => document.querySelector('.total')!.textContent!;
const EXPLICA = 'Es un rango porque la porción es estimada. Ajusta los gramos y se cierra.';

it('alimento estimado muestra rango y al fijar la porción se cierra', () => {
  const s = setup(est);
  expect(itemLabel()).toMatch(/^300–500 kcal/);
  expect(totalText()).toMatch(/^300–500 kcal/);
  expect(screen.getByText(EXPLICA)).toBeTruthy();
  fireEvent.click(screen.getByText('×1'));
  expect(s.get().grams_source).toBe('persona');
  expect(itemLabel()).toMatch(/^400 kcal/);
  expect(totalText()).toMatch(/^400 kcal/);
  expect(screen.queryByText(EXPLICA)).toBeNull();
});

it('escribir gramos fija el origen en persona aunque no cambien', () => {
  const s = setup(est);
  fireEvent.input(screen.getByLabelText('Gramos de Arroz'), { target: { value: '100' } });
  expect(s.get().grams_source).toBe('persona');
});

it('Menos y Más ajustan desde base_grams y se deducen de los alimentos', () => {
  const s = setup(est);
  const menos = () => screen.getByRole('button', { name: 'Menos' });
  const mas = () => screen.getByRole('button', { name: 'Más' });
  expect(screen.getByRole('group', { name: '¿Cuánto fue?' })).toBeTruthy();
  expect(menos().getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(menos());
  expect(s.get()).toMatchObject({ grams: 75, grams_source: 'ajuste', base_grams: 100, base_source: 'texto' });
  expect(menos().getAttribute('aria-pressed')).toBe('true'); // los botones siguen visibles
  expect((screen.getByLabelText('Gramos de Arroz') as HTMLInputElement).value).toBe('75');
  fireEvent.click(menos());
  expect(s.get()).toMatchObject({ grams: 100, grams_source: 'texto' });
  expect(menos().getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(menos());
  fireEvent.click(mas());
  expect(s.get().grams).toBe(125);
  expect(mas().getAttribute('aria-pressed')).toBe('true');
  expect(menos().getAttribute('aria-pressed')).toBe('false');
});

it('Menos no deja un borrador viejo en el campo de gramos', () => {
  setup(est);
  const input = screen.getByLabelText('Gramos de Arroz') as HTMLInputElement;
  fireEvent.input(input, { target: { value: '' } }); // borrador vacío: aún no fija nada
  fireEvent.click(screen.getByRole('button', { name: 'Menos' }));
  expect(input.value).toBe('75');
});

it('Menos y Más no tocan un alimento que la persona escribió', () => {
  const s = setup({ ...est, grams_source: 'persona' });
  expect(screen.queryByRole('group', { name: '¿Cuánto fue?' })).toBeNull();
  expect(s.get().grams).toBe(100);
});

it('sin alimentos estimados no existe ¿Cuánto fue?', () => {
  setup({ ...base, grams_source: 'persona', base_source: 'persona' });
  expect(screen.queryByText('¿Cuánto fue?')).toBeNull();
});

it('cambiar de alimento conserva el origen estimado', async () => {
  vi.resetModules();
  const pozole = { id: 'p', name_es: 'Pozole', kcal: 80, protein_g: 6, carbs_g: 9, fat_g: 2 } as FoodLite;
  const search = await import('../../src/web/components/FoodSearch');
  vi.spyOn(search, 'FoodSearch').mockImplementation(({ onPick }: any) => (
    <button type="button" onClick={() => onPick(pozole)}>
      elegir pozole
    </button>
  ));
  const { ItemEditor: Editor } = await import('../../src/web/components/ItemEditor');
  let items: EditItem[] = [{ ...est }];
  const onChange = vi.fn((n: EditItem[]) => {
    items = n;
    view.rerender(<Editor items={items} onChange={onChange} />);
  });
  const view = render(<Editor items={items} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar alimento' }));
  fireEvent.click(screen.getByRole('button', { name: 'elegir pozole' }));
  expect(items[0]).toMatchObject({ grams: 100, grams_source: 'texto', base_source: 'texto', base_grams: 100 });
});

it('un alimento sin nutrientes no rompe el total ni el rango', () => {
  setup({ ...est, per100: null });
  expect(totalText()).toMatch(/^0 kcal/);
  expect(screen.queryByText(EXPLICA)).toBeNull();
});

const guisado: EditItem = {
  ...est,
  name_es: 'Pollo guisado',
  food_name: 'Muslo de pollo guisado',
  ai_name: 'Pollo guisado',
  ai_food_id: 'usda_172389',
};

it('muestra con qué alimento se calculó solo si es otro nombre', () => {
  setup(guisado);
  expect(screen.getByText('Calculado con: Muslo de pollo guisado')).toBeTruthy();
});

it.each([
  ['solo cambian acentos', 'POLLO GUISADO'],
  ['no se sabe', undefined],
])('no muestra "Calculado con" si %s', (_caso, food_name) => {
  setup({ ...guisado, food_name });
  expect(screen.queryByText(/Calculado con/)).toBeNull();
});

it('elegir otro alimento lo marca como elegido y conserva lo que propuso la IA', async () => {
  vi.resetModules();
  const search = await import('../../src/web/components/FoodSearch');
  vi.spyOn(search, 'FoodSearch').mockImplementation(({ onPick }: any) => (
    <button
      type="button"
      onClick={() =>
        onPick({ id: 'mx_atun_mexicana', name_es: 'Atún a la mexicana', kcal: 93, protein_g: 11, carbs_g: 2, fat_g: 4 })
      }
    >
      elegir atún
    </button>
  ));
  const { ItemEditor: Editor } = await import('../../src/web/components/ItemEditor');
  let items: EditItem[] = [guisado];
  const onChange = vi.fn((n: EditItem[]) => {
    items = n;
    view.rerender(<Editor items={items} onChange={onChange} />);
  });
  const view = render(<Editor items={items} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar alimento' }));
  fireEvent.click(screen.getByRole('button', { name: 'elegir atún' }));
  expect(items[0]).toMatchObject({
    food_id: 'mx_atun_mexicana',
    food_picked: true,
    ai_name: 'Pollo guisado',
    ai_food_id: 'usda_172389',
  });
  expect(screen.queryByText(/Calculado con/)).toBeNull();
});

it('recuerda que la persona tocó los gramos; deshacer Menos lo olvida', () => {
  const s = setup(est);
  fireEvent.click(screen.getByRole('button', { name: 'Menos' }));
  expect(s.get().grams_touched).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Menos' }));
  expect(s.get().grams_touched).toBe(false);
  fireEvent.input(screen.getByLabelText('Gramos de Arroz'), { target: { value: '90' } });
  expect(s.get().grams_touched).toBe(true);
});

it('lo que la persona agrega cuenta como elegido y con gramos suyos', () => {
  const f = { id: 'p', name_es: 'Pozole', kcal: 80, protein_g: 6, carbs_g: 9, fat_g: 2 } as FoodLite;
  expect(fromFood(f)).toMatchObject({ food_picked: true, grams_touched: true });
  expect(fromRecipe({ id: 'r', name: 'Salsa', yield_g: 100, per100: {} as any })).toMatchObject({
    food_picked: true,
    grams_touched: true,
  });
});

it('disabled bloquea campos y botones', () => {
  render(<ItemEditor items={[est]} onChange={vi.fn()} disabled />);
  for (const el of [
    screen.getByLabelText('Gramos de Arroz'),
    screen.getByRole('button', { name: 'Cambiar alimento' }),
    screen.getByRole('button', { name: 'Menos' }),
  ]) {
    expect(el.closest('fieldset')!.disabled).toBe(true);
  }
});
