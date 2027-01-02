import { DATA_PULLED_EVENT } from '../../src/web/sync-status';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { weekGoalSchema } from '../../src/shared/entities';
import { WeekGoalsCard, WeekGoalsEditor } from '../../src/web/components/WeekGoalsCard';
import { StrengthCard, StrengthSection } from '../../src/web/components/Strength';
import { addWeekGoal, loadWeekGoals, removeWeekGoal, suggestedThreshold } from '../../src/web/db/week-goals';
import { clearLocalData, localDb } from '../../src/web/db/local';

vi.mock('../../src/web/db/sync', () => ({
  syncNow: vi.fn(async () => {
    throw new Error('sin red');
  }),
}));

const WEEK = '2026-12-14',
  T = '2026-12-18'; // viernes
const at = '2026-12-14T00:00:00.000Z';
const put = (table: string, row: Record<string, unknown>) => localDb.table(table).put({ updated_at: at, ...row });
const outbox = () => localDb.outbox.toArray();

beforeEach(async () => {
  localStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb.meta.put({ key: 'exercise_catalog_at_2', value: Date.now() });
});
afterEach(cleanup);

it('cuenta sola cada tipo: solo esta semana, hasta hoy y sin borrados', async () => {
  await addWeekGoal(WEEK, { kind: 'workouts', target: 2 });
  await addWeekGoal(WEEK, { kind: 'protein_days', target: 3, threshold: 120 });
  await addWeekGoal(WEEK, { kind: 'water_days', target: 1, threshold: 2000 });
  for (const [id, local_date, deleted_at] of [
    ['w0', '2026-12-13'],
    ['w1', '2026-12-14'],
    ['w2', '2026-12-18'],
    ['w3', '2026-12-19'],
    ['w4', '2026-12-15', at],
  ])
    await put('workout', { id, local_date, deleted_at });
  await put('meal', { id: 'm1', local_date: '2026-12-15' });
  await put('meal', { id: 'm2', local_date: '2026-12-15' });
  await put('meal', { id: 'm3', local_date: '2026-12-16' });
  await put('meal_item', { id: 'i1', meal_id: 'm1', protein_g: 70 });
  await put('meal_item', { id: 'i2', meal_id: 'm2', protein_g: 50 });
  await put('meal_item', { id: 'i3', meal_id: 'm3', protein_g: 130, deleted_at: at });
  await put('water_log', { id: 'a1', local_date: '2026-12-16', ml: 1500 });
  await put('water_log', { id: 'a2', local_date: '2026-12-16', ml: 500 });
  const v = await loadWeekGoals(WEEK, T);
  // Los ids (ULID) creados en el mismo milisegundo no tienen orden fijo.
  const byKind = Object.fromEntries(v.map((x) => [x.goal.kind, [x.count, x.reached]]));
  expect(byKind).toEqual({ workouts: [2, true], protein_days: [1, false], water_days: [1, true] });
  for (const m of await outbox())
    if (m.entity === 'week_goal') expect(weekGoalSchema.safeParse(m.data).success).toBe(true);
});

it('noches y días completos', async () => {
  await addWeekGoal(WEEK, { kind: 'sleep_nights', target: 2, threshold: 7 });
  await addWeekGoal(WEEK, { kind: 'complete_days', target: 1 });
  await put('wellness', { id: '2026-12-15', local_date: '2026-12-15', sleep_h: 7 });
  await put('wellness', { id: '2026-12-16', local_date: '2026-12-16', sleep_h: 6.9 });
  await put('day_status', { id: 'dia_2026-12-15', local_date: '2026-12-15' });
  expect((await loadWeekGoals(WEEK, T)).map((x) => x.count)).toEqual([1, 1]);
});

it('máximo 3, sin repetidas; quitar libera el lugar', async () => {
  await addWeekGoal(WEEK, { kind: 'text', text: 'a' });
  await expect(addWeekGoal(WEEK, { kind: 'text', text: ' a ' })).rejects.toThrow('Ya tienes esa meta');
  await expect(addWeekGoal(WEEK, { kind: 'text', text: ' ' })).rejects.toThrow('Escribe tu meta');
  await addWeekGoal(WEEK, { kind: 'text', text: 'b' });
  await addWeekGoal(WEEK, { kind: 'text', text: 'c' });
  await expect(addWeekGoal(WEEK, { kind: 'text', text: 'd' })).rejects.toThrow('Máximo 3');
  await removeWeekGoal((await loadWeekGoals(WEEK, T))[0]!.goal.id);
  await addWeekGoal(WEEK, { kind: 'text', text: 'd' });
});

it('Hoy: marcar una de texto se guarda en la cuenta; modo suave sin conteo ni metas de comida', async () => {
  await addWeekGoal(WEEK, { kind: 'text', text: 'Caminar' });
  await addWeekGoal(WEEK, { kind: 'complete_days', target: 5 });
  const { unmount } = render(<WeekGoalsCard today={T} />);
  fireEvent.click(await screen.findByRole('checkbox'));
  await screen.findByText('1 de 2 cumplidas');
  expect((await outbox()).at(-1)).toMatchObject({ entity: 'week_goal', data: { text: 'Caminar', done: 1 } });
  unmount();
  localStorage.setItem('brazada.gentle_mode', '1');
  render(<WeekGoalsCard today={T} />);
  await screen.findByText('Caminar');
  expect(screen.queryByText(/cumplidas/)).toBeNull();
  expect(screen.queryByText(/registrado/)).toBeNull();
});

it('metas viejas del teléfono: se pasan a la cuenta solo si la persona acepta, una vez', async () => {
  localStorage.setItem(`brazada.week_goals.${WEEK}`, JSON.stringify([{ id: 'z', text: 'Estirar', done: true }]));
  localStorage.setItem('brazada.week_goals.2026-11-02', JSON.stringify([{ id: 'y', text: 'Vieja', done: false }]));
  render(<WeekGoalsCard today={T} />);
  expect(await screen.findByText(/solo en este teléfono: Estirar$/)).toBeTruthy();
  expect(await outbox()).toHaveLength(0);
  const b = screen.getByRole('button', { name: 'Pasarlas a mi cuenta' });
  fireEvent.click(b);
  fireEvent.click(b);
  await waitFor(async () => expect(await outbox()).toHaveLength(1));
  expect((await outbox())[0]!.data).toMatchObject({ week_start: WEEK, kind: 'text', text: 'Estirar', done: 1 });
  expect(Object.keys(localStorage).filter((k) => k.startsWith('brazada.week_goals'))).toEqual([]);
});

it('cerrar sesión borra metas y reflexiones guardadas en el teléfono', async () => {
  localStorage.setItem(`brazada.week_goals.${WEEK}`, '[]');
  localStorage.setItem('brazada.reflection.x', '{}');
  await clearLocalData();
  expect(Object.keys(localStorage).filter((k) => /week_goals|reflection/.test(k))).toEqual([]);
});

it('editor: propone el mínimo de la última meta diaria y lo pide si no hay', async () => {
  expect(await suggestedThreshold('water_days')).toBeNull();
  await localDb.meta.put({ key: 'day:2026-12-16', value: { targets: { protein_g: 131.6, water_ml: 2400 } } });
  await localDb.meta.put({ key: 'day:2026-12-17', value: { targets: null } });
  expect(await suggestedThreshold('water_days')).toBe(2400);
  render(<WeekGoalsEditor week={WEEK} today={T} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar meta de la semana' }));
  fireEvent.change(await screen.findByLabelText('Meta de la semana'), { target: { value: 'protein_days' } });
  await waitFor(() => expect((screen.getByLabelText('Proteína por día (g)') as HTMLInputElement).value).toBe('132'));
  fireEvent.click(screen.getByRole('button', { name: 'Añadir meta de la semana' }));
  await screen.findByText(/5 días con 132 g de proteína/);
});

it('fuerza: tarjeta y ficha con récord, 1RM y sesiones', async () => {
  await localDb.exercises.put({ id: 'sq', name: 'Sentadilla' });
  await put('workout', { id: 'w1', local_date: '2026-11-20' });
  await put('workout', { id: 'w2', local_date: '2026-12-15' });
  await put('gym_set', { id: 's1', workout_id: 'w1', exercise_id: 'sq', reps: 6, weight_kg: 60 });
  await put('gym_set', { id: 's2', workout_id: 'w2', exercise_id: 'sq', reps: 6, weight_kg: 70 });
  render(<StrengthCard />);
  expect((await screen.findByRole('link', { name: /Sentadilla/ })).textContent).toMatch(
    /Nuevo récord.*70 kg × 6.*1RM estimado 84 kg/,
  );
  cleanup();
  render(<StrengthSection id="sq" />);
  await screen.findByText('Tu progreso');
  expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/72 kg.*84 kg/);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
});

it('editor: muestra lo que llega al sincronizar, sin salir de la pantalla', async () => {
  render(<WeekGoalsEditor week={WEEK} today={T} />);
  await screen.findByRole('button', { name: 'Agregar meta de la semana' });
  // Como lo deja la descarga: en la base, sin el aviso de un cambio local.
  await localDb.table('week_goal').put({
    id: 'remota',
    week_start: WEEK,
    kind: 'text',
    text: 'Desde otro teléfono',
    done: 0,
    updated_at: '2026-12-16T00:00:00.000Z',
  });
  window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  await screen.findByText('Desde otro teléfono');
});
