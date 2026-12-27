import { PARITY_PROFILE } from '../helpers/home-parity';
import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({
  ...(await orig<any>()),
  save: (...a: any[]) => (save as any)(...a),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { localDb } from '../../src/web/db/local';
import { HowToSteps } from '../../src/web/components/HowToSteps';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { playerSteps, sessionKeyFor } from '../../src/web/rutina-player';
import { playTone, speakEs, stopSpeech } from '../../src/web/workout-audio';

const sampleDraft = {
  date: '2026-12-10',
  suggestionId: 'sug_1',
  workout: {
    kind: 'gym',
    activity: 'casa',
    template_id: 'gym_casa_fuerza_core',
    title: 'Fuerza en casa',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [
      {
        exercise_id: 'fx_Dumbbell_Squat',
        name: 'Sentadilla con mancuernas',
        images: ['/ex/Dumbbell_Squat/0.jpg', '/ex/Dumbbell_Squat/1.jpg'],
        sets: 2,
        reps: 10,
        rir: 2,
        rest_s: 45,
        weight_kg: 10,
        progression_note: 'La vez pasada 3×9 → 10 reps',
      },
      {
        exercise_id: 'ex_plancha',
        name: 'Plancha',
        images: ['/ex/Plank/0.jpg', '/ex/Plank/1.jpg'],
        sets: 1,
        reps: 40,
        rir: 2,
        rest_s: 45,
      },
    ],
  },
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  save.mockClear();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  window.history.replaceState(null, '', '/entreno/guiado');
});

afterEach(() => {
  vi.useRealTimers();
});

it('sin borrador muestra aviso y enlace a sugerencia de hoy', async () => {
  render(<ReproductorRutina />);
  expect(await screen.findByText(/No hay una rutina de ejercicios cargada/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ir a sugerencia de hoy' }).getAttribute('href')).toBe('/entreno/sugerido');
});

it('reproduce series, descanso con +15 s, plancha con cuenta regresiva y guarda workout + gym_sets', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  const onDone = vi.fn();
  render(<ReproductorRutina onDone={onDone} />);

  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  expect((screen.getByLabelText(/^Kg/) as HTMLInputElement).value).toBe('10');
  expect(screen.queryByLabelText('RIR')).toBeNull();

  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));

  // Descanso entre series con vista previa y +15 s
  expect(await screen.findByText('Descanso')).toBeTruthy();
  expect(screen.getByText('0:45')).toBeTruthy();
  expect(screen.getByText('Sigue · Serie 2 de 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Bien' })); // sustituye al RIR
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  expect(screen.getByText('1:00')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));

  // Serie 2 hereda el peso; las repeticiones vuelven a la meta, como el conteo
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText(/^Kg/) as HTMLInputElement).value).toBe('10');

  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  expect(await screen.findByText('Sigue · Serie 1 de 1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));

  // Plancha (isométrico por tiempo)
  expect(await screen.findByRole('heading', { level: 2, name: 'Plancha' })).toBeTruthy();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await act(async () => {
    vi.advanceTimersByTime(45_250);
  });
  vi.useRealTimers();

  expect(await screen.findByRole('heading', { level: 2, name: '¡Rutina terminada!' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Guardar entreno/ }));

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      'workout',
      expect.objectContaining({
        kind: 'gym',
        activity: 'casa',
        local_date: '2026-12-10',
        rpe: 5,
        title: 'Fuerza en casa',
        notes: null,
      }),
    ),
  );

  const setCalls = save.mock.calls.filter((c: any[]) => c[0] === 'gym_set').map((c: any[]) => c[1]);
  expect(setCalls).toEqual([
    expect.objectContaining({ ord: 1, exercise_id: 'fx_Dumbbell_Squat', reps: 12, weight_kg: 10, rir: 2 }),
    expect.objectContaining({ ord: 2, exercise_id: 'fx_Dumbbell_Squat', reps: 10, weight_kg: 10, rir: null }),
    expect.objectContaining({ ord: 3, exercise_id: 'ex_plancha', reps: 40, weight_kg: null, rir: null }),
  ]);

  expect(await localDb.meta.get('workout_draft')).toBeUndefined();
  expect(await localDb.meta.get('player:active')).toBeUndefined();
  expect(onDone).toHaveBeenCalled();
});

it('un solo menú de sonido: avisos y ritmo se guardan', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);
  fireEvent.click(await screen.findByRole('button', { name: 'Pitidos' }));
  expect(screen.getByRole('button', { name: 'Pitidos' }).getAttribute('aria-pressed')).toBe('true');
  expect(localStorage.getItem('brazada.player_sound')).toBe('beeps');
  fireEvent.click(screen.getByRole('button', { name: 'Sin conteo' }));
  expect(localStorage.getItem('brazada.player_tempo')).toBe('off');
  expect(screen.queryByRole('button', { name: 'Empezar con ritmo' })).toBeNull();
});

const activeRow = async () => (await localDb.meta.get('player:active'))?.value as any;

it('persiste el progreso en el teléfono al recargar y lo limpia al salir sin guardar', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  const first = render(<ReproductorRutina onDone={vi.fn()} />);

  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '14' } });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  expect(await screen.findByText('Descanso')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '14' } });

  first.unmount();
  // Android cerró la app: sessionStorage no sobrevive.
  sessionStorage.clear();

  const onDone = vi.fn();
  render(<ReproductorRutina onDone={onDone} />);
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('14');

  fireEvent.click(screen.getByRole('button', { name: 'Salir de la rutina' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salir sin guardar' }));
  expect(onDone).toHaveBeenCalled();
  await waitFor(async () => expect(await activeRow()).toBeUndefined());
  expect(sessionStorage.length).toBe(0);
});

it('recalcula temporizadores con timestamps reales al volver con visibilitychange', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));

  render(<ReproductorRutina />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  expect(await screen.findByText('Descanso')).toBeTruthy();

  // Simular app en segundo plano durante 46 s (sin disparar ticks intermedios) y regreso visible.
  vi.setSystemTime(new Date('2026-12-10T10:00:46Z'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });

  vi.useRealTimers();
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect(screen.getByText(/0:46/)).toBeTruthy();
});

it('goBackStep vuelve al último set registrado cuando se saltó un ejercicio incompleto', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);

  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '11' } });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();

  // Saltar ejercicio habiendo hecho solo 1 de 2 series
  fireEvent.click(screen.getByRole('button', { name: /Saltar ejercicio/ }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Plancha' })).toBeTruthy();

  // Volver atrás debe regresar a Serie 1 de 2 (la última realmente registrada), no a Serie 2 de 2
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('11');
});

it('no pone aria-live en el cronómetro y anuncia hitos en una región status separada', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  const { container } = render(<ReproductorRutina />);

  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  expect(await screen.findByText('Descanso')).toBeTruthy();

  const clock = container.querySelector('.player-clock');
  expect(clock?.getAttribute('aria-live')).toBeNull();

  const liveRegion = screen.getByRole('status');
  expect(liveRegion.getAttribute('aria-live')).toBe('polite');
  expect(liveRegion.textContent).toContain('Descanso de 45 segundos');
});

it('workout-audio: espera resume() si AudioContext está suspendido y difiere speak() solo si habla', async () => {
  const startOsc = vi.fn();
  const stopOsc = vi.fn();
  const resume = vi.fn(async () => {
    ctx.state = 'running';
  });
  const ctx: any = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume,
    createOscillator: () => ({
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: startOsc,
      stop: stopOsc,
    }),
    createGain: () => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }),
  };
  vi.stubGlobal('AudioContext', function MockAudioContext() {
    return ctx;
  } as any);

  playTone(720, 90);
  expect(resume).toHaveBeenCalledTimes(1);
  expect(startOsc).not.toHaveBeenCalled();
  await waitFor(() => expect(startOsc).toHaveBeenCalledTimes(1));

  vi.useFakeTimers();
  const cancel = vi.fn();
  const speak = vi.fn();
  const synth = { speaking: true, pending: false, cancel, speak };
  vi.stubGlobal('speechSynthesis', synth as any);
  vi.stubGlobal('SpeechSynthesisUtterance', function MockUtt(this: any, text: string) {
    this.text = text;
  } as any);

  speakEs('¡Vamos!', 'voice');
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(speak).not.toHaveBeenCalled();
  vi.advanceTimersByTime(70);
  expect(speak).toHaveBeenCalledTimes(1);

  stopSpeech();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ---- Sesión combinada ----
const timedEx = (exercise_id: string, name: string, work_s: number, rest_s: number) => ({
  exercise_id,
  name,
  images: [`/ex/${exercise_id}/0.jpg`],
  place: 'casa',
  work_s,
  rest_s,
});
const combinedDraft = {
  ...sampleDraft,
  workout: {
    ...sampleDraft.workout,
    warmup_block: {
      duration_min: 2,
      exercises: [
        timedEx('fx_Dumbbell_Squat', 'Sentadilla con mancuernas', 50, 10),
        timedEx('fx_Dead_Bug', 'Bicho muerto', 50, 10),
      ],
    },
    gym_exercises: [{ ...sampleDraft.workout.gym_exercises[0], sets: 1 }],
    cardio_block: {
      ...timedEx('fx_Rope_Jumping', 'Salto con cuerda', 30, 30),
      duration_min: 3,
      rounds: 3,
      level: 2,
      impact: true,
    },
    combine: 'cuerda',
  },
};
const FAKE = { toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as any };
const advance = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
  });
const tapBtn = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
const openCombined = async (onDone = vi.fn()) => {
  await localDb.meta.put({ key: 'workout_draft', value: combinedDraft });
  const r = render(<ReproductorRutina onDone={onDone} />);
  await screen.findByText('Calentamiento');
  return r;
};
const savedSets = async () => {
  tapBtn(/Guardar entreno/);
  await waitFor(() => expect(save).toHaveBeenCalledWith('workout', expect.anything()));
  return () => save.mock.calls.filter((c: any[]) => c[0] === 'gym_set').map((c: any[]) => c[1]);
};

it('el modo guiado muestra los pasos del ejercicio de calentamiento', async () => {
  const w = combinedDraft.workout;
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      ...combinedDraft,
      workout: { ...w, warmup_block: { ...w.warmup_block, exercises: [w.warmup_block.exercises[1]] } },
    },
  });
  render(<ReproductorRutina onDone={vi.fn()} />);
  expect(await screen.findByRole('list', { name: 'Cómo hacer Bicho muerto' })).toBeTruthy();
});

it('en las pesas los pasos empiezan plegados', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina onDone={vi.fn()} />);
  const details = (await screen.findByText('Cómo se hace')).closest('details')!;
  expect(details.open).toBe(false);
  expect(details.textContent).toContain('Pies al ancho de los hombros');
});

it('los pasos abiertos se cierran al cambiar de ejercicio', () => {
  const steps = (id: string) => <HowToSteps id={id} name={id} collapsible />;
  const { container, rerender } = render(steps('ex_plancha'));
  container.querySelector('details')!.open = true;
  rerender(steps('ex_superman'));
  expect(container.querySelector('details')!.open).toBe(false);
});

it('playerSteps: sin bloques devuelve los mismos ejercicios; con bloques, calentamiento, pesas y cardio', () => {
  expect(playerSteps(sampleDraft.workout as any)).toEqual(sampleDraft.workout.gym_exercises);
  expect(playerSteps(combinedDraft.workout as any).map((s) => [s.block, s.exercise_id, s.sets, s.reps])).toEqual([
    ['calentamiento', 'fx_Dumbbell_Squat', 1, 50],
    ['calentamiento', 'fx_Dead_Bug', 1, 50],
    [undefined, 'fx_Dumbbell_Squat', 1, 10],
    ['cardio', 'fx_Rope_Jumping', 3, 30],
  ]);
});

it('una sesión guardada antes de los bloques no se restaura en la combinada', async () => {
  const oldKey = sessionKeyFor(sampleDraft as any);
  expect(oldKey).toBe('brazada.player_state.2026-12-10.gym_casa_fuerza_core');
  expect(sessionKeyFor(combinedDraft as any)).not.toBe(oldKey);
  sessionStorage.setItem(oldKey, JSON.stringify({ phase: 'work', exIdx: 1, setIdx: 0, logged: [] }));
  await openCombined();
  expect(screen.getByText('Paso 1 de 2')).toBeTruthy();
});

it('recorre las tres partes: el primer paso espera, los intervalos arrancan solos y todo se guarda', async () => {
  await openCombined();
  expect(screen.queryByLabelText('Kg')).toBeNull();
  expect(screen.queryByLabelText('RIR')).toBeNull();
  vi.useFakeTimers(FAKE);
  await advance(5000);
  expect(screen.getByText('0:50')).toBeTruthy();
  tapBtn(/Empezar 50 s/);
  await advance(50_250);
  expect(screen.getByText('Descanso')).toBeTruthy();
  await advance(10_250); // cambio: el segundo paso arranca solo
  await advance(50_250);
  await advance(10_250);
  // Las pesas no heredan los 50 s del calentamiento aunque sea el mismo ejercicio.
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText(/^Kg/) as HTMLInputElement).value).toBe('10');
  tapBtn(/Terminé la serie/);
  await advance(45_250);
  expect(screen.getByText('Intervalo 1 de 3')).toBeTruthy();
  await advance(30_250);
  await advance(30_250);
  expect(screen.getByText('Intervalo 2 de 3')).toBeTruthy();
  await advance(12_000);
  tapBtn(/Terminar antes/);
  await advance(30_250);
  expect(screen.getByText('Intervalo 3 de 3')).toBeTruthy();
  await advance(30_250);
  expect(screen.getByRole('heading', { name: '¡Rutina terminada!' })).toBeTruthy();
  vi.useRealTimers();
  const sets = await savedSets();
  await waitFor(() => expect(sets()).toHaveLength(6));
  const timedRow = { reps: null, weight_kg: null, rir: null };
  expect(sets()).toEqual([
    expect.objectContaining({ ...timedRow, exercise_id: 'fx_Dumbbell_Squat', block: 'calentamiento', duration_s: 50 }),
    expect.objectContaining({ ...timedRow, exercise_id: 'fx_Dead_Bug', block: 'calentamiento', duration_s: 50 }),
    expect.objectContaining({ exercise_id: 'fx_Dumbbell_Squat', reps: 10, weight_kg: 10 }),
    expect.objectContaining({ ...timedRow, block: 'cardio', duration_s: 30, rounds: 3 }),
    expect.objectContaining({ ...timedRow, block: 'cardio', duration_s: 12, rounds: 3 }),
    expect.objectContaining({ ...timedRow, block: 'cardio', duration_s: 30, rounds: 3 }),
  ]);
  expect('block' in sets()[2]).toBe(false);
});

it('saltar sin empezar no guarda fila, y volver atrás no borra el registro de otro intervalo', async () => {
  await openCombined();
  vi.useFakeTimers(FAKE);
  tapBtn(/Saltar ejercicio/);
  tapBtn(/Saltar ejercicio/);
  tapBtn(/Saltar ejercicio/);
  expect(screen.getByText('Intervalo 1 de 3')).toBeTruthy();
  tapBtn(/Empezar 30 s/);
  await advance(30_250);
  tapBtn(/Saltar descanso/);
  tapBtn('Pausar');
  await advance(60_000);
  expect(screen.getByText('0:30')).toBeTruthy();
  tapBtn(/Saltar intervalo/);
  expect(screen.getByText('Intervalo 3 de 3')).toBeTruthy();
  tapBtn('Anterior');
  expect(screen.getByText('Intervalo 2 de 3')).toBeTruthy();
  tapBtn(/Saltar intervalo/);
  tapBtn(/Saltar intervalo/);
  vi.useRealTimers();
  const sets = await savedSets();
  await waitFor(() => expect(sets()).toHaveLength(1));
  expect(sets()[0]).toMatchObject({ block: 'cardio', duration_s: 30 });
});

it('volver durante el descanso repite el intervalo completo y sustituye su registro', async () => {
  await openCombined();
  vi.useFakeTimers(FAKE);
  tapBtn(/Empezar 50 s/);
  await advance(20_000);
  tapBtn(/Terminar antes/);
  tapBtn('Anterior');
  expect(screen.getByText('0:50')).toBeTruthy();
  tapBtn(/Empezar 50 s/);
  await advance(50_250);
  tapBtn(/Saltar descanso/);
  tapBtn(/Salir de la rutina/);
  tapBtn('Terminar y revisar');
  vi.useRealTimers();
  const sets = await savedSets();
  await waitFor(() => expect(sets()).toHaveLength(1));
  expect(sets()[0]).toMatchObject({ block: 'calentamiento', duration_s: 50 });
});

it('guardado atómico: si falla una serie no queda entreno a medias', async () => {
  const actual = await vi.importActual<typeof import('../../src/web/db/local')>('../../src/web/db/local');
  let sets = 0;
  save.mockImplementation((async (entity: any, data: any) => {
    if (entity === 'gym_set' && ++sets === 2) throw new Error('disco lleno');
    await actual.save(entity, data);
  }) as any);
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina onDone={vi.fn()} />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Terminé la serie/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar ejercicio/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Guardar entreno/ }));

  expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
  expect(await localDb.table('workout').count()).toBe(0);
  expect(await localDb.table('gym_set').count()).toBe(0);
  expect(await localDb.outbox.count()).toBe(0);
  expect(await localDb.meta.get('workout_draft')).toBeTruthy();
  save.mockImplementation(async () => {});
});

it('pausa en una serie de fuerza congela el reloj de la sesión', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  await act(async () => {
    vi.advanceTimersByTime(60_000);
  });
  expect(screen.getByText(/· 0:00/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Seguir' })).toBeTruthy();
});

const estimated = (exercise_id = 'fx_Dumbbell_Squat', est_weight_kg = 12) => {
  const [squat] = sampleDraft.workout.gym_exercises;
  const { weight_kg: _w, progression_note: _n, ...bare } = squat;
  return {
    ...sampleDraft,
    workout: { ...sampleDraft.workout, gym_exercises: [{ ...bare, exercise_id, weight_kg: null, est_weight_kg }] },
  };
};
const kgField = (label = 'Kg') => screen.getByLabelText(label) as HTMLInputElement;

it('peso estimado: viene escrito, se puede cambiar y la serie 2 conserva lo que se escribió', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: estimated() });
  render(<ReproductorRutina />);
  expect(await screen.findByText('10 reps · ~12 kg')).toBeTruthy();
  expect(screen.getByText(/^Empieza con ~12 kg cada una · estimado\./)).toBeTruthy();
  expect(kgField('Kg cada una').value).toBe('12');
  fireEvent.input(kgField('Kg cada una'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Terminé la serie' }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  await waitFor(() => expect(kgField('Kg cada una').value).toBe(''));
});

it('en libras, el texto y el campo dicen lo mismo y la barra vacía es de 45', async () => {
  const { setUnits } = await import('../../src/web/units');
  setUnits('imperial');
  await localDb.meta.put({ key: 'workout_draft', value: estimated('ex_press_banca', 20) });
  render(<ReproductorRutina />);
  expect(await screen.findByText(/^Empieza con ~45 lb total con barra · estimado/)).toBeTruthy();
  expect(kgField('Lb').value).toBe('45');
  setUnits('metric');
});

// ---- Ritmo, esfuerzo y resumen ----
const FRAMES = {
  toFake: [
    'Date',
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
    'performance',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as any,
};
const openSample = async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  const r = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  return r;
};
const edit = (label: string, value: string) => {
  const el = screen.getByLabelText(label);
  act(() => el.focus());
  fireEvent.input(el, { target: { value } });
  act(() => el.blur());
};
const count = (c: Element) => c.querySelector('.stage-count strong')?.textContent;

it('el ritmo espera un toque, cuenta 3-2-1 y las repeticiones, y no registra ni cierra la serie', async () => {
  vi.useFakeTimers(FRAMES);
  const { container } = await openSample();
  await advance(8000);
  expect(count(container)).toBe('0');
  tapBtn('Empezar con ritmo');
  expect(document.querySelector('.count-in strong')?.textContent).toBe('3');
  await advance(3200);
  expect(document.querySelector('.count-in')).toBeNull();
  await advance(12_000);
  const mid = Number(count(container));
  expect(mid).toBeGreaterThan(1);
  tapBtn('Pausar');
  await advance(20_000);
  expect(Number(count(container))).toBe(mid);
  tapBtn('Seguir');
  await advance(60_000);
  expect(count(container)).toBe('10');
  expect(screen.getByText('Serie 1 de 2')).toBeTruthy();
  expect(screen.queryByText('Descanso')).toBeNull();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('10');
}, 20_000);

it('tras el descanso natural la serie arranca sola; al volver atrás espera', async () => {
  vi.useFakeTimers(FRAMES);
  const { container } = await openSample();
  tapBtn('Terminé la serie');
  await advance(43_000);
  expect(document.querySelector('.count-in')).toBeTruthy();
  await advance(2500);
  await advance(6000);
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  expect(Number(count(container))).toBeGreaterThan(0);
  tapBtn('Anterior');
  await advance(8000);
  expect(count(container)).toBe('0');
});

it('con movimiento reducido nada arranca solo', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduce'),
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.useFakeTimers(FRAMES);
  const { container } = await openSample();
  tapBtn('Terminé la serie');
  tapBtn(/Saltar descanso/);
  await advance(8000);
  expect(count(container)).toBe('0');
  expect(screen.getByRole('button', { name: 'Empezar con ritmo' })).toBeTruthy();
  vi.unstubAllGlobals();
});

it('el esfuerzo propone el peso siguiente, se ve y se puede ajustar', async () => {
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn('Fácil');
  expect(screen.getByText('12 kg (+2)')).toBeTruthy();
  tapBtn('Pesada');
  expect(screen.getByText('8 kg (−2)')).toBeTruthy();
  tapBtn('Más peso');
  tapBtn('Más peso');
  expect(screen.getByText('12 kg (+2)')).toBeTruthy();
  tapBtn(/Saltar descanso/);
  await waitFor(() => expect((screen.getByLabelText(/^Kg/) as HTMLInputElement).value).toBe('12'));
});

it('corregir en el descanso cambia lo registrado', async () => {
  await openSample();
  tapBtn('Terminé la serie');
  edit('Repeticiones hechas', '8');
  edit('Peso usado (kg cada una)', '9');
  expect(screen.getByText('Hiciste 8 reps')).toBeTruthy();
  expect(document.querySelector('.player-fix summary')?.textContent).toBe('9 kg · Corregir');
  tapBtn(/Salir de la rutina/);
  tapBtn('Terminar y revisar');
  const sets = await savedSets();
  await waitFor(() => expect(sets()).toEqual([expect.objectContaining({ reps: 8, weight_kg: 9 })]));
});

it('el final muestra kilos, marca nueva y músculos', async () => {
  await localDb.exercises.put({
    id: 'fx_Dumbbell_Squat',
    name: 'Sentadilla con mancuernas',
    muscle_groups: ['cuádriceps'],
    place: 'mancuernas',
    images: [],
  } as any);
  await localDb.table('workout').put({ id: 'w0', local_date: '2026-12-01' });
  await localDb
    .table('gym_set')
    .put({ id: 'g0', workout_id: 'w0', exercise_id: 'fx_Dumbbell_Squat', reps: 10, weight_kg: 8 });
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn(/Salir de la rutina/);
  tapBtn('Terminar y revisar');
  expect(await screen.findByText('200 kg')).toBeTruthy();
  expect(screen.getByRole('list', { name: 'Marcas nuevas' }).textContent).toContain('10 kg × 10');
  expect(screen.getByRole('list', { name: 'Músculos trabajados' }).textContent).toContain('Cuádriceps');
});

it('una sesión guardada por la versión anterior se retoma', async () => {
  sessionStorage.setItem(
    sessionKeyFor(sampleDraft as any),
    JSON.stringify({
      phase: 'work',
      exIdx: 0,
      setIdx: 1,
      paused: false,
      startedAtMs: null,
      elapsedBaseMs: 0,
      repsInput: '9',
      weightInput: '10',
      rirInput: '2',
      logged: [
        { exercise_id: 'fx_Dumbbell_Squat', name: 'Sentadilla con mancuernas', reps: '9', weight_kg: '10', rir: '2' },
      ],
    }),
  );
  await openSample();
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('9');
});

it('la serie siguiente anota la meta y el título dice el peso que se va a guardar', async () => {
  await openSample();
  tapBtn('Terminé la serie');
  edit('Repeticiones hechas', '6');
  tapBtn('Fácil');
  tapBtn(/Saltar descanso/);
  await screen.findByText('Serie 2 de 2');
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('10');
  expect(document.querySelector('.player-target')?.textContent).toBe('10 reps · 12 kg');
});

it('corregir solo las repeticiones respeta el peso ajustado a mano', async () => {
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn('Más peso');
  edit('Repeticiones hechas', '8');
  expect(screen.getByText('12 kg (+2)')).toBeTruthy();
});

it('el descanso espera mientras se corrige y no guarda números a medias', async () => {
  vi.useFakeTimers(FRAMES);
  await openSample();
  tapBtn('Terminé la serie');
  const kg = screen.getByLabelText(/^Peso usado \(kg/);
  act(() => kg.focus());
  fireEvent.input(kg, { target: { value: '1' } });
  await advance(60_000);
  expect(screen.getByText('Descanso')).toBeTruthy();
  expect(screen.getByText('Hiciste 10 reps')).toBeTruthy();
  expect(document.querySelector('.player-fix summary')?.textContent).toBe('10 kg · Corregir');
  fireEvent.input(kg, { target: { value: '12' } });
  act(() => kg.blur());
  await advance(1000);
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText(/^Kg/) as HTMLInputElement).value).toBe('12');
});

it('una plancha cortada guarda los segundos aguantados y se puede corregir al final', async () => {
  await openSample();
  vi.useFakeTimers(FRAMES);
  tapBtn(/Saltar ejercicio/);
  await advance(100);
  tapBtn(/Empezar 40 s/);
  await advance(10_000);
  tapBtn('Terminé la serie');
  await advance(100);
  expect(screen.getByText('Hiciste 5 s')).toBeTruthy();
  vi.useRealTimers();
  edit('Segundos hechos', '7');
  const sets = await savedSets();
  await waitFor(() => expect(sets()).toEqual([expect.objectContaining({ exercise_id: 'ex_plancha', reps: 7 })]));
});

it('tocar el 3-2-1 pausa; empezar estando en pausa reanuda', async () => {
  vi.useFakeTimers(FRAMES);
  const { container } = await openSample();
  tapBtn('Pausar');
  await advance(100);
  tapBtn('Empezar con ritmo');
  await advance(100);
  expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
  fireEvent.click(document.querySelector('.count-in')!);
  await advance(9000);
  expect(document.querySelector('.count-in')).toBeNull();
  expect(count(container)).toBe('0');
  tapBtn('Seguir');
  await advance(3500);
  await advance(6000);
  expect(Number(count(container))).toBeGreaterThan(0);
});

it('apagar el conteo a media serie y volver no salta repeticiones', async () => {
  vi.useFakeTimers(FRAMES);
  const { container } = await openSample();
  tapBtn('Empezar con ritmo');
  await advance(3200);
  await advance(6000);
  tapBtn('Sin conteo');
  await advance(25_000);
  tapBtn('Normal');
  await advance(1000);
  expect(count(container)).toBe('0');
  expect(screen.getByRole('button', { name: 'Empezar con ritmo' })).toBeTruthy();
});

it('si el descanso terminó hace rato, al volver no hay 3-2-1 tapando la pantalla: la serie ya se puede marcar', async () => {
  vi.useFakeTimers(FRAMES);
  await openSample();
  tapBtn('Terminé la serie');
  await advance(1000);
  vi.setSystemTime(Date.now() + 120_000);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await advance(100);
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
  await advance(4000);
  expect(document.querySelector('.count-in')).toBeNull();
  expect(screen.getByRole('button', { name: 'Terminé la serie' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Empezar con ritmo' })).toBeTruthy();
});

// ---- Avance que sobrevive al cierre y resumen con regreso ----
const summary = () => screen.findByRole('heading', { level: 2, name: '¡Rutina terminada!' });
const repsSaved = () =>
  save.mock.calls.filter((c: any[]) => c[0] === 'gym_set').map((c: any[]) => [c[1].exercise_id, c[1].reps]);

it('al reabrir horas después vuelve en pausa, sin sumar el tiempo cerrado ni registrar la plancha que corría', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  const v = await openSample();
  tapBtn('Saltar ejercicio');
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await act(async () => {
    vi.advanceTimersByTime(12_000);
  });
  await waitFor(async () => expect((await activeRow())?.state.timedRunning).toBe(true));
  v.unmount();
  sessionStorage.clear();
  vi.setSystemTime(new Date('2026-12-10T13:00:00Z'));
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  expect(screen.getAllByRole('button', { name: 'Seguir' }).length).toBeGreaterThan(0);
  expect(document.querySelector('.subbar-sub')?.textContent).toMatch(/· 0:1\d$/);
  expect((await activeRow()).state.logged).toEqual([]);
});

it('la flecha del resumen regresa a la rutina sin perder ni duplicar series', async () => {
  const onDone = vi.fn();
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina onDone={onDone} />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  tapBtn('Terminé la serie');
  tapBtn('Salir de la rutina');
  tapBtn('Terminar y revisar');
  await summary();
  tapBtn('Volver a la rutina');
  expect(onDone).not.toHaveBeenCalled();
  expect(await screen.findByText('Sigue · Serie 2 de 2')).toBeTruthy();
  tapBtn(/Saltar descanso/);
  await screen.findByText('Serie 2 de 2');
  tapBtn('Terminé la serie');
  tapBtn(/Saltar descanso/);
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  tapBtn('Terminé la serie');
  await summary();
  // La última serie ya está registrada: vuelve al descanso y de ahí al resumen, sin repetirla.
  tapBtn('Volver a la rutina');
  tapBtn('Ver resumen');
  await summary();
  tapBtn(/Guardar entreno/);
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(repsSaved()).toEqual([
    ['fx_Dumbbell_Squat', 10],
    ['fx_Dumbbell_Squat', 10],
    ['ex_plancha', 40],
  ]);
});

it('«Anterior» desde la última serie registrada la deshace', async () => {
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn('Saltar descanso');
  tapBtn('Saltar ejercicio');
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  tapBtn('Terminé la serie');
  await summary();
  tapBtn('Volver a la rutina');
  tapBtn('Anterior');
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  await waitFor(async () => expect((await activeRow()).state.logged).toHaveLength(1));
});

it('descartar desde el resumen pide confirmación', async () => {
  const onDone = vi.fn();
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina onDone={onDone} />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  tapBtn('Terminé la serie');
  tapBtn('Salir de la rutina');
  tapBtn('Terminar y revisar');
  await summary();
  tapBtn('Descartar entreno');
  expect(onDone).not.toHaveBeenCalled();
  tapBtn('Seguir aquí');
  expect(await activeRow()).toBeTruthy();
  tapBtn('Descartar entreno');
  tapBtn('Sí, descartar');
  expect(onDone).toHaveBeenCalled();
  await waitFor(async () => expect(await activeRow()).toBeUndefined());
});

it('si el guardado falla, el avance sigue en el teléfono', async () => {
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn('Salir de la rutina');
  tapBtn('Terminar y revisar');
  await summary();
  save.mockImplementationOnce(async () => {
    throw new Error('sin espacio');
  });
  tapBtn(/Guardar entreno/);
  expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
  expect((await activeRow()).state.logged).toHaveLength(1);
});

it('el encabezado cuenta la serie que se está haciendo', async () => {
  await openSample();
  expect(document.querySelector('.subbar-sub')?.textContent).toContain('Serie 1 de 3');
  tapBtn('Terminé la serie');
  tapBtn('Saltar descanso');
  await screen.findByText('Serie 2 de 2');
  expect(document.querySelector('.subbar-sub')?.textContent).toContain('Serie 2 de 3');
});

it('dos toques en Guardar dejan un solo entreno', async () => {
  const onDone = vi.fn();
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina onDone={onDone} />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  tapBtn('Terminé la serie');
  tapBtn('Salir de la rutina');
  tapBtn('Terminar y revisar');
  await summary();
  const b = screen.getByRole('button', { name: /Guardar entreno/ });
  b.click();
  b.click();
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(save.mock.calls.filter((c: any[]) => c[0] === 'workout')).toHaveLength(1);
  expect(onDone).toHaveBeenCalledTimes(1);
});

it('si la última plancha termina con la pregunta de salida abierta, el resumen no ofrece descartar', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn('Saltar descanso');
  tapBtn('Saltar ejercicio');
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await act(async () => {
    vi.advanceTimersByTime(6000);
  });
  tapBtn('Salir de la rutina');
  await act(async () => {
    vi.advanceTimersByTime(40_250);
  });
  vi.useRealTimers();
  await summary();
  expect(screen.queryByText('Sí, descartar')).toBeNull();
});

it('«Terminar y revisar» a media intervalo cuenta lo hecho', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  await openCombined();
  fireEvent.click(screen.getByRole('button', { name: /^Empezar/ }));
  await act(async () => {
    vi.advanceTimersByTime(20_000);
  });
  tapBtn('Salir de la rutina');
  // Aún sin nada registrado, pero ya hay segundos hechos: también pregunta.
  expect(document.querySelector('.player-exit-card')?.textContent).toContain('Llevas 20 s de este paso.');
  tapBtn('Terminar y revisar');
  vi.useRealTimers();
  await summary();
  expect((await activeRow()).state.logged).toEqual([
    expect.objectContaining({ block: 'calentamiento', duration_s: 20 }),
  ]);
});

// ---- «Hiciste − 10 +» ----
it('− y + corrigen las repeticiones sin tocar el peso ajustado ni parar el descanso', async () => {
  vi.useFakeTimers(FRAMES);
  await openSample();
  tapBtn('Terminé la serie');
  tapBtn('Más peso');
  tapBtn('Menos repeticiones');
  tapBtn('Menos repeticiones');
  expect(screen.getByText('Hiciste 8 reps')).toBeTruthy();
  expect(screen.getByText('12 kg (+2)')).toBeTruthy();
  // Entrar y salir del campo sin escribir no devuelve el valor anterior.
  const reps = screen.getByLabelText('Repeticiones hechas') as HTMLInputElement;
  expect(reps.value).toBe('8');
  act(() => {
    reps.focus();
    reps.blur();
  });
  expect(screen.getByText('Hiciste 8 reps')).toBeTruthy();
  for (let i = 0; i < 12; i++) tapBtn('Menos repeticiones');
  expect(screen.getByText('Hiciste 1 rep')).toBeTruthy();
  await advance(47_000);
  expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
});

it('en el resumen, una plancha se corrige de 5 en 5 segundos', async () => {
  await openSample();
  tapBtn('Saltar ejercicio');
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
  tapBtn('Terminé la serie');
  await summary();
  tapBtn('Más segundos');
  expect(screen.getByText('Hiciste 45 s')).toBeTruthy();
  const sets = await savedSets();
  await waitFor(() => expect(sets()).toEqual([expect.objectContaining({ exercise_id: 'ex_plancha', reps: 45 })]));
});

// ---- 5 segundos para colocarse ----
const plank = async () => {
  vi.useFakeTimers(FRAMES);
  const v = await openSample();
  tapBtn('Saltar ejercicio');
  await advance(100);
  tapBtn(/Empezar 40 s/);
  await advance(50);
  return v;
};
const prep = () => document.querySelector('.count-in strong')?.textContent;
const clock = () => document.querySelector('.player-clock')?.textContent;

it('la plancha da 5 segundos y después cuenta los 40 completos', async () => {
  await plank();
  expect(prep()).toBe('5');
  expect(clock()).toBe('0:40');
  await advance(3000);
  expect(prep()).toBe('2');
  await advance(2300);
  expect(prep()).toBeUndefined();
  expect(clock()).toBe('0:40');
  await advance(10_000);
  expect(clock()).toBe('0:30');
  await advance(30_000);
  vi.useRealTimers();
  await summary();
  expect(screen.getByText('Hiciste 40 s')).toBeTruthy();
});

it('la preparación se pausa, y el botón principal la salta sin registrar', async () => {
  await plank();
  await advance(2000);
  fireEvent.click(document.querySelector('.count-in')!);
  await advance(20_000);
  expect(prep()).toBeUndefined();
  expect(clock()).toBe('0:40');
  tapBtn('Seguir');
  await advance(100);
  expect(prep()).toBe('3');
  tapBtn('Empezar ya');
  await advance(100);
  expect(prep()).toBeUndefined();
  expect(screen.queryByText('¡Rutina terminada!')).toBeNull();
  await advance(5000);
  expect(clock()).toBe('0:35');
  tapBtn('Terminé la serie');
  await advance(100);
  expect(screen.getByText('Hiciste 5 s')).toBeTruthy();
});

it('salir al resumen en plena preparación y volver no deja el reloj pasado de la meta', async () => {
  await plank();
  tapBtn('Salir de la rutina');
  await advance(100);
  if (screen.queryByRole('button', { name: 'Terminar y revisar' })) {
    tapBtn('Terminar y revisar');
    await advance(100);
    tapBtn('Volver a la rutina');
    await advance(100);
    expect(clock()).toBe('0:40');
  }
});

it('volver de segundo plano con la plancha vencida la registra completa', async () => {
  await plank();
  vi.setSystemTime(Date.now() + 120_000);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await advance(100);
  expect(screen.getByText('Hiciste 40 s')).toBeTruthy();
});

it('un toque tardío o doble en «Empezar ya» no cierra la plancha con 1 segundo', async () => {
  await plank();
  tapBtn('Empezar ya');
  await advance(50);
  tapBtn('Terminé la serie');
  await advance(100);
  expect(screen.queryByText('¡Rutina terminada!')).toBeNull();
  await advance(3000);
  tapBtn('Terminé la serie');
  await advance(100);
  expect(screen.getByText('¡Rutina terminada!')).toBeTruthy();
  expect(screen.getByText('Hiciste 3 s')).toBeTruthy();
});

it('atrás en plena preparación: la pregunta se ve y la cuenta espera', async () => {
  vi.useFakeTimers(FRAMES);
  await openSample();
  tapBtn('Terminé la serie');
  await advance(100);
  tapBtn(/Saltar descanso/);
  await advance(100);
  tapBtn('Saltar ejercicio');
  await advance(100);
  tapBtn(/Empezar 40 s/);
  await advance(1100);
  tapBtn('Salir de la rutina');
  await advance(100);
  expect(screen.getByText('¿Salir de la rutina?')).toBeTruthy();
  expect(prep()).toBeUndefined();
  await advance(20_000);
  // Al quedarse, la cuenta sigue sola donde se detuvo.
  tapBtn('Seguir entrenando');
  await advance(100);
  expect(prep()).toBe('4');
});

it('volver a una plancha cortada por error propone otra vez la meta completa', async () => {
  await plank();
  await advance(10_000);
  tapBtn('Terminé la serie');
  await advance(100);
  tapBtn('Volver a la rutina');
  await advance(100);
  tapBtn('Anterior');
  await advance(100);
  expect(screen.getByRole('button', { name: /Empezar 40 s|^Seguir$/ })).toBeTruthy();
  expect(clock()).toBe('0:40');
});

it('en casa, − y + recorren tus pesos y se apagan en el último', async () => {
  localStorage.setItem(
    'brazada.training_profile',
    JSON.stringify({
      ...PARITY_PROFILE,
      equipment: {
        ...PARITY_PROFILE.equipment,
        casa_detalle: {
          ...PARITY_PROFILE.equipment.casa_detalle,
          dumbbells: { fixed: [5, 10, 15].map((kg) => ({ kg, count: 2 })), adjustable: null },
        },
      },
    }),
  );
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  const more = (await screen.findByRole('button', { name: 'Más peso' })) as HTMLButtonElement;
  fireEvent.click(more);
  expect(screen.getByText(/15 kg \(\+5\)/)).toBeTruthy();
  expect(more.disabled).toBe(true);
});

it('dice que el peso es de cada mancuerna y guarda lo escrito, no la suma', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' });
  expect(screen.getByLabelText('Kg cada una')).toBeTruthy();
  expect(screen.getByText('Si son distintas, anota la más ligera.')).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Kg cada una'), { target: { value: '8' } });
  fireEvent.click(screen.getByRole('button', { name: /Terminé la serie/ }));
  expect(((await screen.findByLabelText('Peso usado (kg cada una)')) as HTMLInputElement).value).toBe('8');
});
it('con una sola pieza dice solo «Kg»', async () => {
  const [squat, plank] = sampleDraft.workout.gym_exercises;
  const goblet = { ...squat, exercise_id: 'ex_sentadilla_goblet', name: 'Sentadilla goblet' };
  await localDb.meta.put({
    key: 'workout_draft',
    value: { ...sampleDraft, workout: { ...sampleDraft.workout, gym_exercises: [goblet, plank] } },
  });
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Sentadilla goblet' });
  expect(screen.getByLabelText('Kg')).toBeTruthy();
  expect(screen.queryByText(/anota la más ligera/)).toBeNull();
});
