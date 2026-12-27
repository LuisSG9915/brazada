import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';

const said = vi.hoisted(() => [] as string[]);
vi.mock('../../src/web/workout-audio', async (orig) => ({
  ...(await orig<any>()),
  speakEs: (t: string, mode: string) => void (mode === 'voice' && said.push(t)),
  speakCue: (t: string) => void said.push(t),
  playTone: () => said.push('·'),
  playGo: () => said.push('¡ya!'),
}));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { RepStage } from '../../src/web/components/RhythmStage';
import { localDb } from '../../src/web/db/local';
import type { MoveVoice, Tempo } from '../../src/web/rhythm-cues';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';

const noop = () => undefined;
type Over = { id?: string; target?: number; tempo?: Tempo; sound?: 'voice' | 'beeps' | 'mute'; moveVoice?: MoveVoice };
const props = (o: Over = {}) => ({
  id: 'fx_Dumbbell_Squat',
  name: 'Sentadilla',
  images: ['/a.jpg', '/b.jpg'],
  target: 5,
  start: 'run' as const,
  kick: 0,
  tempo: 'normal' as Tempo,
  paused: false,
  sound: 'voice' as const,
  profile: 'standard' as const,
  moveVoice: 'start' as MoveVoice,
  onWaiting: noop,
  onBegin: noop,
  onPause: noop,
  onMilestone: noop,
  ...o,
});
const go = async (ms: number) => {
  // En pasos cortos: el reloj de la serie no deja avanzar más de un cuarto de segundo por cuadro.
  for (let left = ms; left > 0; left -= 200) await act(async () => void vi.advanceTimersByTime(Math.min(200, left)));
};
const run = async (o: Over = {}, ms = 40_000) => {
  const v = render(<RepStage {...props(o)} />);
  await go(ms);
  return v;
};

beforeEach(async () => {
  said.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({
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
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('al inicio: palabras en las 3 primeras repeticiones y después el conteo', async () => {
  await run({ target: 6 });
  const pair = ['Bajamos.', 'Subimos.', '·'];
  expect(said).toEqual([...pair, ...pair, ...pair, 'Dos más.', '5', '¡ya!']);
});

it('toda la serie: palabras siempre, y «dos más» se conserva', async () => {
  await run({ target: 6, moveVoice: 'all' });
  expect(said.filter((x) => x === 'Bajamos.')).toHaveLength(6);
  expect(said.filter((x) => x === 'Subimos.')).toHaveLength(6);
  expect(said).toContain('Dos más.');
  expect(said.filter((x) => /^\d+$/.test(x))).toEqual([]);
});

it('con «No», con pitidos, en silencio o sin palabras para el ejercicio, todo sigue como antes', async () => {
  await run({ moveVoice: 'off' });
  expect(said).toEqual(['1', '2', 'Dos más.', '4', '¡ya!']);
  for (const sound of ['beeps', 'mute'] as const) {
    cleanup();
    said.length = 0;
    await run({ sound });
    expect(
      said.filter((x) => /amos|imos/.test(x)),
      sound,
    ).toEqual([]);
  }
  cleanup();
  said.length = 0;
  await run({ id: 'fx_Russian_Twist', moveVoice: 'all' });
  expect(said).toContain('1');
  expect(said.filter((x) => /amos|imos/.test(x))).toEqual([]);
});

it('cada lado empieza con sus palabras', async () => {
  await run({ id: 'ex_remo_mancuerna', target: 5 }, 70_000);
  expect(said.filter((x) => x === 'Jalamos.')).toHaveLength(6);
});

it('pausar no repite la palabra', async () => {
  const v = await run({}, 1_200);
  expect(said).toEqual(['Bajamos.']);
  v.rerender(<RepStage {...props()} paused />);
  await go(3_000);
  v.rerender(<RepStage {...props()} />);
  await go(300);
  expect(said).toEqual(['Bajamos.']);
});

it('mientras habla se ve la figura sincronizada; sin voz de movimiento, el video', async () => {
  const id = 'ex_press_banca';
  const v = render(<RepStage {...props({ id })} start="idle" />);
  expect(v.container.querySelector('video')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Empezar con ritmo' }));
  await go(5_000);
  expect(v.container.querySelector('video')).toBeNull();
  expect(v.container.querySelector('svg.stage-figure')!.innerHTML).not.toBe('');
  cleanup();
  const off = await run({ id, moveVoice: 'off' }, 2_000);
  expect(off.container.querySelector('video')).toBeTruthy();
});

it('se elige en «Sonido», se recuerda, y sin voz explica por qué no aplica', async () => {
  vi.useRealTimers();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  const ex = {
    exercise_id: 'fx_Dumbbell_Squat',
    name: 'Sentadilla',
    images: [],
    sets: 2,
    reps: 10,
    rir: 2,
    rest_s: 45,
  };
  const workout = {
    kind: 'gym',
    activity: 'casa',
    template_id: 't',
    title: 'F',
    focus: 'x',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: '',
    gym_exercises: [ex],
  };
  await localDb.meta.put({ key: 'workout_draft', value: { date: '2026-12-10', suggestionId: null, workout } });
  render(<ReproductorRutina />);
  const group = await screen.findByRole('group', { name: 'Voz de movimiento' });
  const on = () =>
    [...group.querySelectorAll('button')].find((b) => b.getAttribute('aria-pressed') === 'true')!.textContent;
  expect(on()).toBe('Al inicio');
  fireEvent.click(screen.getByRole('button', { name: 'Toda la serie' }));
  expect(on()).toBe('Toda la serie');
  expect(localStorage.getItem('brazada.player_move_voice')).toBe('all');
  expect(screen.queryByText(/Necesita/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Silencio' }));
  expect(screen.getByText('Necesita «Voz» y un ritmo de conteo.')).toBeTruthy();
});
