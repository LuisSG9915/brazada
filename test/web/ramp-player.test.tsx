import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => save(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const step = (id: string, name: string, sets: number, weight_kg: number) => ({
  exercise_id: id,
  name,
  images: [],
  sets,
  reps: 10,
  rir: 2,
  rest_s: 45,
  weight_kg,
});
const draft = {
  date: '2026-12-10',
  suggestionId: 's',
  workout: {
    kind: 'gym',
    activity: 'gimnasio',
    template_id: 't',
    title: 'Fuerza',
    focus: 'x',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [
      step('ex_press_banca', 'Press de banca', 2, 60),
      step('ex_press_militar', 'Press militar', 1, 40),
      step('ex_prensa', 'Prensa', 1, 90),
    ],
  },
};
const start = async () => {
  const v = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Press de banca' });
  return v;
};
const card = () => screen.queryByRole('group', { name: /Antes, aproximación/ });
const chips = () =>
  within(card()!)
    .getAllByRole('button')
    .map((b) => b.textContent);
const done = () => fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
const skipRest = async () => fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  save.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.meta.put({ key: 'workout_draft', value: draft });
});
afterEach(cleanup);

it('se marcan, sobreviven a una recarga y no se registran', async () => {
  const v = await start();
  expect(chips()).toEqual(['30 kg × 8', '45 kg × 4']);
  for (const b of within(card()!).getAllByRole('button')) fireEvent.click(b);
  expect(screen.getByText(/Descansa cerca de 1 minuto/)).toBeTruthy();
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  v.unmount();
  await start();
  expect(
    within(card()!)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-pressed')),
  ).toEqual(['true', 'true']);

  done();
  await skipRest();
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect(card()).toBeNull();
  done();
  await skipRest();
  // El press militar trabaja lo mismo que el de banca: ya está preparado.
  expect(await screen.findByRole('heading', { level: 2, name: 'Press militar' })).toBeTruthy();
  expect(card()).toBeNull();
  done();
  expect(await screen.findByText('Antes, aproximación: 45 kg × 8 · 65 kg × 4')).toBeTruthy();
  await skipRest();
  await screen.findByRole('heading', { level: 2, name: 'Prensa' });
  expect(
    within(card()!)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-pressed')),
  ).toEqual(['false', 'false']);
  done();
  fireEvent.click(await screen.findByRole('button', { name: /Guardar entreno/ }));
  await waitFor(() =>
    expect(save.mock.calls.filter((c) => c[0] === 'gym_set').map((c) => c[1].weight_kg)).toEqual([60, 60, 40, 90]),
  );
});

it('siguen al peso corregido, sin saltar mientras se escribe', async () => {
  await start();
  const kg = screen.getByLabelText('Kg');
  fireEvent.focusIn(kg);
  fireEvent.input(kg, { target: { value: '8' } });
  expect(chips()).toEqual(['30 kg × 8', '45 kg × 4']);
  fireEvent.input(kg, { target: { value: '80' } });
  fireEvent.focusOut(kg);
  expect(chips()).toEqual(['40 kg × 8', '60 kg × 4']);
});

it('volver atrás desde el descanso las conserva marcadas', async () => {
  await start();
  fireEvent.click(within(card()!).getAllByRole('button')[0]!);
  done();
  fireEvent.click(await screen.findByRole('button', { name: 'Anterior' }));
  expect(within(card()!).getAllByRole('button')[0]!.getAttribute('aria-pressed')).toBe('true');
});
