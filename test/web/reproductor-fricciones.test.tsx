import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
const cues = vi.hoisted(() => ({ side: vi.fn() }));
vi.mock('../../src/web/rhythm-cues', async (orig) => ({ ...(await orig<any>()), sideCue: cues.side }));

import { localDb } from '../../src/web/db/local';
import { readActive } from '../../src/web/rutina-player';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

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
const advance = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
  });
const tapBtn = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
const ex = (exercise_id: string, name: string, over: object = {}) => ({
  exercise_id,
  name,
  images: [],
  sets: 2,
  reps: 10,
  rir: 2,
  rest_s: 45,
  ...over,
});
const visibility = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: v });
  document.dispatchEvent(new Event('visibilitychange'));
};
async function open(gym_exercises: object[], more: object = {}) {
  await localDb.meta.put({
    key: 'workout_draft',
    value: {
      date: '2026-12-10',
      workout: {
        kind: 'gym',
        activity: 'casa',
        template_id: 't',
        title: 'Rutina',
        focus: 'casa',
        estimated_duration_min: 30,
        target_rpe: 5,
        rationale_es: 'ok',
        gym_exercises,
        ...more,
      },
    },
  });
  const v = render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2 });
  return v;
}
const scroll = vi.fn();
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  cues.side.mockClear();
  scroll.mockClear();
  vi.stubGlobal('scrollTo', scroll);
  await Promise.all(localDb.tables.map((t) => t.clear()));
  history.replaceState(null, '', '/entreno/guiado');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  visibility('visible');
});

describe('volver arriba al cambiar lo que toca', () => {
  it('sube una vez por cambio y no al abrir', async () => {
    await open([ex('a', 'Sentadilla'), ex('b', 'Remo')]);
    expect(scroll).not.toHaveBeenCalled();
    tapBtn('Terminé la serie');
    expect(scroll.mock.calls).toEqual([[0, 0]]);
    tapBtn('+15 s');
    expect(scroll).toHaveBeenCalledTimes(1);
    tapBtn(/Saltar descanso/);
    expect(scroll).toHaveBeenCalledTimes(2);
    tapBtn('Saltar ejercicio');
    expect(scroll).toHaveBeenCalledTimes(3);
  });
  it('no se mueve mientras se escribe', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('a', 'Sentadilla')]);
    act(() => screen.getByLabelText('Reps').focus());
    tapBtn('Terminé la serie');
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    scroll.mockClear();
    act(() => screen.getByLabelText('Peso usado (kg)').focus());
    await advance(60_000);
    expect(scroll).not.toHaveBeenCalled();
  });
});

describe('3-2-1 al volver', () => {
  it('si el descanso venció con la pantalla oculta, al volver no tapa nada', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('a', 'Sentadilla')]);
    tapBtn('Terminé la serie');
    visibility('hidden');
    await advance(46_000);
    visibility('visible');
    await advance(500);
    expect(screen.getByText('Serie 2 de 2')).toBeTruthy();
    expect(document.querySelector('.count-in')).toBeNull();
    expect(screen.getByRole('button', { name: 'Empezar con ritmo' })).toBeTruthy();
  });
  it('tampoco arranca sola si el 3-2-1 ya había sonado hace rato', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('a', 'Sentadilla')]);
    tapBtn('Terminé la serie');
    act(() => screen.getByLabelText('Repeticiones hechas').focus());
    await advance(75_000);
    act(() => screen.getByLabelText('Repeticiones hechas').blur());
    await advance(500);
    expect(screen.getByRole('button', { name: 'Empezar con ritmo' })).toBeTruthy();
  });
  it('saltar el descanso mirando la pantalla sí cuenta 3-2-1', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('a', 'Sentadilla')]);
    tapBtn('Terminé la serie');
    tapBtn(/Saltar descanso/);
    await advance(100);
    expect(document.querySelector('.count-in')).toBeTruthy();
  });
});

describe('cambio de lado en ejercicios por tiempo', () => {
  const side = [ex('ex_plancha_lateral', 'Plancha lateral', { sets: 1, reps: 25 }), ex('a', 'Remo')];
  it('la plancha lateral cuenta la meta completa en cada lado y registra una serie', async () => {
    vi.useFakeTimers(FRAMES);
    await open(side);
    expect(screen.getByText('25 s por lado')).toBeTruthy();
    tapBtn(/Empezar 25 s/);
    await advance(10_000);
    expect(screen.getByText('Lado 1 de 2')).toBeTruthy();
    await advance(20_300);
    expect(cues.side).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.count-in p')?.textContent).toBe('Cambia de lado');
    await advance(5_000);
    expect(screen.getByText('Lado 2 de 2')).toBeTruthy();
    expect(screen.queryByText('Cambio')).toBeNull();
    await advance(25_500);
    expect(screen.getByText('Hiciste 25 s')).toBeTruthy();
  });
  it('cortar el primer lado pasa al segundo, y se anota el promedio de los dos', async () => {
    vi.useFakeTimers(FRAMES);
    await open(side);
    tapBtn(/Empezar 25 s/);
    await advance(5_000 + 18_000);
    tapBtn('Terminé este lado');
    await advance(300);
    expect(document.querySelector('.count-in p')?.textContent).toBe('Cambia de lado');
    await advance(5_000 + 12_000);
    tapBtn('Terminé la serie');
    await advance(100);
    expect(screen.getByText('Hiciste 15 s')).toBeTruthy();
  });
  it('preguntar si salir detiene el primer lado: el cambio no tapa la pregunta', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('a', 'Remo', { sets: 1 }), side[0]!]);
    tapBtn('Terminé la serie');
    tapBtn(/Saltar descanso/);
    tapBtn(/Empezar 25 s/);
    await advance(26_000);
    tapBtn('Salir de la rutina');
    await advance(6_000);
    expect(screen.getByText('¿Salir de la rutina?')).toBeTruthy();
    expect(document.querySelector('.count-in')).toBeNull();
  });
  it('seguir entrenando reanuda lo que se pausó al preguntar', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('a', 'Remo', { sets: 1 }), side[0]!]);
    tapBtn('Terminé la serie');
    tapBtn(/Saltar descanso/);
    tapBtn(/Empezar 25 s/);
    await advance(15_000);
    tapBtn('Salir de la rutina');
    await advance(5_000);
    tapBtn('Seguir entrenando');
    await advance(16_500);
    expect(document.querySelector('.count-in p')?.textContent).toBe('Cambia de lado');
  });
  it('un doble toque al terminar el lado no pausa el cambio', async () => {
    vi.useFakeTimers(FRAMES);
    await open(side);
    tapBtn(/Empezar 25 s/);
    await advance(15_000);
    tapBtn('Terminé este lado');
    await advance(200);
    fireEvent.click(document.querySelector('.count-in')!);
    await advance(8_000);
    expect(screen.getByText('Lado 2 de 2')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Pausar' }).length).toBeGreaterThan(0);
  });
  it('lo que se escribe a mano manda sobre lo cronometrado, y un lado sin hacer no cuenta como completo', async () => {
    vi.useFakeTimers(FRAMES);
    await open(side);
    tapBtn(/Empezar 25 s/);
    await advance(5_000 + 10_000);
    tapBtn('Terminé este lado');
    await advance(1_000);
    fireEvent.click(document.querySelector('.count-in')!);
    const seg = screen.getByLabelText('Seg') as HTMLInputElement;
    expect(seg.disabled).toBe(true);
    tapBtn('Saltar ejercicio');
    tapBtn('Anterior');
    fireEvent.input(screen.getByLabelText('Seg'), { target: { value: '20' } });
    tapBtn('Terminé la serie');
    await advance(100);
    expect(screen.getByText('Hiciste 20 s')).toBeTruthy();
  });
  it('pausar en el cambio y reabrir la app conservan el lado', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const v = await open(side);
    tapBtn(/Empezar 25 s/);
    await advance(40_000);
    expect(screen.getByText('Lado 2 de 2')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Pausar' })[0]!);
    vi.useRealTimers();
    await vi.waitFor(async () => expect((await readActive())?.state).toMatchObject({ timedSide: 2, paused: true }));
    v.unmount();
    render(<ReproductorRutina />);
    await screen.findByRole('heading', { level: 2, name: 'Plancha lateral' });
    vi.useFakeTimers(FRAMES);
    fireEvent.click(screen.getAllByRole('button', { name: 'Seguir' })[0]!);
    await advance(26_000);
    expect(screen.getByText('Hiciste 25 s')).toBeTruthy();
  });
  it('un estiramiento del calentamiento avisa una vez a la mitad y dura lo mismo', async () => {
    vi.useFakeTimers(FRAMES);
    const warm = {
      exercise_id: 'fx_Ankle_On_The_Knee',
      name: 'Tobillo sobre rodilla',
      images: [],
      place: null,
      work_s: 30,
      rest_s: 0,
    };
    await open([ex('a', 'Remo')], { warmup_block: { duration_min: 1, exercises: [warm] } });
    tapBtn(/Empezar 30 s/);
    await advance(14_000);
    expect(cues.side).not.toHaveBeenCalled();
    await advance(1_300);
    expect(cues.side).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Cambia de lado')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Pausar' })[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Seguir' })[0]!);
    await advance(5_000);
    expect(screen.getByText('Lado 2 de 2')).toBeTruthy();
    await advance(11_000);
    expect(cues.side).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Lado 2 de 2')).toBeNull();
  });
  it('la plancha normal no cambia', async () => {
    vi.useFakeTimers(FRAMES);
    await open([ex('ex_plancha', 'Plancha', { sets: 1, reps: 25 }), ex('a', 'Remo')]);
    expect(document.querySelector('.player-target')?.textContent).toBe('25 s');
    tapBtn(/Empezar 25 s/);
    await advance(30_500);
    expect(screen.getByText('Hiciste 25 s')).toBeTruthy();
    expect(cues.side).not.toHaveBeenCalled();
  });
});

it('en libras el título, el campo y la nota dicen el mismo peso', async () => {
  localStorage.setItem('brazada.units', 'imperial');
  await open([
    ex('a', 'Press', {
      place: 'mancuernas',
      weight_kg: 63.73,
      progression_note: 'La vez pasada 3×12 con 61.23 kg → 63.73 kg',
    }),
  ]);
  expect(document.querySelector('.player-target')?.textContent).toBe('10 reps · 140 lb');
  expect((screen.getByLabelText('Lb') as HTMLInputElement).value).toBe('140');
  expect(screen.getByText('La vez pasada 3×12 con 135 lb → 140 lb')).toBeTruthy();
});
