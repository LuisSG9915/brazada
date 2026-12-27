import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => save(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const ex = (id: string, name: string, muscle: string, place: string) => ({
  id,
  name,
  muscle_groups: [muscle],
  place,
  images: [],
});
const step = (id: string, name: string, sets: number) => ({
  exercise_id: id,
  name,
  images: [],
  sets,
  reps: 10,
  rir: 2,
  rest_s: 45,
  weight_kg: 40,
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
    gym_exercises: [step('ex_press_banca', 'Press de banca', 2), step('ex_prensa', 'Prensa', 1)],
  },
};
const start = async () => {
  const v = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Press de banca' });
  return v;
};
const dialog = () => screen.findByRole('dialog', { name: 'Cambiar ejercicio' });
const steps = async () =>
  ((await localDb.meta.get('workout_draft'))!.value as typeof draft).workout.gym_exercises.map((e) => [
    e.exercise_id,
    e.sets,
  ]);

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  save.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.exercises.bulkPut([
    ex('ex_press_banca', 'Press de banca', 'pecho', 'barra'),
    ex('fx_Dumbbell_Bench_Press', 'Press con mancuernas', 'pecho', 'mancuernas'),
    ex('ex_prensa', 'Prensa', 'cuádriceps', 'maquinas'),
    ex('ex_sentadilla_goblet', 'Sentadilla goblet', 'cuádriceps', 'kettlebell'),
  ] as never);
  await localDb.meta.put({ key: 'workout_draft', value: draft });
});
afterEach(cleanup);

it('antes de la primera serie sustituye el ejercicio entero y sobrevive a una recarga', async () => {
  const v = await start();
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar ejercicio' }));
  const d = await dialog();
  expect(within(d).getByText(/para las 2 series que faltan/)).toBeTruthy();
  fireEvent.click(await within(d).findByRole('button', { name: /Press con mancuernas/ }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Press con mancuernas' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((screen.getByLabelText('Kg cada una') as HTMLInputElement).value).not.toBe('40');
  await waitFor(async () =>
    expect(await steps()).toEqual([
      ['fx_Dumbbell_Bench_Press', 2],
      ['ex_prensa', 1],
    ]),
  );
  v.unmount();
  render(<ReproductorRutina />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Press con mancuernas' })).toBeTruthy();
});

it('en el descanso cambia solo las series que faltan y cada una se guarda con su ejercicio', async () => {
  await start();
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar Press de banca' }));
  fireEvent.click(await within(await dialog()).findByRole('button', { name: /Press con mancuernas/ }));
  await waitFor(async () =>
    expect(await steps()).toEqual([
      ['ex_press_banca', 1],
      ['fx_Dumbbell_Bench_Press', 1],
      ['ex_prensa', 1],
    ]),
  );
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Press con mancuernas' })).toBeTruthy();
  expect(screen.getByText('Serie 1 de 1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  // Lo siguiente es otro ejercicio: también se puede cambiar desde el descanso.
  expect(await screen.findByRole('button', { name: 'Cambiar Prensa' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Terminé la serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Guardar entreno/ }));
  await waitFor(() =>
    expect(save.mock.calls.filter((c) => c[0] === 'gym_set').map((c) => c[1].exercise_id)).toEqual([
      'ex_press_banca',
      'fx_Dumbbell_Bench_Press',
      'ex_prensa',
    ]),
  );
});

it('cerrar sin elegir no cambia nada y reanuda la rutina', async () => {
  await start();
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar ejercicio' }));
  fireEvent.click(within(await dialog()).getByRole('button', { name: 'Cerrar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
  expect(screen.getByRole('heading', { level: 2, name: 'Press de banca' })).toBeTruthy();
});

it('sin nada parecido lo dice', async () => {
  await localDb.exercises.delete('fx_Dumbbell_Bench_Press');
  await start();
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar ejercicio' }));
  expect(await within(await dialog()).findByText(/No encontré otro parecido/)).toBeTruthy();
});
