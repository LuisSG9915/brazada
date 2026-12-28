import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({})) }));

import { WeightForm, WEIGHT_REMOVED_EVENT } from '../../src/web/components/WeightForm';
import { localDb, save } from '../../src/web/db/local';

const DAY = '2026-12-14';
const live = async () =>
  ((await localDb.table('body_metric').toArray()) as any[]).filter((r) => !r.deleted_at).map((r) => r.weight_kg);
const type = (v: string) => fireEvent.input(document.querySelector('input')!, { target: { value: v } });

beforeEach(async () => {
  await localDb.table('body_metric').clear();
  await localDb.outbox.clear();
});

it('un cambio de más de 5 % se confirma antes de guardar', async () => {
  await save('body_metric', { id: 'a', local_date: '2026-12-10', weight_kg: 78, source: 'manual' });
  render(<WeightForm id="w" date="2026-12-14" />);
  await new Promise((r) => setTimeout(r, 20));
  type('87');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
  expect(await screen.findByText(/Tu último peso fue 78/)).toBeTruthy();
  expect(await live()).toEqual([78]);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
  await waitFor(async () => expect((await live()).sort()).toEqual([78, 87]));
});

it('borra los pesos de ese día y avisa a Progreso', async () => {
  for (const [id, kg] of [
    ['a', 78],
    ['b', 87],
  ] as const)
    await save('body_metric', { id, local_date: DAY, weight_kg: kg, source: 'manual' });
  await save('body_metric', { id: 'c', local_date: '2026-12-10', weight_kg: 79, source: 'manual' });
  const removed = vi.fn();
  window.addEventListener(WEIGHT_REMOVED_EVENT, removed);
  render(<WeightForm id="w" date={DAY} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Borrar este peso' }));
  expect(await screen.findByText('Peso borrado')).toBeTruthy();
  expect(await live()).toEqual([79]);
  expect(removed).toHaveBeenCalledTimes(1);
  window.removeEventListener(WEIGHT_REMOVED_EVENT, removed);
});

it('no borra una fila que también trae cintura', async () => {
  await save('body_metric', { id: 'a', local_date: DAY, weight_kg: 78, waist_cm: 90, source: 'manual' });
  render(<WeightForm id="w" date={DAY} />);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole('button', { name: 'Borrar este peso' })).toBeNull();
});
