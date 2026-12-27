import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { LocationProvider } from 'preact-iso';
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
import { MisRutinas } from '../../src/web/components/MisRutinas';
import { FichaEjercicio } from '../../src/web/screens/FichaEjercicio';
import { Rutina } from '../../src/web/screens/Rutina';
import { lastPlace } from '../../src/web/training-place';
import { PARITY_PROFILE } from '../helpers/home-parity';
import { todayLocal } from '../../src/web/today';

const mount = (path: string, node: preact.ComponentChildren) => {
  history.replaceState(null, '', path);
  return render(<LocationProvider>{node}</LocationProvider>);
};
const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const E = (exercise_id: string, name: string, over = {}) => ({
  exercise_id,
  name,
  sets: 3,
  reps: 8,
  rest_s: 90,
  ...over,
});
const put = (id: string, name: string, list: unknown[]) =>
  localDb.table('routine').put({ id, name, exercises: JSON.stringify(list), updated_at: '2026-01-01T00:00:00.000Z' });
const rows = async () => (await localDb.table('routine').toArray()).filter((r) => !r.deleted_at);
const listed = () => [...document.querySelectorAll('.set legend')].map((l) => l.textContent);
async function add(q: string, name: RegExp) {
  click('Agregar ejercicio');
  const box = await screen.findByRole('dialog', { name: 'Agregar ejercicio' });
  fireEvent.input(within(box).getByLabelText('Buscar ejercicio'), { target: { value: q } });
  fireEvent.click(await within(box).findByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  const ex = (id: string, name: string, m: string, over = {}) => ({
    id,
    name,
    muscle_groups: [m],
    place: 'barra',
    images: [],
    ...over,
  });
  await localDb.exercises.bulkPut([
    ex('ex_press_banca', 'Press de banca', 'pecho'),
    ex('ex_remo_barra', 'Remo con barra', 'espalda'),
    ex('ex_plancha', 'Plancha', 'core'),
    ex('mio', 'Mi curl raro', 'bíceps', { owner: 'mio' }),
    ex('fx_Rope_Jumping', 'Saltar la cuerda', 'cardio'),
  ] as any);
});

it('crea una rutina: busca, ordena, junta en superserie y guarda', async () => {
  mount('/entreno/rutina/nueva?ver=pesas', <Rutina id="nueva" />);
  click('Guardar rutina');
  expect((await screen.findByRole('alert')).textContent).toBe('Ponle nombre a tu rutina.');
  type('Nombre de la rutina', 'Mi pecho');
  click('Guardar rutina');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Agrega al menos un ejercicio.'));
  await add('banca', /Press de banca/);
  await add('raro', /Mi curl raro/);
  await add('plancha', /Plancha/);
  await waitFor(() => expect(listed()).toEqual(['Press de banca', 'Mi curl raro', 'Plancha']));
  expect(screen.getByLabelText('Segundos de Plancha')).toBeTruthy();
  type('Series de Press de banca', '5');
  click('Subir Plancha');
  expect(listed()).toEqual(['Press de banca', 'Plancha', 'Mi curl raro']);
  click('Hacer en superserie con Plancha');
  click('Guardar rutina');
  await waitFor(async () => expect(await rows()).toHaveLength(1));
  const list = JSON.parse((await rows())[0]!.exercises);
  expect(list.map((e: any) => [e.exercise_id, Boolean(e.superset_next)])).toEqual([
    ['ex_press_banca', true],
    ['ex_plancha', false],
    ['mio', false],
  ]);
  expect(list[0].sets).toBe(5);
});

it('edita sin escribir hasta guardar y pregunta al salir con cambios', async () => {
  await put('r1', 'A', [E('ex_press_banca', 'Press de banca'), E('ex_remo_barra', 'Remo con barra', { rest_s: 75 })]);
  mount('/entreno/rutina/r1?ver=pesas', <Rutina id="r1" />);
  expect(((await screen.findByLabelText('Nombre de la rutina')) as unknown as HTMLInputElement).value).toBe('A');
  expect((screen.getByLabelText('Descanso de Remo con barra') as unknown as HTMLSelectElement).value).toBe('75');
  click('Quitar Press de banca');
  click('Volver');
  expect(await screen.findByRole('dialog', { name: '¿Salir sin guardar los cambios?' })).toBeTruthy();
  click('Seguir editando');
  expect(await localDb.outbox.count()).toBe(0);
  type('Series de Remo con barra', '0');
  click('Guardar rutina');
  expect((await screen.findByRole('alert')).textContent).toBe('Revisa series, repeticiones y descanso.');
});

it('una rutina que no existe lo dice, y desde una ficha llega el ejercicio puesto', async () => {
  const v = mount('/entreno/rutina/nada', <Rutina id="nada" />);
  expect(await screen.findByText(/No encontramos esa rutina/)).toBeTruthy();
  v.unmount();
  mount('/entreno/rutina/nueva?ejercicio=ex_remo_barra', <Rutina id="nueva" />);
  await waitFor(() => expect(listed()).toEqual(['Remo con barra']));
});

it('la lista empieza, registra, quita y deshace', async () => {
  await put('r1', 'Mi pecho', [
    E('ex_press_banca', 'Press de banca'),
    E('ex_remo_barra', 'Remo con barra', { sets: 4 }),
  ]);
  await put('r2', 'Rota', []);
  mount('/entreno/sugerido?ver=pesas', <MisRutinas date={todayLocal()} />);
  expect(await screen.findByText('2 ejercicios · 7 series')).toBeTruthy();
  expect(screen.getByText('No se pudo leer esta rutina.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Editar Mi pecho' }).getAttribute('href')).toBe(
    '/entreno/rutina/r1?ver=pesas',
  );
  click('Quitar Mi pecho');
  await waitFor(() => expect(screen.queryByText('Mi pecho')).toBeNull());
  click('Deshacer');
  expect(await screen.findByText('Mi pecho')).toBeTruthy();
  click('Ya hice Mi pecho, registrar');
  await waitFor(() => expect(location.pathname + location.search).toBe('/entreno/nuevo?draft=1'));
});

it('si hoy duele algo, avisa y puede empezar sin esos', async () => {
  await localDb.exercises.put({
    id: 'salto',
    name: 'Salto al cajón',
    muscle_groups: ['pierna'],
    place: 'casa',
    images: [],
  } as any);
  await localDb.table('wellness').put({
    id: todayLocal(),
    local_date: todayLocal(),
    pain_regions: JSON.stringify([{ region: 'rodilla_der', level: 3 }]),
  });
  await put('r1', 'Mixta', [E('ex_press_banca', 'Press de banca'), E('salto', 'Salto al cajón')]);
  mount('/entreno/sugerido?ver=pesas', <MisRutinas date={todayLocal()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Empezar Mixta' }));
  expect(await screen.findByText('Por tus avisos de hoy, mejor evita: Salto al cajón.')).toBeTruthy();
  click('Empezar sin ese');
  await waitFor(() => expect(location.pathname).toBe('/entreno/guiado'));
  expect(
    ((await localDb.meta.get('workout_draft'))!.value as any).workout.gym_exercises.map((e: any) => e.exercise_id),
  ).toEqual(['ex_press_banca']);
});

it('la ficha de un ejercicio lo agrega a una rutina', async () => {
  await put('r1', 'Mi pecho', [E('ex_press_banca', 'Press de banca')]);
  mount('/entreno/ejercicio/ex_remo_barra?ver=pesas', <FichaEjercicio id="ex_remo_barra" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar a una rutina' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mi pecho' }));
  expect(await screen.findByText('Agregado a Mi pecho.')).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Mi pecho' }));
  expect(await screen.findByText('Ya está en Mi pecho.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Crear rutina nueva' }).getAttribute('href')).toBe(
    '/entreno/rutina/nueva?ver=pesas&ejercicio=ex_remo_barra',
  );
});

it('«Ya la hice» registra en el día que se está viendo', async () => {
  await put('r1', 'Mi pecho', [E('ex_press_banca', 'Press de banca')]);
  mount('/entreno/sugerido?ver=pesas&date=2026-01-05', <MisRutinas date="2026-01-05" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ya hice Mi pecho, registrar' }));
  await waitFor(() => expect(location.pathname + location.search).toBe('/entreno/nuevo?draft=1&date=2026-01-05'));
  expect(((await localDb.meta.get('workout_draft'))!.value as any).date).toBe('2026-01-05');
});

/* ── Casa o gimnasio ── */
const profile = (activities: string[]) =>
  localStorage.setItem('brazada.training_profile', JSON.stringify({ ...PARITY_PROFILE, activities }));
const draft = async () => ((await localDb.meta.get('workout_draft'))!.value as any).workout;
const benchRoutine = async () => {
  await localDb.exercises.bulkPut([
    {
      id: 'fx_Dumbbell_Bench_Press',
      name: 'Press con mancuernas',
      muscle_groups: ['pecho'],
      place: 'mancuernas',
      images: [],
    },
    { id: 'fx_Push-Up_Wide', name: 'Lagartijas abiertas', muscle_groups: ['pecho'], place: 'casa', images: [] },
  ] as any);
  await put('r1', 'Mi pecho', [E('fx_Dumbbell_Bench_Press', 'Press con mancuernas')]);
  mount('/entreno/sugerido?ver=pesas', <MisRutinas date={todayLocal()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Empezar Mi pecho' }));
};

it('con casa y gimnasio pregunta antes de armar y recuerda la respuesta', async () => {
  profile(['casa', 'gimnasio']);
  await benchRoutine();
  const box = await screen.findByRole('dialog', { name: '¿Casa o gimnasio?' });
  expect(within(box).getByRole('button', { name: 'Gimnasio' })).toBeTruthy();
  fireEvent.click(within(box).getByRole('button', { name: 'Gimnasio' }));
  await waitFor(() => expect(location.pathname).toBe('/entreno/guiado'));
  expect((await draft()).activity).toBe('gimnasio');
  expect(lastPlace()).toBe('gimnasio');
});

it('solo en casa no pregunta; dice qué falta y deja cambiarlo', async () => {
  profile(['casa']);
  await benchRoutine();
  const box = await screen.findByRole('dialog', { name: 'Te falta equipo' });
  expect(within(box).getByText(/Te falta: banco/)).toBeTruthy();
  fireEvent.click(within(box).getByRole('button', { name: 'Cambiar Press con mancuernas' }));
  const swap = await screen.findByRole('dialog', { name: 'Cambiar ejercicio' });
  fireEvent.click(await within(swap).findByRole('button', { name: /Lagartijas abiertas/ }));
  await waitFor(() => expect(location.pathname).toBe('/entreno/guiado'));
  expect((await draft()).gym_exercises.map((e: any) => e.exercise_id)).toEqual(['fx_Push-Up_Wide']);
});

it('puede empezar igual aunque falte equipo', async () => {
  profile(['casa']);
  await benchRoutine();
  const box = await screen.findByRole('dialog', { name: 'Te falta equipo' });
  fireEvent.click(within(box).getByRole('button', { name: 'Empezar igual' }));
  await waitFor(() => expect(location.pathname).toBe('/entreno/guiado'));
  expect((await draft()).gym_exercises[0].exercise_id).toBe('fx_Dumbbell_Bench_Press');
});
