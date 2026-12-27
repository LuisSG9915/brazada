import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LocationProvider } from 'preact-iso';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { ContinuarRutina, useGuidedStart } from '../../src/web/components/RutinaPendiente';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import {
  ACTIVE_KEY,
  asSummary,
  clearActive,
  freezeState,
  readActive,
  writeActive,
  type ActiveRoutine,
} from '../../src/web/rutina-player';
import { todayLocal } from '../../src/web/today';

const ex = (id: string, sets: number) => ({
  exercise_id: id,
  name: id === 'ex_plancha' ? 'Plancha' : 'Press de banca',
  images: [],
  sets,
  reps: 10,
  rir: 2,
  rest_s: 60,
});
const workout = (id = 'manual:gym_x:45') =>
  ({
    kind: 'gym',
    template_id: id,
    title: 'Empuje',
    focus: 'empuje',
    estimated_duration_min: 30,
    target_rpe: 6,
    rationale_es: '',
    gym_exercises: [ex('ex_press_banca', 3), ex('ex_plancha', 2)],
  }) as any;
const set = { exercise_id: 'ex_press_banca', name: 'Press de banca', reps: '10', weight_kg: '40', rir: '' };
const row = (logged = [set, set], date = todayLocal()): ActiveRoutine => ({
  draft: { date, workout: workout() },
  savedAtMs: 1_000_000,
  state: {
    phase: 'work',
    exIdx: 0,
    setIdx: logged.length,
    paused: false,
    startedAtMs: 940_000,
    elapsedBaseMs: 60_000,
    logged,
    repsInput: '10',
    weightInput: '40',
    timedRunning: false,
    timedLeft: 0,
    timedEndAtMs: null,
    restLeft: 0,
    restTotal: 60,
    restEndAtMs: null,
    durationMin: '',
    rpe: 5,
    notes: '',
  },
});

function Start({ go, w = workout('manual:otra:45') }: { go: () => void; w?: any }) {
  const guided = useGuidedStart();
  return (
    <>
      <button type="button" onClick={() => void guided.start(w, go)}>
        Empezar
      </button>
      {guided.dialog}
    </>
  );
}
const tap = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

const assign = vi.fn();
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  assign.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

it('congelar no suma el tiempo cerrado; el descanso sí transcurre', () => {
  const s = row().state;
  const f = freezeState({ ...s, phase: 'rest', restEndAtMs: 1_050_000 }, 1_000_000, 1_030_000);
  expect(f).toMatchObject({ paused: true, elapsedBaseMs: 120_000, restLeft: 20, startedAtMs: null, restEndAtMs: null });
  expect(freezeState({ ...s, paused: true }, 1_000_000, 9_000_000)).toMatchObject({ elapsedBaseMs: 60_000 });
});

it('la tarjeta dice cuántas series llevas y abre la rutina', async () => {
  await writeActive(row());
  render(<ContinuarRutina />);
  const link = await screen.findByRole('link', { name: /Continuar rutina/ });
  expect(link.textContent).toContain('2 de 5 series');
  expect(link.textContent).toContain('Empuje');
  expect(link.getAttribute('href')).toBe('/entreno/guiado?continuar=1');
});

it('una rutina de otro día conserva su fecha', async () => {
  await writeActive(row([set], '2026-12-01'));
  render(<ContinuarRutina />);
  expect((await screen.findByRole('link', { name: /Continuar rutina/ })).getAttribute('href')).toBe(
    '/entreno/guiado?continuar=1&date=2026-12-01',
  );
});

it('sin series hechas no hay tarjeta ni pregunta', async () => {
  await writeActive(row([]));
  const go = vi.fn();
  render(
    <>
      <ContinuarRutina />
      <Start go={go} />
    </>,
  );
  await tap('Empezar');
  await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('link', { name: /Continuar rutina/ })).toBeNull();
  expect(await readActive()).toBeNull();
});

it('un estado dañado se ignora', async () => {
  await localDb.meta.put({
    key: ACTIVE_KEY,
    value: { draft: { workout: workout() }, state: { phase: 'work', exIdx: 9, setIdx: 0, logged: [] }, savedAtMs: 1 },
  });
  expect(await readActive()).toBeNull();
});

it('con una rutina a medias, empezar otra pregunta; cerrar no cambia nada', async () => {
  await writeActive(row());
  const go = vi.fn();
  render(<Start go={go} />);
  await tap('Empezar');
  expect((await screen.findByRole('dialog', { name: 'Tienes una rutina a medias' })).textContent).toContain(
    '2 de 5 series',
  );
  await tap('Cerrar');
  expect(go).not.toHaveBeenCalled();
  expect((await readActive())?.state.logged).toHaveLength(2);
});

it('«Empezar de nuevo» borra lo anterior y sigue', async () => {
  await writeActive(row());
  const go = vi.fn();
  render(<Start go={go} />);
  await tap('Empezar');
  await tap('Empezar de nuevo y borrar 2 series');
  await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  expect(await readActive()).toBeNull();
});

it('la alberca no pregunta ni toca la rutina', async () => {
  await writeActive(row());
  const go = vi.fn();
  render(<Start go={go} w={{ kind: 'swim', swim_blocks: [{}] }} />);
  await tap('Empezar');
  await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  expect(await readActive()).not.toBeNull();
});

it('continuar abre las pesas aunque lo último elegido sea alberca', async () => {
  await writeActive(row());
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      workout: {
        kind: 'swim',
        title: 'Nado',
        swim_blocks: [
          { block: 'principal', reps: 1, distance_m: 100, stroke: 'crol', rest_s: 10, send_off_s: null, equipment: [] },
        ],
      },
    },
  });
  window.history.replaceState(null, '', '/entreno/guiado?continuar=1');
  render(<ReproductorRutina />);
  expect(await screen.findByText('Serie 3 de 3')).toBeTruthy();
});

it('guardar lo hecho abre el resumen con el tiempo entrenado', async () => {
  await writeActive(asSummary(row()));
  window.history.replaceState(null, '', '/entreno/guiado?continuar=1');
  render(<ReproductorRutina />);
  expect(await screen.findByRole('heading', { name: '¡Rutina terminada!' })).toBeTruthy();
  expect((screen.getByLabelText('Duración (min)') as HTMLInputElement).value).toBe('2');
  fireEvent.click(screen.getByRole('button', { name: 'Volver a la rutina' }));
  expect(await screen.findByText('Serie 3 de 3')).toBeTruthy();
});

it('borrar también quita el formato anterior', async () => {
  sessionStorage.setItem('brazada.player_state.x', '{}');
  await writeActive(row());
  await clearActive();
  expect(sessionStorage.length).toBe(0);
  expect(await readActive()).toBeNull();
});

it('terminar con un tramo a medias cuenta los segundos hechos', () => {
  const run = (reps: number) => ({
    exercise_id: 'run',
    name: 'Corre suave',
    images: [],
    reps,
    duration_s: reps,
    work_s: reps,
  });
  const r = row([]);
  const active = {
    ...r,
    draft: { workout: { ...workout(), cardio_block: { ...run(30), rounds: 4, rest_s: 10 } } },
    state: { ...r.state, exIdx: 2, setIdx: 1, timedRunning: true, timedLeft: 30, timedEndAtMs: r.savedAtMs + 10_000 },
  } as any;
  const s = asSummary(active, r.savedAtMs + 3_600_000).state;
  expect(s.logged).toEqual([expect.objectContaining({ block: 'cardio', duration_s: 20, round: 1, rounds: 4 })]);
  expect(s.summaryFrom).toBe('rest');
});

it('«Continuar esa rutina» navega dentro de la app', async () => {
  await writeActive(row());
  render(
    <LocationProvider>
      <Start go={vi.fn()} />
    </LocationProvider>,
  );
  await tap('Empezar');
  await tap('Continuar esa rutina');
  await waitFor(() => expect(location.pathname + location.search).toBe('/entreno/guiado?continuar=1'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('si hoy duele algo, la tarjeta nombra lo pendiente que no conviene y no toca la rutina', async () => {
  const d = todayLocal();
  await localDb.exercises.bulkPut([
    { id: 'ex_press_banca', name: 'Press de banca', muscle_groups: ['pecho'], place: 'barra', images: [] },
  ] as any);
  await localDb.table('wellness').put({
    id: d,
    local_date: d,
    sleep_h: 7.5,
    hooper: 10,
    pain_regions: JSON.stringify([{ region: 'hombro_der', level: 6 }]),
  });
  const r = row();
  await writeActive(r);
  const v = render(<ContinuarRutina />);
  expect(await screen.findByText('Hoy no conviene: Press de banca. Puedes saltarlo o cambiarlo.')).toBeTruthy();
  expect(await readActive()).toEqual(r);
  v.unmount();
  // Ya hecho: lo que falta es la plancha.
  await writeActive({ ...r, state: { ...r.state, exIdx: 1, setIdx: 0 } });
  render(<ContinuarRutina />);
  await screen.findByRole('link', { name: /Continuar rutina/ });
  expect(screen.queryByText(/Hoy no conviene/)).toBeNull();
});
