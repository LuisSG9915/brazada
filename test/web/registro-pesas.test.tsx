import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addDays } from '../../src/shared/dates';
import { gymSetSchema, workoutSchema } from '../../src/shared/entities';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const LIST = [
  { id: 'press', name: 'Press de banca', muscle_groups: ['pecho'], place: 'barra', images: [] },
  { id: 'remo', name: 'Remo con barra', muscle_groups: ['espalda'], place: 'barra', images: [] },
  {
    id: 'fx_Elliptical_Trainer',
    name: 'Elíptica',
    muscle_groups: ['cuádriceps', 'cardio'],
    place: 'maquinas',
    images: [],
  },
];
vi.mock('../../src/web/api', () => ({ apiJson: vi.fn(async () => LIST), apiFetch: vi.fn() }));

import { localDb } from '../../src/web/db/local';
import { NuevoEntreno } from '../../src/web/screens/NuevoEntreno';
import { setUnits } from '../../src/web/units';
import { todayLocal } from '../../src/web/today';

const D = todayLocal();
const val = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const type = (label: string, v: string) => fireEvent.input(screen.getByLabelText(label), { target: { value: v } });
const pick = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const saveIt = () => {
  fireEvent.click(screen.getByRole('radio', { name: /^Moderado/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
};
const open = (q = '?tab=gym') => {
  history.replaceState(null, '', `/entreno/nuevo${q}`);
  return render(<NuevoEntreno />);
};

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(cleanup);

it('al elegir, la serie queda antes del buscador y con el cursor listo', async () => {
  open();
  await pick(/Press de banca/);
  const reps = await screen.findByLabelText('Reps Press de banca 1');
  expect(document.activeElement).toBe(reps);
  expect(
    reps.compareDocumentPosition(screen.getByLabelText('Buscar ejercicio')) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('muestra la vez pasada, sin darla por hecha ni mirar entrenos posteriores a la fecha', async () => {
  const w = (id: string, local_date: string, reps: number, weight_kg: number) =>
    Promise.all([
      localDb.table('workout').put({ id, local_date, kind: 'gym' }),
      localDb.table('gym_set').put({ id: `s${id}`, workout_id: id, exercise_id: 'press', reps, weight_kg, ord: 1 }),
    ]);
  await w('a', addDays(D, -9), 10, 40);
  await w('b', addDays(D, -2), 8, 45);
  const v = open();
  await pick(/Press de banca/);
  expect((await screen.findByText(/^La vez pasada/)).textContent).toMatch(/: 8 reps con 45 kg$/);
  expect(val('Reps Press de banca 1')).toBe('');
  v.unmount();
  localStorage.clear();
  open(`?tab=gym&date=${addDays(D, -5)}`);
  await pick(/Press de banca/);
  expect((await screen.findByText(/^La vez pasada/)).textContent).toMatch(/: 10 reps con 40 kg$/);
});

it('«Otra serie» repite lo escrito y «Quitar» se deshace sin pisar lo posterior', async () => {
  open();
  await pick(/Press de banca/);
  type('Reps Press de banca 1', '10');
  type('Kg Press de banca 1', '40');
  fireEvent.click(screen.getByRole('button', { name: /^Otra serie/ }));
  expect([val('Reps Press de banca 2'), val('Kg Press de banca 2')]).toEqual(['10', '40']);
  type('Reps Press de banca 2', '7');
  fireEvent.click(screen.getByRole('button', { name: 'Quitar serie 1 de Press de banca' }));
  expect(val('Reps Press de banca 1')).toBe('7');
  type('Reps Press de banca 1', '8');
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  expect([val('Reps Press de banca 1'), val('Reps Press de banca 2')]).toEqual(['10', '8']);
});

it('cardio dentro de las pesas se anota en minutos', async () => {
  open();
  await pick(/Press de banca/);
  type('Reps Press de banca 1', '10');
  await pick(/Elíptica/);
  expect(screen.queryByLabelText(/^(Reps|Kg) Elíptica/)).toBeNull();
  type('Minutos Elíptica 2', '75');
  type('Duración (min)', '110');
  saveIt();
  await waitFor(async () => expect(await localDb.table('gym_set').count()).toBe(3));
  const sets = (await localDb.table('gym_set').toArray()).sort((a, b) => a.ord - b.ord);
  expect(sets[1]).toMatchObject({
    exercise_id: 'fx_Elliptical_Trainer',
    block: 'cardio',
    duration_s: 3600,
    reps: null,
    weight_kg: null,
  });
  // Una fila guarda hasta una hora: lo demás va en la siguiente.
  expect(sets[2]).toMatchObject({ block: 'cardio', duration_s: 900 });
  expect(sets.every((s) => gymSetSchema.safeParse(s).success)).toBe(true);
  expect((await localDb.table('workout').toArray())[0]).toMatchObject({ kind: 'gym', duration_min: 110 });
});

it('solo cardio se guarda como cardio, con sus minutos, aunque se haya elegido en Ejercicios', async () => {
  open();
  await pick(/Elíptica/);
  type('Minutos Elíptica 1', '75');
  saveIt();
  await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
  const [w] = await localDb.table('workout').toArray();
  expect(w).toMatchObject({ kind: 'other', activity: 'cardio', title: 'Elíptica', duration_min: 75 });
  expect(workoutSchema.safeParse(w).success).toBe(true);
  expect(await localDb.table('gym_set').count()).toBe(0);
});

it('dos máquinas sin pesas también son cardio, con la suma de sus minutos', async () => {
  open();
  await pick(/Elíptica/);
  type('Minutos Elíptica 1', '20');
  await pick(/^Elíptica/);
  type('Minutos Elíptica 2', '10');
  saveIt();
  await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
  expect((await localDb.table('workout').toArray())[0]).toMatchObject({
    kind: 'other',
    activity: 'cardio',
    title: 'Elíptica',
    duration_min: 30,
  });
});

it('una duración que no cuadra con los minutos de cardio se pregunta; con pesas sin anotar sigue siendo rutina', async () => {
  open();
  await pick(/Elíptica/);
  type('Minutos Elíptica 1', '20');
  type('Duración (min)', '60');
  saveIt();
  expect((await screen.findByRole('alert')).textContent).toMatch(/60 min.*20 min/);
  await pick(/Press de banca/);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
  expect((await localDb.table('workout').toArray())[0]).toMatchObject({ kind: 'gym', duration_min: 60 });
  expect((await localDb.table('gym_set').toArray())[0]).toMatchObject({ duration_s: 1200 });
});

it('guardar desde otra pestaña avisa antes de dejar fuera las series escritas', async () => {
  open();
  await pick(/Press de banca/);
  type('Reps Press de banca 1', '10');
  fireEvent.click(screen.getByRole('tab', { name: 'Otro' }));
  type('Duración (min)', '30');
  saveIt();
  expect((await screen.findByRole('alert')).textContent).toMatch(/series de ejercicios/);
  expect(await localDb.table('workout').count()).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar entreno' }));
  await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
});

const fromSuggestion = async () => {
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      workout: {
        kind: 'gym',
        activity: 'gimnasio',
        template_id: 't',
        title: 'Fuerza A',
        focus: '',
        estimated_duration_min: 45,
        target_rpe: 5,
        rationale_es: '',
        gym_exercises: [
          {
            exercise_id: 'press',
            name: 'Press de banca',
            images: [],
            place: 'barra',
            sets: 1,
            reps: 10,
            rir: 2,
            rest_s: 60,
          },
        ],
      },
    },
  });
  open('?draft=1');
  await screen.findByLabelText('Reps Press de banca 1');
};
it('desde una sugerencia: lo prellenado sin tocar no estorba en otra pestaña; lo corregido sí avisa', async () => {
  await fromSuggestion();
  type('Reps Press de banca 1', '12');
  fireEvent.click(screen.getByRole('tab', { name: 'Otro' }));
  saveIt();
  expect((await screen.findByRole('alert')).textContent).toMatch(/series de ejercicios/);
  cleanup();
  localStorage.clear();
  await fromSuggestion();
  fireEvent.click(screen.getByRole('tab', { name: 'Otro' }));
  saveIt();
  await waitFor(async () => expect(await localDb.table('workout').count()).toBe(1));
});
it('desde una sugerencia: una duración escrita que no cuadra también se pregunta', async () => {
  await fromSuggestion();
  fireEvent.click(screen.getByRole('button', { name: /^Quitar serie 1/ }));
  await pick(/^Elíptica/);
  type('Minutos Elíptica 1', '20');
  type('Duración (min)', '50');
  saveIt();
  expect((await screen.findByRole('alert')).textContent).toMatch(/50 min.*20 min/);
});

it('con dos mancuernas pide el peso de cada una; en libras también', async () => {
  await localDb.exercises.put({
    id: 'fx_Dumbbell_Squat',
    name: 'Sentadilla con mancuernas',
    muscle_groups: ['cuádriceps'],
    place: 'mancuernas',
    images: [],
  } as any);
  setUnits('imperial');
  history.replaceState(null, '', '/entreno/nuevo?tab=gym&ejercicio=fx_Dumbbell_Squat');
  render(<NuevoEntreno />);
  expect(await screen.findByLabelText('Lb cada una, Sentadilla con mancuernas 1')).toBeTruthy();
  expect(screen.getByText('Es el peso de cada mancuerna. Si son distintas, anota la más ligera.')).toBeTruthy();
  setUnits('metric');
});
