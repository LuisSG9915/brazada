import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import { ItemEditor, fromFood, type EditItem } from '../../src/web/components/ItemEditor';
import type { FoodLite } from '../../src/web/components/FoodSearch';
import { parsePortions } from '../../src/shared/foods-api';

vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(async () => []), apiFetch: vi.fn() }));

const base: EditItem = {
  key: 'k1', name_es: 'Galleta', food_id: 'f1', grams: 10, base_grams: 10, ai_grams: null, ai_confidence: null,
  per100: { kcal: 400, protein_g: 5 },
};

function setup(item: EditItem) {
  let items = [item];
  const onChange = vi.fn((n: EditItem[]) => { items = n; view.rerender(<ItemEditor items={items} onChange={onChange} />); });
  const view = render(<ItemEditor items={items} onChange={onChange} />);
  return { onChange, get: () => items[0] };
}

it('muestra botones por porción y fija los gramos', () => {
  const s = setup({ ...base, portion_g: 10, portion_label: '1 pieza', portion_source: 'off' });
  for (const t of ['½ pieza', '1 pieza', '2 piezas', '3 piezas']) expect(screen.getByRole('button', { name: t })).toBeTruthy();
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
    ...base, portion_g: 15, portion_label: '1 plato', portion_source: 'usuario',
    portions: [{ label: '1 cucharada', grams: 12 }, { label: '1/2 taza', grams: 80 }],
  });
  for (const t of ['½ plato', '1 plato', '2 platos', '3 platos', '1 cucharada de Galleta', '1/2 taza de Galleta']) expect(screen.getByRole('button', { name: t })).toBeTruthy();
  expect(screen.getByText('1 cucharada')).toBeTruthy(); // el texto visible no cambia
  fireEvent.click(screen.getByRole('button', { name: '1 cucharada de Galleta' }));
  expect(s.get().grams).toBe(12);
  expect((screen.getByLabelText('Gramos de Galleta') as HTMLInputElement).value).toBe('12');
});

it('portions con JSON inválido o ausente no rompe: fromFood tolera alimentos viejos del teléfono', () => {
  expect(parsePortions(undefined)).toEqual([]);
  expect(parsePortions(null)).toEqual([]);
  expect(parsePortions('{no json')).toEqual([]);
  expect(parsePortions('[{"label":"1 taza","grams":80},{"label":"x","grams":-1}]')).toEqual([{ label: '1 taza', grams: 80 }]);
  const viejo = { id: 'f', name_es: 'Viejo', kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1, default_portion_g: 10, portion_label: '1 pieza' } as FoodLite;
  expect(fromFood(viejo).portions).toEqual([]);
  const nuevo = { ...viejo, portions: '[{"label":"1 taza","grams":80}]' } as FoodLite;
  expect(fromFood(nuevo).portions).toEqual([{ label: '1 taza', grams: 80 }]);
});

it('cambiar de alimento reemplaza los botones de porción y no toca los gramos', async () => {
  vi.resetModules();
  const pozole = { id: 'p', name_es: 'Pozole', kcal: 80, protein_g: 6, carbs_g: 9, fat_g: 2, default_portion_g: 370, portion_label: '1 plato', portion_source: 'ia', portions: '[{"label":"1 plato grande","grams":500}]' } as FoodLite;
  const search = await import('../../src/web/components/FoodSearch');
  vi.spyOn(search, 'FoodSearch').mockImplementation(({ onPick }: any) => (
    <button type="button" onClick={() => onPick(pozole)}>elegir pozole</button>
  ));
  const { ItemEditor: Editor } = await import('../../src/web/components/ItemEditor');
  let items: EditItem[] = [{ ...base, name_es: 'Tortilla de maíz', grams: 45, portion_g: 30, portion_label: '1 tortilla', portion_source: 'off', portions: [{ label: '1 paquete', grams: 300 }] }];
  const onChange = vi.fn((n: EditItem[]) => { items = n; view.rerender(<Editor items={items} onChange={onChange} />); });
  const view = render(<Editor items={items} onChange={onChange} />);
  expect(screen.getByRole('button', { name: '1 paquete de Tortilla de maíz' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar alimento' }));
  fireEvent.click(screen.getByRole('button', { name: 'elegir pozole' }));
  expect(screen.queryByRole('button', { name: /1 paquete/ })).toBeNull();
  expect(screen.queryByRole('button', { name: '2 tortillas' })).toBeNull();
  for (const t of ['½ plato', '1 plato', '2 platos', '1 plato grande de Pozole']) expect(screen.getByRole('button', { name: t })).toBeTruthy();
  expect(screen.getByText('≈ 370 g c/u')).toBeTruthy();
  expect(items[0].grams).toBe(45);
});
