import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/preact';

const save = vi.fn(async () => {});
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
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
  expect((screen.getByLabelText('Kg') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('RIR') as HTMLInputElement).value).toBe('');

  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '12' } });
  fireEvent.input(screen.getByLabelText('RIR'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));

  // Descanso entre series con vista previa y +15 s
  expect(await screen.findByText('Descanso')).toBeTruthy();
  expect(screen.getByText('0:45')).toBeTruthy();
  expect(screen.getByText('Sigue · Serie 2 de 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '+15 s' }));
  expect(screen.getByText('1:00')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));

  // Serie 2 hereda reps=12, kg=10 y el RIR anterior
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('12');
  expect((screen.getByLabelText('Kg') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('RIR') as HTMLInputElement).value).toBe('2');

  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
  expect(await screen.findByText('Sigue · Serie 1 de 1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));

  // Plancha (isométrico por tiempo)
  expect(await screen.findByRole('heading', { level: 2, name: 'Plancha' })).toBeTruthy();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await act(async () => {
    vi.advanceTimersByTime(40_250);
  });
  vi.useRealTimers();

  expect(await screen.findByRole('heading', { level: 2, name: '¡Rutina terminada!' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Guardar entreno/ }));

  await waitFor(() => expect(save).toHaveBeenCalledWith('workout', expect.objectContaining({
    kind: 'gym',
    activity: 'casa',
    local_date: '2026-12-10',
    rpe: 5,
    notes: 'Fuerza en casa',
  })));

  const setCalls = save.mock.calls.filter((c: any[]) => c[0] === 'gym_set').map((c: any[]) => c[1]);
  expect(setCalls).toEqual([
    expect.objectContaining({ ord: 1, exercise_id: 'fx_Dumbbell_Squat', reps: 12, weight_kg: 10, rir: 2 }),
    expect.objectContaining({ ord: 2, exercise_id: 'fx_Dumbbell_Squat', reps: 12, weight_kg: 10, rir: 2 }),
    expect.objectContaining({ ord: 3, exercise_id: 'ex_plancha', reps: 40, weight_kg: null, rir: null }),
  ]);

  expect(await localDb.meta.get('workout_draft')).toBeUndefined();
  expect(sessionStorage.length).toBe(0);
  expect(onDone).toHaveBeenCalled();
});

it('cicla el modo de sonido (Voz → Pitidos → Silencio) y lo guarda en localStorage', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  render(<ReproductorRutina />);
  const btn = await screen.findByRole('button', { name: /Sonido: Voz/ });
  fireEvent.click(btn);
  expect(screen.getByRole('button', { name: /Sonido: Pitidos/ })).toBeTruthy();
  expect(localStorage.getItem('brazada.player_sound')).toBe('beeps');

  fireEvent.click(screen.getByRole('button', { name: /Sonido: Pitidos/ }));
  expect(screen.getByRole('button', { name: /Sonido: Silencio/ })).toBeTruthy();
  expect(localStorage.getItem('brazada.player_sound')).toBe('mute');
});

it('persiste el progreso en sessionStorage al recargar y lo limpia al salir sin guardar', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  const first = render(<ReproductorRutina onDone={vi.fn()} />);

  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();
  fireEvent.input(screen.getByLabelText('Reps'), { target: { value: '14' } });
  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
  expect(await screen.findByText('Descanso')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Saltar descanso/ }));
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();

  first.unmount();

  const onDone = vi.fn();
  render(<ReproductorRutina onDone={onDone} />);
  expect(await screen.findByText('Serie 2 de 2')).toBeTruthy();
  expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('14');

  fireEvent.click(screen.getByRole('button', { name: 'Salir de la rutina' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salir sin guardar' }));
  expect(onDone).toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it('recalcula temporizadores con timestamps reales al volver con visibilitychange', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: sampleDraft });
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));

  render(<ReproductorRutina />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Sentadilla con mancuernas' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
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
  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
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
  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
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
  const resume = vi.fn(async () => { ctx.state = 'running'; });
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
  vi.stubGlobal('AudioContext', function MockAudioContext() { return ctx; } as any);

  playTone(720, 90);
  expect(resume).toHaveBeenCalledTimes(1);
  expect(startOsc).not.toHaveBeenCalled();
  await waitFor(() => expect(startOsc).toHaveBeenCalledTimes(1));

  vi.useFakeTimers();
  const cancel = vi.fn();
  const speak = vi.fn();
  const synth = { speaking: true, pending: false, cancel, speak };
  vi.stubGlobal('speechSynthesis', synth as any);
  vi.stubGlobal('SpeechSynthesisUtterance', function MockUtt(this: any, text: string) { this.text = text; } as any);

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
const timedEx = (exercise_id: string, name: string, work_s: number, rest_s: number) =>
  ({ exercise_id, name, images: [`/ex/${exercise_id}/0.jpg`], place: 'casa', work_s, rest_s });
const combinedDraft = {
  ...sampleDraft,
  workout: {
    ...sampleDraft.workout,
    warmup_block: { duration_min: 2, exercises: [timedEx('fx_Dumbbell_Squat', 'Sentadilla con mancuernas', 50, 10), timedEx('fx_Dead_Bug', 'Bicho muerto', 50, 10)] },
    gym_exercises: [{ ...sampleDraft.workout.gym_exercises[0], sets: 1 }],
    cardio_block: { ...timedEx('fx_Rope_Jumping', 'Salto con cuerda', 30, 30), duration_min: 3, rounds: 3, level: 2, impact: true },
    combine: 'cuerda',
  },
};
const FAKE = { toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as any };
const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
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
  await localDb.meta.put({ key: 'workout_draft', value: { ...combinedDraft, workout: { ...w, warmup_block: { ...w.warmup_block, exercises: [w.warmup_block.exercises[1]] } } } });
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
    ['calentamiento', 'fx_Dumbbell_Squat', 1, 50], ['calentamiento', 'fx_Dead_Bug', 1, 50],
    [undefined, 'fx_Dumbbell_Squat', 1, 10], ['cardio', 'fx_Rope_Jumping', 3, 30],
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
  expect((screen.getByLabelText('Kg') as HTMLInputElement).value).toBe('10');
  tapBtn(/Serie lista/);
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
  tapBtn(/Guardar lo hecho/);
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
  fireEvent.click(screen.getByRole('button', { name: /Serie lista/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Serie lista/ }));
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
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(screen.getByText(/· 0:00/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Seguir' })).toBeTruthy();
});

const estimated = (exercise_id = 'fx_Dumbbell_Squat', est_weight_kg = 12) => {
  const [squat] = sampleDraft.workout.gym_exercises;
  const { weight_kg: _w, progression_note: _n, ...bare } = squat;
  return { ...sampleDraft, workout: { ...sampleDraft.workout, gym_exercises: [{ ...bare, exercise_id, weight_kg: null, est_weight_kg }] } };
};
const kgField = (label = 'Kg') => screen.getByLabelText(label) as HTMLInputElement;

it('peso estimado: viene escrito, se puede cambiar y la serie 2 conserva lo que se escribió', async () => {
  await localDb.meta.put({ key: 'workout_draft', value: estimated() });
  render(<ReproductorRutina />);
  expect(await screen.findByText('10 reps · ~12 kg · RIR 2')).toBeTruthy();
  expect(screen.getByText(/^Empieza con ~12 kg cada una · estimado\./)).toBeTruthy();
  expect(kgField().value).toBe('12');
  fireEvent.input(kgField(), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Serie lista' }));
  fireEvent.click(await screen.findByRole('button', { name: /Saltar descanso/ }));
  await waitFor(() => expect(kgField().value).toBe(''));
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
