import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { goalSchema } from '../../src/shared/entities';
import { addDays } from '../../src/shared/dates';
import { GoalsCard } from '../../src/web/components/GoalsCard';
import { addWeekGoal } from '../../src/web/db/week-goals';
import { mondayOf } from '../../src/shared/tdee';
import { createGoal, loadGoals, moveGoalDate } from '../../src/web/db/goals';
import { localDb } from '../../src/web/db/local';
import { syncNow } from '../../src/web/db/sync';
import { cacheGentleMode } from '../../src/web/gentle-mode';
import { DATA_PULLED_EVENT } from '../../src/web/sync-status';
import { Metas } from '../../src/web/screens/Metas';
import { todayLocal } from '../../src/web/today';

const T = todayLocal();
const at = '2026-01-01T00:00:00.000Z';
const fetchMock = vi.fn(async () => new Response('{}', { status: 503 }));

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.meta.put({ key: 'exercise_catalog_at_2', value: Date.now() });
  await localDb.exercises.put({ id: 'sq', name: 'Sentadilla' });
  await localDb.table('profile').put({ id: 'profile', birth_date: '1990-01-01', height_cm: 175, updated_at: at });
  await localDb.table('body_metric').put({ id: 'b1', local_date: addDays(T, -1), weight_kg: 80, updated_at: at });
  await localDb.table('workout').put({ id: 'w1', local_date: addDays(T, -5), kind: 'gym', updated_at: at });
  await localDb
    .table('gym_set')
    .put({ id: 's1', workout_id: 'w1', exercise_id: 'sq', reps: 5, weight_kg: 60, updated_at: at });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const strength = { kind: 'strength' as const, exercise_id: 'sq', target_value: 80, target_reps: 5 };
const lift = async (kg: number) => {
  await localDb.table('workout').put({ id: 'w2', local_date: T, kind: 'gym', updated_at: at });
  await localDb
    .table('gym_set')
    .put({ id: 's2', workout_id: 'w2', exercise_id: 'sq', reps: 5, weight_kg: kg, updated_at: at });
};

it('crea una meta de fuerza desde la pantalla, con su punto de partida', async () => {
  render(<Metas />);
  fireEvent.click(await screen.findByRole('button', { name: 'Nueva meta' }));
  await screen.findByRole('option', { name: 'Sentadilla' });
  fireEvent.change(screen.getByLabelText('Ejercicio'), { target: { value: 'sq' } });
  await screen.findByText(/Partes de 60 kg/);
  fireEvent.input(screen.getByLabelText('Peso (kg)'), { target: { value: '80' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear meta' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('Sentadilla 80 kg × 5')).toBeTruthy();
  const [m] = await localDb.outbox.where('id').above('').toArray();
  expect(m!.entity).toBe('goal');
  expect(goalSchema.safeParse(m!.data).success).toBe(true);
  expect(m!.data).toMatchObject({ start_value: 60, start_date: T });
});

it('al cumplirse se celebra una sola vez y pasa al historial', async () => {
  await createGoal(strength, T);
  await lift(80);
  const [a, b] = await Promise.all([loadGoals(T), loadGoals(T)]);
  expect(a.justReached.length + b.justReached.length).toBe(1);
  const later = await loadGoals(T);
  expect([later.active.length, later.done.length, later.justReached.length]).toEqual([0, 1, 0]);
  // Corregir el entreno después no la reabre.
  await lift(50);
  expect((await loadGoals(T)).done).toHaveLength(1);
});

it('máximo 3 activas, sin cifras ya alcanzadas ni fechas pasadas', async () => {
  await expect(createGoal({ ...strength, target_value: 60 }, T)).rejects.toThrow('Ya llegaste');
  await expect(createGoal({ ...strength, target_date: T }, T)).rejects.toThrow('a partir de mañana');
  for (const kg of [70, 80, 90]) await createGoal({ ...strength, target_value: kg }, T);
  await expect(createGoal({ ...strength, target_value: 100 }, T)).rejects.toThrow('3 metas activas');
});

it('peso: aplica la seguridad al crear y al mover la fecha', async () => {
  await expect(createGoal({ kind: 'weight', target_value: 50 }, T)).rejects.toThrow('por debajo de lo saludable');
  await expect(createGoal({ kind: 'weight', target_value: 75, target_date: addDays(T, 10) }, T)).rejects.toThrow(
    'demasiado rápido',
  );
  await createGoal({ kind: 'weight', target_value: 75, target_date: addDays(T, 90) }, T);
  const id = (await loadGoals(T)).active[0]!.goal.id;
  await expect(moveGoalDate(id, addDays(T, 10), T)).rejects.toThrow('demasiado rápido');
  await moveGoalDate(id, null, T);
  expect((await loadGoals(T)).active[0]!.goal.target_date).toBeNull();
  await localDb.table('body_metric').clear();
  await expect(createGoal({ kind: 'weight', target_value: 75 }, T)).rejects.toThrow('Registra primero tu peso');
});

it('modo suave: sin metas corporales en la tarjeta ni en el formulario', async () => {
  await createGoal({ kind: 'weight', target_value: 75 }, T);
  await createGoal(strength, T);
  cacheGentleMode(true);
  render(
    <>
      <GoalsCard compact />
      <Metas />
    </>,
  );
  await waitFor(() => expect(screen.getAllByText('Sentadilla 80 kg × 5')).toHaveLength(2));
  expect(screen.queryByText(/Peso 75 kg/)).toBeNull();
  expect(screen.queryByRole('option', { name: 'Peso corporal' })).toBeNull();
});

it('Hoy sin metas no pinta nada; Progreso invita a crear una', async () => {
  const { container } = render(<GoalsCard compact />);
  await loadGoals(T);
  expect(container.innerHTML).toBe('');
  render(<GoalsCard />);
  await screen.findByRole('link', { name: 'Crear una meta' });
});

it('meta rechazada por el servidor: sale del teléfono; por consentimiento, se conserva', async () => {
  for (const [reason, kept] of [
    ['meta_no_segura', 0],
    ['consentimiento_requerido', 1],
  ] as const) {
    await localDb.table('goal').clear();
    await localDb.outbox.clear();
    await createGoal(strength, T);
    const id = (await localDb.outbox.toArray())[0]!.id;
    await syncNow(
      vi.fn(
        async () =>
          new Response(JSON.stringify({ applied: [], rejected: [{ id, reason }], changes: [], cursor: null }), {
            status: 200,
          }),
      ) as never,
    );
    expect(await localDb.table('goal').count(), reason).toBe(kept);
  }
});

it('quitar pide confirmación', async () => {
  await createGoal(strength, T);
  render(<Metas />);
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar' }));
  expect((await loadGoals(T)).active).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar meta' }));
  await waitFor(() => expect(screen.queryByText('Sentadilla 80 kg × 5')).toBeNull());
  expect((await localDb.outbox.toArray()).at(-1)).toMatchObject({ entity: 'goal', op: 'delete' });
});

it('al entrar no hay formularios abiertos; cada alta va en su hoja', async () => {
  render(<Metas />);
  await screen.findByRole('button', { name: 'Nueva meta' });
  expect(screen.queryAllByRole('combobox')).toHaveLength(0);
  expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  expect(screen.getByText(/Aún no tienes metas/)).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar meta de la semana' }));
  expect(screen.getByRole('dialog', { name: 'Nueva meta semanal' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Añadir meta de la semana' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText(/3 entrenos/)).toBeTruthy();
});

it('una meta de la semana superada se ve cumplida', async () => {
  await localDb.table('workout').put({ id: 'w9', local_date: T, kind: 'gym', updated_at: at });
  await localDb.table('workout').put({ id: 'w8', local_date: T, kind: 'swim', updated_at: at });
  await addWeekGoal(mondayOf(T), { kind: 'workouts', target: 1 });
  render(<Metas />);
  expect(await screen.findByText(/✓ Cumplida · \d de 1/)).toBeTruthy();
});

it('un error deja la hoja abierta con lo escrito; dos envíos crean una sola meta', async () => {
  render(<Metas />);
  fireEvent.click(await screen.findByRole('button', { name: 'Nueva meta' }));
  await screen.findByRole('option', { name: 'Sentadilla' });
  fireEvent.change(screen.getByLabelText('Ejercicio'), { target: { value: 'sq' } });
  const peso = screen.getByLabelText('Peso (kg)') as HTMLInputElement;
  fireEvent.input(peso, { target: { value: '50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear meta' }));
  await screen.findByText(/Ya llegaste/);
  expect(screen.getByRole('dialog', { name: 'Nueva meta' })).toBeTruthy();
  expect(peso.value).toBe('50');
  fireEvent.input(peso, { target: { value: '80' } });
  const crear = screen.getByRole('button', { name: 'Crear meta' });
  fireEvent.click(crear);
  fireEvent.click(crear);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await new Promise((r) => setTimeout(r, 30));
  expect(await localDb.table('goal').count()).toBe(1);
});

it('semanal: la semana ya cumplida lleva su palomita', async () => {
  await createGoal({ kind: 'weekly', target_value: 1, target_weeks: 4 }, T);
  await localDb.table('workout').put({ id: 'w9', local_date: T, kind: 'gym', updated_at: at });
  render(<Metas />);
  expect(await screen.findByText(/Esta semana: ✓ \d de 1/)).toBeTruthy();
});

it('las metas principales se releen al llegar datos, y la celebración no se repite', async () => {
  render(<Metas />);
  await screen.findByText(/Aún no tienes metas activas/);
  await createGoal(strength, T);
  await lift(80);
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  await screen.findByText('¡Meta cumplida!');
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.getAllByText('¡Meta cumplida!')).toHaveLength(1);
});

it('desde Hoy, «Volver» regresa a Hoy', () => {
  history.replaceState(null, '', '/metas?desde=hoy');
  try {
    render(<Metas />);
    expect(screen.getByRole('link', { name: 'Volver' }).getAttribute('href')).toBe('/');
  } finally {
    history.replaceState(null, '', '/');
  }
});
