import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({
  syncNow: vi.fn(async () => {
    throw new Error('sin red');
  }),
}));

import { localDb } from '../../src/web/db/local';
import { DayCompleteToggle } from '../../src/web/components/DayCompleteToggle';

const D = '2026-12-09';
beforeEach(async () => {
  await localDb.table('day_status').clear();
  await localDb.outbox.clear();
});

it('sin conexión guarda la marca, la encola y se puede deshacer', async () => {
  render(<DayCompleteToggle date={D} />);
  fireEvent.click(screen.getByRole('button', { name: /Ya registré todo/ }));
  const undo = await screen.findByRole('button', { name: /Día completo/, pressed: true });
  expect(await localDb.table('day_status').get(`dia_${D}`)).toMatchObject({ local_date: D });
  await vi.waitFor(() => expect((undo as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(undo);
  await screen.findByRole('button', { name: /Ya registré todo/, pressed: false });
  expect((await localDb.outbox.toArray()).map((m) => [m.entity, m.op])).toEqual([
    ['day_status', 'upsert'],
    ['day_status', 'delete'],
  ]);
});

it('un día sin comidas no se puede marcar', () => {
  render(<DayCompleteToggle date={D} disabled />);
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
});
