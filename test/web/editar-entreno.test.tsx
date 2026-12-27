import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('offline');
  }),
  apiFetch: vi.fn(async () => {
    throw new Error('offline');
  }),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
import { localDb } from '../../src/web/db/local';
import { EditarEntreno } from '../../src/web/screens/EditarEntreno';
import { setUnits } from '../../src/web/units';
import { todayLocal } from '../../src/web/today';
import { addDays } from '../../src/shared/dates';

const D = addDays(todayLocal(), -1);
const T = '2026-12-01T00:00:00.000Z';
const W = {
  id: 'w1',
  local_date: D,
  started_at: `${D}T13:30:00.000Z`,
  kind: 'gym',
  activity: 'fuerza',
  duration_min: 43.2,
  rpe: 6,
  notes: null,
  source: 'manual',
  external_id: null,
  avg_hr: 128,
  updated_at: T,
};
const S = (n: number, kg: number, over = {}) => ({
  id: `s${n}`,
  workout_id: 'w1',
  ord: n,
  exercise_id: 'ex_press_banca',
  reps: 5,
  weight_kg: kg,
  rir: null,
  updated_at: T,
  ...over,
});
const queue = async () => (await localDb.outbox.orderBy('seq').toArray()).map((m) => `${m.op}:${m.entity}:${m.id}`);
const type = (label: string | RegExp, value: string) =>
  fireEvent.input(screen.getByLabelText(label), { target: { value } });
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

async function open(id = 'w1') {
  const onDone = vi.fn();
  render(<EditarEntreno id={id} onDone={onDone} />);
  await screen.findByRole('button', { name: 'Guardar cambios' });
  return onDone;
}

beforeEach(async () => {
  localStorage.clear();
  setUnits('metric');
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.table('workout').put(W);
  await localDb
    .table('gym_set')
    .bulkPut([
      S(1, 60),
      S(2, 600),
      { id: 'viejo', workout_id: 'w1', ord: 3, exercise_id: 'ex_press_banca', reps: null, updated_at: T },
    ]);
  await localDb.exercises.put({
    id: 'ex_press_banca',
    name: 'Press de banca',
    muscle_groups: ['pecho'],
    place: 'barra',
    images: [],
  } as any);
});

it('corrige un peso y deja lo demás como estaba', async () => {
  const onDone = await open();
  expect(screen.getAllByRole('group', { name: /Press de banca/ })).toHaveLength(2);
  type('Kg, Press de banca, serie 2', '60');
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(await queue()).toEqual(['upsert:gym_set:s2']);
  expect((await localDb.table('gym_set').get('s2')).weight_kg).toBe(60);
  expect(await localDb.table('workout').get('w1')).toEqual(W);
});

it('en libras, guardar sin tocar no cambia el peso ni escribe nada', async () => {
  setUnits('imperial');
  const onDone = await open();
  expect((screen.getByLabelText('Lb, Press de banca, serie 1') as HTMLInputElement).value).toBe('132.3');
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(await queue()).toEqual([]);
});

it('agrega otra serie copiando la anterior y quita la que sobra', async () => {
  const onDone = await open();
  fireEvent.click(screen.getAllByRole('button', { name: /Otra serie/ })[0]);
  type('Reps, Press de banca, serie 2', '4');
  fireEvent.click(screen.getByRole('button', { name: 'Quitar serie 3 de Press de banca' }));
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const rows = (await localDb.table('gym_set').toArray())
    .filter((r) => !r.deleted_at && r.reps)
    .sort((a, b) => a.ord - b.ord);
  expect(rows.map((r) => [r.reps, r.weight_kg])).toEqual([
    [5, 60],
    [4, 60],
  ]);
});

it('avisa si el peso se sale de lo habitual, sin impedir guardar', async () => {
  await localDb.table('workout').put({ ...W, id: 'w0', local_date: addDays(D, -7) });
  await localDb.table('gym_set').put(S(9, 60, { id: 'h1', workout_id: 'w0' }));
  const onDone = await open();
  expect(await screen.findByText('Es mucho más de lo que sueles levantar (60 kg). Revisa si está bien.')).toBeTruthy();
  type('Notas', 'así fue');
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

it('no guarda sin series ni con cifras fuera de rango', async () => {
  const onDone = await open();
  type('Reps, Press de banca, serie 1', '');
  guardar();
  expect((await screen.findByRole('alert')).textContent).toBe('Escribe las repeticiones o quita la serie.');
  type('Reps, Press de banca, serie 1', '2000');
  guardar();
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toBe('Las repeticiones van de 1 a 1000, sin decimales.'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Quitar serie 2 de Press de banca' }));
  fireEvent.click(screen.getByRole('button', { name: 'Quitar serie 1 de Press de banca' }));
  guardar();
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toBe('Deja al menos una serie, o quita el entreno completo.'),
  );
  expect(onDone).not.toHaveBeenCalled();
  expect(await queue()).toEqual([]);
});

it('lo que midió el reloj no se edita; el esfuerzo y las notas sí', async () => {
  await localDb.table('workout').put({
    ...W,
    id: 'w2',
    kind: 'other',
    activity: 'carrera',
    external_id: 'hc-1',
    source: 'health_connect',
    distance_m: 5200,
    rpe: null,
  });
  const onDone = await open('w2');
  expect(
    screen.getByText('La fecha, la duración y la distancia vienen de tu reloj y no se pueden cambiar aquí.'),
  ).toBeTruthy();
  expect(screen.queryByLabelText('Duración (min)')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: /Duro: Pocas palabras/ }));
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(await localDb.table('workout').get('w2')).toMatchObject({
    rpe: 7,
    distance_m: 5200,
    duration_min: 43.2,
    load_srpe: 302.4,
  });
});

it('natación: metros por repetición, y la distancia sale de las series', async () => {
  await localDb
    .table('workout')
    .put({ ...W, id: 'w3', kind: 'swim', activity: 'natacion', stroke: null, distance_m: 400 });
  await localDb.table('swim_set').put({
    id: 'n1',
    workout_id: 'w3',
    ord: 1,
    block: 'principal',
    reps: 4,
    distance_m: 100,
    stroke: 'crol',
    rest_s: 20,
    updated_at: T,
  });
  const onDone = await open('w3');
  expect((screen.getByLabelText('Estilo principal') as unknown as HTMLSelectElement).value).toBe('');
  type('Metros, serie 1', '50');
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(await localDb.table('swim_set').get('n1')).toMatchObject({ distance_m: 50, stroke: 'crol', rest_s: 20 });
  expect(await localDb.table('workout').get('w3')).toMatchObject({ distance_m: 200, stroke: null });
});

it('un doble toque guarda una vez y un entreno que no está lo dice', async () => {
  const onDone = await open();
  fireEvent.click(screen.getAllByRole('button', { name: /Otra serie/ })[0]);
  guardar();
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect((await queue()).filter((q) => q.startsWith('upsert:gym_set'))).toHaveLength(2);
  render(<EditarEntreno id="nada" onDone={() => undefined} />);
  expect(await screen.findByText('Este entreno no está en tu teléfono. Conéctate y vuelve a intentar.')).toBeTruthy();
});

it('salir con cambios pregunta; sin cambios no', async () => {
  history.replaceState(null, '', '/entreno/editar/w1');
  await open();
  type('Notas', 'algo');
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(await screen.findByRole('dialog', { name: '¿Salir sin guardar los cambios?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect((screen.getByLabelText('Notas') as HTMLTextAreaElement).value).toBe('algo');
});

it('en yardas, corregir el descanso no mueve la distancia y corregir las repeticiones suma en yardas', async () => {
  setUnits('imperial');
  await localDb.table('workout').put({ ...W, id: 'w4', kind: 'swim', activity: 'natacion', distance_m: 914 });
  await localDb
    .table('swim_set')
    .put({ id: 'y1', workout_id: 'w4', ord: 1, reps: 10, distance_m: 91, rest_s: 20, updated_at: T });
  const onDone = await open('w4');
  type('Descanso (s), serie 1', '30');
  guardar();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect((await localDb.table('workout').get('w4')).distance_m).toBe(914);
  cleanup();
  const again = await open('w4');
  type('Repeticiones, serie 1', '20');
  guardar();
  await waitFor(() => expect(again).toHaveBeenCalled());
  expect((await localDb.table('workout').get('w4')).distance_m).toBe(1829);
});

it('al corregir dos mancuernas, el peso es de cada una', async () => {
  await localDb.table('gym_set').bulkPut([S(1, 10, { exercise_id: 'fx_Dumbbell_Squat' }), S(2, 60)]);
  await localDb.exercises.put({
    id: 'fx_Dumbbell_Squat',
    name: 'Sentadilla',
    muscle_groups: ['cuádriceps'],
    place: 'mancuernas',
    images: [],
  } as any);
  await open();
  expect(screen.getByLabelText('Kg cada una, Sentadilla, serie 1')).toBeTruthy();
  expect(screen.getByLabelText(/^Kg, Press de banca/)).toBeTruthy();
  expect(screen.getAllByText('Es el peso de cada mancuerna. Si son distintas, anota la más ligera.')).toHaveLength(1);
});
