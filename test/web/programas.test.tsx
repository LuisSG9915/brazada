import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { planSchema, workoutSchema } from '../../src/shared/entities';
import { programWorkoutId } from '../../src/shared/programs';
import { weekdayIndex } from '../../src/shared/training-profile';
import { Plan } from '../../src/web/screens/Plan';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { localDb } from '../../src/web/db/local';
import { startProgram } from '../../src/web/db/programs';
import { todayLocal } from '../../src/web/today';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/api', () => ({
  apiJson: vi.fn(async () => {
    throw new Error('sin red');
  }),
  apiFetch: vi.fn(),
}));

const T = todayLocal();
const plans = () => localDb.table('plan').toArray();
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('empezar un programa archiva el plan activo y muestra la primera sesión', async () => {
  await localDb.table('plan').put({
    id: 'viejo',
    name: 'Viejo',
    start_date: T,
    weeks: 4,
    days_per_week: 3,
    status: 'activo',
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  const go = vi.fn();
  render(<Plan onStart={go} />);
  fireEvent.click((await screen.findAllByRole('button', { name: 'Elegir' }))[0]!);
  expect(await screen.findByText('Tu plan actual se archivará.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar programa' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Empezar sesión 1' }));
  await waitFor(() => expect(go).toHaveBeenCalledWith('/entreno/guiado'));
  const rows = await plans();
  expect(rows.find((p) => p.id === 'viejo').status).toBe('archivado');
  const p = rows.find((x) => x.program);
  expect(planSchema.safeParse(p).success).toBe(true);
  expect((await localDb.meta.get('workout_draft'))!.value).toMatchObject({ program: { planId: p.id, session: 1 } });
});

it('correr y caminar van seguidos, sin descanso, y al guardar la sesión queda hecha', async () => {
  await startProgram('cero_a_5k', String(weekdayIndex(T) + 1), T);
  const [p] = await plans();
  const step = (name: string, work_s: number) => ({
    exercise_id: name,
    name,
    images: [],
    place: null,
    work_s,
    rest_s: 0,
  });
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: T,
      workout: {
        kind: 'sport',
        activity: 'carrera',
        template_id: 'prog:x:1',
        title: 'Correr',
        focus: '',
        estimated_duration_min: 1,
        target_rpe: 5,
        rationale_es: '',
        interval_steps: [step('Camina', 5), step('Corre suave', 90)],
      },
      program: { planId: p.id, session: 1 },
    },
  });
  const done = vi.fn();
  render(<ReproductorRutina onDone={done} />);
  expect(await screen.findByText('Tramo 1 de 2')).toBeTruthy();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 5 s/ }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5500);
  });
  expect(screen.getByText('Tramo 2 de 2')).toBeTruthy();
  expect(screen.getByText('1 min 30 s')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Pausar/ })).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(91000);
  });
  vi.useRealTimers();
  fireEvent.click(await screen.findByRole('button', { name: /Guardar entreno/ }));
  await waitFor(() => expect(done).toHaveBeenCalled());
  const [wk] = await localDb.table('workout').toArray();
  expect(wk).toMatchObject({ kind: 'other', activity: 'carrera' });
  expect(wk.id.startsWith(`${p.id}_s1_`)).toBe(true);
  expect(workoutSchema.safeParse(wk).success).toBe(true);
  expect(await localDb.table('gym_set').count()).toBe(0);
  cleanup();
  render(<Plan />);
  expect(await screen.findByText(/Ya hiciste la sesión de hoy/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Empezar sesión 2' })).toBeTruthy();
});

it('cortar los tramos a los pocos segundos guarda el entreno sin avanzar el programa', async () => {
  await startProgram('cero_a_5k', String(weekdayIndex(T) + 1), T);
  const [p] = await plans();
  const step = (name: string) => ({ exercise_id: name, name, images: [], place: null, work_s: 90, rest_s: 0 });
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: T,
      workout: {
        kind: 'sport',
        activity: 'carrera',
        template_id: 'prog:x:2',
        title: 'Correr',
        focus: '',
        estimated_duration_min: 3,
        target_rpe: 5,
        rationale_es: '',
        interval_steps: [step('Camina'), step('Corre suave')],
      },
      program: { planId: p.id, session: 1 },
    },
  });
  const done = vi.fn();
  render(<ReproductorRutina onDone={done} />);
  await screen.findByText('Tramo 1 de 2');
  expect(screen.queryByText('Saltar ejercicio')).toBeNull();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 1 min 30 s/ }));
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    fireEvent.click(screen.getByRole('button', { name: /Terminar antes/ }));
  }
  vi.useRealTimers();
  expect(await screen.findByText(/menos del 70 %/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Guardar entreno/ }));
  await waitFor(() => expect(done).toHaveBeenCalled());
  const [wk] = await localDb.table('workout').toArray();
  expect(wk.id.startsWith(p.id)).toBe(false);
});

it('con dolor de rodilla no ofrece correr', async () => {
  await startProgram('cero_a_5k', '1234567', T);
  await localDb.table('wellness').put({
    id: T,
    local_date: T,
    pain_regions: JSON.stringify([{ region: 'rodilla_izq', level: 5 }]),
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  render(<Plan />);
  expect(await screen.findByText(/hoy no corras/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Empezar sesión/ })).toBeNull();
});

it('el id de sesión cabe en el esquema', () =>
  expect(programWorkoutId('0'.repeat(26), 27, 'abcdefgh').length).toBeLessThanOrEqual(64));
