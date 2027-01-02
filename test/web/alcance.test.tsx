import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CONSENT_VERSION } from '../../src/shared/consent';
import { addDays } from '../../src/shared/dates';
import { habitLogSchema, habitSchema } from '../../src/shared/entities';
import { HabitsCard } from '../../src/web/components/HabitsCard';
import { InstallIosCard } from '../../src/web/components/InstallIosCard';
import { OwnExercises } from '../../src/web/components/OwnExercises';
import { addHabit, habitViews, loadHabits } from '../../src/web/db/habits';
import { localDb } from '../../src/web/db/local';
import { loadLocalContext, localYesterdayMuscles } from '../../src/web/local-context';
import { Habitos } from '../../src/web/screens/Habitos';
import { MiHistorial } from '../../src/web/screens/MiHistorial';
import { todayLocal } from '../../src/web/today';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('../../src/web/api', () => ({ apiJson, apiFetch: vi.fn() }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

const T = todayLocal();
const AT = '2026-01-01T00:00:00.000Z';
const logs = () => localDb.table('habit_log').toArray();
beforeEach(async () => {
  localStorage.clear();
  apiJson.mockReset();
  apiJson.mockRejectedValue(new Error('sin red'));
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await localDb
    .table('profile')
    .put({ id: 'profile', health_consent_at: AT, health_consent_version: CONSENT_VERSION, updated_at: AT });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('agregar un hábito sugerido y uno propio; no se repiten', async () => {
  render(<Habitos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar Alcohol' }));
  expect(await screen.findByRole('button', { name: 'Editar Alcohol' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Agregar Alcohol' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '+ Agregar' }));
  fireEvent.input(screen.getByLabelText('Nombre'), { target: { value: 'Alcohol' } });
  fireEvent.click(screen.getByRole('button', { name: 'Agregar a mis hábitos' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Ya tienes/);
  const [h] = await loadHabits();
  expect(habitSchema.safeParse(h).success).toBe(true);
});

it('Hoy: + suma, «Nada» guarda 0 y desmarcar quita el registro', async () => {
  await addHabit({ name: 'Alcohol', kind: 'max', target: 0, unit: 'copas', source: 'manual' });
  await addHabit({ name: 'Leer', kind: 'check', source: 'manual' });
  render(<HabitsCard date={T} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Nada de Alcohol' }));
  await waitFor(async () => expect((await logs())[0]).toMatchObject({ value: 0, local_date: T }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Nada de Alcohol' }).getAttribute('aria-pressed')).toBe('true'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sumar 1 a Alcohol' }));
  await waitFor(async () => expect((await logs())[0].value).toBe(1));
  expect(habitLogSchema.safeParse((await logs())[0]).success).toBe(true);
  fireEvent.click(screen.getByLabelText('Leer'));
  await waitFor(() => expect((screen.getByLabelText('Leer') as HTMLInputElement).checked).toBe(true));
  fireEvent.click(screen.getByLabelText('Leer'));
  await waitFor(() => expect((screen.getByLabelText('Leer') as HTMLInputElement).checked).toBe(false));
  await waitFor(async () => expect((await logs()).filter((l) => !l.deleted_at)).toHaveLength(1));
  const plus = screen.getByRole('button', { name: 'Sumar 1 a Alcohol' });
  fireEvent.click(plus);
  fireEvent.click(plus);
  fireEvent.click(plus);
  await waitFor(async () => expect((await logs()).find((l) => !l.deleted_at).value).toBe(4));
});

it('pasos y sueño salen solos; sin dato se pueden escribir', async () => {
  await addHabit({ name: 'Caminar', kind: 'min', target: 7000, unit: 'pasos', source: 'steps' });
  await addHabit({ name: 'Dormir', kind: 'min', target: 7, unit: 'h', source: 'sleep' });
  await localDb.table('wellness').put({ id: T, local_date: T, sleep_h: 6, updated_at: AT });
  // Creados en el mismo milisegundo: el orden entre ellos no está definido.
  const views = await habitViews(await loadHabits(), [T], { [T]: 8000 });
  const [walk, sleep] = ['Caminar', 'Dormir'].map((n) => views.find((v) => v.habit.name === n));
  expect(walk!.days[0]).toMatchObject({ value: 8000, met: true, auto: true });
  expect(sleep!.days[0]).toMatchObject({ value: 6, met: false, auto: true });
  render(<HabitsCard date={T} steps={null} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Anotar Caminar' }));
  expect(screen.getByLabelText('Caminar, pasos')).toBeTruthy();
});

it('historial: peso de hace dos años, calendario que retrocede y sin peso en modo suave', async () => {
  const old = addDays(T, -700);
  await localDb.table('body_metric').bulkPut([
    { id: 'a', local_date: old, weight_kg: 90, updated_at: AT },
    { id: 'b', local_date: T, weight_kg: 80, updated_at: AT },
  ]);
  await localDb
    .table('workout')
    .put({ id: 'w', local_date: addDays(T, -40), kind: 'gym', duration_min: 45, updated_at: AT });
  const r = render(<MiHistorial />);
  fireEvent.click(await screen.findByRole('button', { name: 'Peso' }).catch(() => screen.getByLabelText('Peso')));
  fireEvent.click(screen.queryByRole('button', { name: 'Todo' }) ?? screen.getByLabelText('Todo'));
  expect(await screen.findByText('90 kg')).toBeTruthy();
  expect(screen.getByText('80 kg')).toBeTruthy();
  const cal = within(screen.getByRole('region', { name: 'Calendario' }));
  await waitFor(() =>
    expect((cal.getByRole('button', { name: 'Mes anterior' }) as HTMLButtonElement).disabled).toBe(false),
  );
  expect((cal.getByRole('button', { name: 'Mes siguiente' }) as HTMLButtonElement).disabled).toBe(true);
  r.unmount();
  localStorage.setItem('brazada.gentle_mode', '1');
  render(<MiHistorial />);
  expect(screen.queryByText('Peso')).toBeNull();
});

it('ejercicio propio: se crea, no entra al motor y al quitarlo queda archivado', async () => {
  const x = { id: 'mio1', name: 'Remo azul', muscle_groups: ['espalda'], place: 'gimnasio', images: [], owner: 'mio' };
  apiJson.mockResolvedValue(x);
  render(<OwnExercises onChange={() => undefined} />);
  fireEvent.click(screen.getByText('Crear ejercicio'));
  fireEvent.input(await screen.findByLabelText('Nombre'), { target: { value: 'Remo azul' } });
  fireEvent.click(screen.getByRole('button', { name: 'Crear ejercicio' }));
  expect(await screen.findByText('Remo azul')).toBeTruthy();
  const ctx = await loadLocalContext(T);
  expect(ctx.catalog).toEqual([]);
  expect(ctx.ownExercises.map((e) => e.id)).toEqual(['mio1']);
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Remo azul' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Sí, quitar' }));
  await waitFor(async () => expect((await localDb.exercises.get('mio1'))!.archived).toBe(true));
});

it('iPhone sin instalar ve los pasos; instalado o en Android, no', async () => {
  const nav = (o: object) => vi.stubGlobal('navigator', { ...o, onLine: true });
  nav({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 });
  const a = render(<InstallIosCard dismissible />);
  expect(screen.getByText(/Agregar a inicio/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
  a.unmount();
  expect(render(<InstallIosCard dismissible />).container.textContent).toBe('');
  localStorage.clear();
  nav({ userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 5, standalone: true });
  expect(render(<InstallIosCard />).container.textContent).toBe('');
  nav({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux', maxTouchPoints: 5 });
  expect(render(<InstallIosCard />).container.textContent).toBe('');
});

it('en el teléfono, estirar ayer no cuenta como pesas y el nivel sale de los entrenos', async () => {
  const gym = (id: string, d: string) => ({ id, local_date: d, kind: 'gym', duration_min: 40, updated_at: AT });
  await localDb.exercises.bulkPut([
    { id: 'fx_Dynamic_Chest_Stretch', name: 'Apertura dinámica de pecho', muscle_groups: ['pecho'] },
    { id: 'ex_remo_barra', name: 'Remo con barra', muscle_groups: ['espalda'] },
  ]);
  await localDb.table('workout').bulkPut(Array.from({ length: 7 }, (_, i) => gym(`g${i}`, addDays(T, -1 - i))));
  await localDb.table('gym_set').bulkPut(
    ['fx_Dynamic_Chest_Stretch', 'ex_remo_barra'].map((exercise_id, i) => ({
      id: `s${i}`,
      workout_id: 'g0',
      ord: i,
      exercise_id,
      updated_at: AT,
    })),
  );
  expect(await localYesterdayMuscles(T)).toEqual(['espalda']);
  expect((await loadLocalContext(T)).beginner).toBe(true);
  await localDb.table('workout').put(gym('g7', addDays(T, -10)));
  expect((await loadLocalContext(T)).beginner).toBe(false);
});
