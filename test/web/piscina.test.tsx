import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => save(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { ReproductorPiscina } from '../../src/web/screens/ReproductorPiscina';

const draft: any = {
  date: '2026-12-13',
  workout: {
    kind: 'swim',
    title: 'Series',
    template_id: 't',
    swim_blocks: [
      {
        block: 'calentamiento',
        reps: 1,
        distance_m: 200,
        stroke: 'libre',
        rest_s: 20,
        send_off_s: null,
        equipment: [],
      },
      {
        block: 'principal',
        reps: 4,
        distance_m: 100,
        stroke: 'crol',
        rest_s: null,
        send_off_s: 120,
        equipment: ['paletas'],
      },
    ],
  },
};

beforeEach(() => {
  save.mockClear();
  sessionStorage.clear();
});
afterEach(cleanup);

it('marca bloques y guarda el entreno con sus series', async () => {
  const onDone = vi.fn();
  render(<ReproductorPiscina draft={draft} onDone={onDone} />);
  expect(screen.getByText('1 × 200 libre')).toBeTruthy();
  fireEvent.click(screen.getByText('Bloque listo ✓'));
  await waitFor(() => expect(screen.getByRole('timer').textContent).toBe('2:00'));
  fireEvent.click(screen.getByText('Bloque listo ✓'));
  fireEvent.click(screen.getByRole('button', { name: 'Hice las 4' }));
  await waitFor(() => screen.getByText('Entreno terminado'));
  fireEvent.input(screen.getByRole('spinbutton'), { target: { value: '30' } });
  fireEvent.click(screen.getAllByRole('radio')[2] ?? screen.getByText(/Moderado/i));
  fireEvent.click(screen.getByText('Guardar entreno'));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save.mock.calls[0]).toMatchObject(['workout', { kind: 'swim', distance_m: 600, stroke: 'crol' }]);
  expect(save.mock.calls.filter((c) => c[0] === 'swim_set')).toHaveLength(2);
});
