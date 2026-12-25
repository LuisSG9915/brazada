import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/preact';

const save = vi.fn(async (..._a: any[]) => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => save(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const ex = (id: string, name: string, muscle_groups: string[], place: string) => ({ id, name, muscle_groups, place, images: [] });
const step = (id: string, name: string, sets: number, weight_kg: number, rest_s: number) => ({ exercise_id: id, name, images: [], sets, reps: 10, rir: 2, rest_s, weight_kg });
const draft = {
  date: '2026-12-10', suggestionId: 's', workout: {
    kind: 'gym', activity: 'gimnasio', template_id: 't', title: 'Fuerza', focus: 'x', estimated_duration_min: 30, target_rpe: 5, rationale_es: 'ok',
    gym_exercises: [step('ex_press_banca', 'Press de banca', 2, 60, 45), step('ex_remo_sentado', 'Remo sentado', 2, 50, 90), step('ex_prensa', 'Prensa', 1, 90, 60)],
  },
};
const at = (name: string) => screen.findByRole('heading', { level: 2, name });
const done = () => fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
const skipRest = async () => fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso|Empezar ya/ }));
const kg = () => (screen.getByLabelText('Kg') as HTMLInputElement).value;
const link = async () => {
  const v = render(<ReproductorRutina />);
  await at('Press de banca');
  fireEvent.click(await screen.findByRole('button', { name: 'Alternar con Remo sentado (superserie)' }));
  await screen.findByRole('button', { name: 'Separar' });
  return v;
};
const saved = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Guardar entreno/ }));
  await waitFor(() => expect(save.mock.calls.some((c) => c[0] === 'gym_set')).toBe(true));
  return save.mock.calls.filter((c) => c[0] === 'gym_set').map((c) => [c[1].exercise_id, c[1].weight_kg]);
};

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); save.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.exercises.bulkPut([
    ex('ex_press_banca', 'Press de banca', ['pecho', 'tríceps'], 'barra'), ex('fx_Dumbbell_Bench_Press', 'Press con mancuernas', ['pecho'], 'mancuernas'),
    ex('ex_remo_sentado', 'Remo sentado', ['espalda', 'bíceps'], 'poleas'), ex('ex_prensa', 'Prensa', ['cuádriceps'], 'maquinas'),
  ] as never);
  await localDb.meta.put({ key: 'workout_draft', value: draft });
});
afterEach(cleanup);

it('alterna, conserva el peso elegido de cada uno y guarda todo', async () => {
  const v = await link();
  expect(screen.getByRole('button', { name: 'Remo sentado: 25 kg × 8' })).toBeTruthy();
  done();
  expect(await screen.findByText('Cambio')).toBeTruthy();
  expect(screen.getByText('0:15')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Fácil' }));
  await skipRest();
  await at('Remo sentado');
  expect(screen.getByText('Superserie · 2 de 2')).toBeTruthy();
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  expect(kg()).toBe('50');
  done();
  expect(await screen.findByText('Descanso')).toBeTruthy();
  expect(screen.getByText('1:30')).toBeTruthy();
  expect(screen.getByText('10 reps · 62.5 kg')).toBeTruthy();
  v.unmount();
  render(<ReproductorRutina />);
  await skipRest();
  await at('Press de banca');
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  expect(kg()).toBe('62.5');
  done(); await skipRest(); await at('Remo sentado');
  expect(kg()).toBe('50');
  done(); await skipRest(); await at('Prensa');
  done();
  expect(await saved()).toEqual([['ex_press_banca', 60], ['ex_remo_sentado', 50], ['ex_press_banca', 62.5], ['ex_remo_sentado', 50], ['ex_prensa', 90]]);
});

it('«Anterior» deshace la última serie hecha, sin duplicarla', async () => {
  await link();
  done(); await skipRest(); await at('Remo sentado');
  done(); await skipRest(); await at('Press de banca');
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
  await at('Remo sentado');
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
  await at('Press de banca');
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  for (const next of ['Remo sentado', 'Press de banca', 'Remo sentado', 'Prensa']) { done(); await skipRest(); await at(next); }
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
  await at('Remo sentado');
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  done(); await skipRest(); await at('Prensa'); done();
  expect(await saved()).toHaveLength(5);
});

it('saltar el segundo deja terminar el primero', async () => {
  await link();
  done(); await skipRest(); await at('Remo sentado');
  fireEvent.click(screen.getByRole('button', { name: 'Saltar ejercicio' }));
  await at('Press de banca');
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  done(); await skipRest(); await at('Prensa'); done();
  expect(await saved()).toHaveLength(3);
});

it('cambiar un ejercicio a media superserie no rompe la alternancia ni «Anterior»', async () => {
  await link();
  done(); await skipRest(); await at('Remo sentado');
  done();
  fireEvent.click(await screen.findByRole('button', { name: 'Cambiar Press de banca' }));
  fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Press con mancuernas/ }));
  await skipRest(); await at('Press con mancuernas');
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
  await at('Remo sentado');
  done(); await skipRest(); await at('Press con mancuernas');
  done(); await skipRest(); await at('Remo sentado');
  done(); await skipRest(); await at('Prensa'); done();
  expect((await saved()).map((x) => x[0])).toEqual(['ex_press_banca', 'ex_remo_sentado', 'fx_Dumbbell_Bench_Press', 'ex_remo_sentado', 'ex_prensa']);
});

it('se puede separar y no se ofrece donde estorba', async () => {
  await link();
  fireEvent.click(screen.getByRole('button', { name: 'Separar' }));
  expect(await screen.findByRole('button', { name: /Alternar con Remo sentado/ })).toBeTruthy();
  done();
  expect(await screen.findByText('Sigue · Serie 2 de 2')).toBeTruthy();
  await skipRest(); await screen.findByText('Serie 2 de 2');
  expect(screen.queryByRole('button', { name: /Alternar con/ })).toBeNull();
});
