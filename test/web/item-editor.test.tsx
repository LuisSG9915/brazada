import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import { ItemEditor, type EditItem } from '../../src/web/components/ItemEditor';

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
