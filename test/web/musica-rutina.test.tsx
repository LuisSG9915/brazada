import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/preact';
import type { AudioTrack } from '../../src/shared/audio-tracks';

const tracks = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../src/shared/audio-tracks', async (orig) => ({
  ...(await orig<any>()),
  AUDIO_TRACKS: tracks.list,
  tracksOf: () => tracks.list,
}));
vi.mock('../../src/web/audio-cache', () => ({ prefetchTrack: async () => {} }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { getAudioEngine, stopTracks } from '../../src/web/audio-engine';
import { localDb } from '../../src/web/db/local';
import { ReproductorRutina } from '../../src/web/screens/ReproductorRutina';
import { useWorkoutMusic } from '../../src/web/use-workout-music';
import { beginVoice } from '../../src/web/voice-activity';
import { stopMediaKeepAlive } from '../../src/web/workout-audio';

const AMANECER: AudioTrack = {
  id: 'amanecer',
  title: 'Amanecer',
  kind: 'workout',
  url: '/audio/amanecer-1234abcd.m4a',
  durationS: 600,
};
const MAREA: AudioTrack = { ...AMANECER, id: 'marea', title: 'Marea', url: '/audio/marea-1234abcd.m4a' };
const OLAS: AudioTrack = { ...AMANECER, id: 'olas', title: 'Olas', kind: 'sleep', url: '/audio/olas-1234abcd.m4a' };

const sounding = new Set<HTMLMediaElement>();
let plays: { src: string; volume: number }[];
let result: () => Promise<void>;
const now = () => [...sounding].map((e) => e.src.split('/').at(-1));
const engine = getAudioEngine('workout');
const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(async () => {
  tracks.list.splice(0, 9, AMANECER, MAREA);
  localStorage.clear();
  sounding.clear();
  plays = [];
  result = async () => {};
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:silencio' });
  const starts = async (audio: HTMLMediaElement) => {
    plays.push({ src: audio.src.split('/').at(-1)!, volume: Math.round(audio.volume * 100) / 100 });
    if (!audio.src.startsWith('blob:')) await result();
    sounding.add(audio);
  };
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    return starts(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    sounding.delete(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
});
afterEach(async () => {
  cleanup();
  await stopTracks();
  stopMediaKeepAlive();
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = (over: Partial<Parameters<typeof useWorkoutMusic>[0]> = {}) => {
  const base = { running: false, finished: false, mediaKeys: false, ...over };
  const h = renderHook((p: typeof base) => useWorkoutMusic(p), { initialProps: base });
  return { ...h, set: (p: Partial<typeof base>) => h.rerender(Object.assign(base, p) && { ...base }) };
};
const remember = (id: string) => localStorage.setItem('brazada.player_music', id);

it('empieza en «Ninguna» y al 50 %; no suena nada', async () => {
  const { result: r } = mount({ running: true });
  await flush();
  expect(r.current.trackId).toBeNull();
  expect(r.current.volume).toBe(0.5);
  expect(plays).toEqual([]);
});

it('al abrir la rutina para un sonido para dormir', async () => {
  await engine.play({ track: OLAS, loop: true, volume: 1, sleepMs: null });
  mount();
  await flush();
  expect(now()).toEqual([]);
});

it('la pista recordada empieza con la rutina, y pausar y seguir no la reinicia', async () => {
  remember('marea');
  const h = mount();
  await flush();
  expect(plays).toEqual([]);
  h.set({ running: true });
  await flush();
  expect(plays).toEqual([{ src: 'marea-1234abcd.m4a', volume: 0.5 }]);
  expect([...sounding][0]!.loop).toBe(true);
  h.set({ running: false });
  await flush();
  expect((await engine.getState()).status).toBe('paused');
  const load = HTMLMediaElement.prototype.load as unknown as ReturnType<typeof vi.fn>;
  load.mockClear();
  plays = [];
  h.set({ running: true });
  await flush();
  expect((await engine.getState()).status).toBe('playing');
  expect(load).not.toHaveBeenCalled();
  expect(plays).toHaveLength(1);
});

it('una pista guardada que ya no existe cuenta como «Ninguna»', async () => {
  remember('vieja');
  const { result: r } = mount({ running: true });
  await flush();
  expect(r.current.trackId).toBeNull();
  expect(plays).toEqual([]);
});

it('elegir y cambiar el volumen se recuerda', async () => {
  const h = mount({ running: true });
  await act(async () => h.result.current.choose('amanecer'));
  await act(async () => h.result.current.setVolume(0.8));
  await flush();
  expect(now()).toEqual(['amanecer-1234abcd.m4a']);
  expect([...sounding][0]!.volume).toBeCloseTo(0.8);
  expect(localStorage.getItem('brazada.player_music')).toBe('amanecer');
  expect(localStorage.getItem('brazada.player_music_volume')).toBe('0.8');
});

it('si la voz ya cuenta al empezar o al cambiar de pista, entra baja y sube al terminar', async () => {
  remember('marea');
  const h = mount();
  const end = beginVoice();
  h.set({ running: true });
  await flush();
  expect(plays.at(-1)).toEqual({ src: 'marea-1234abcd.m4a', volume: 0.15 });
  await act(async () => h.result.current.choose('amanecer'));
  await flush();
  expect(plays.at(-1)).toEqual({ src: 'amanecer-1234abcd.m4a', volume: 0.15 });
  end();
  await flush(1200);
  expect([...sounding][0]!.volume).toBeCloseTo(0.5);
});

it('en el resumen baja en 4 s y no sube cuando acaba la voz', async () => {
  remember('marea');
  const h = mount({ running: true });
  await flush();
  const end = beginVoice();
  await flush(500);
  h.set({ running: false, finished: true });
  await flush(1000);
  end();
  await flush(2000);
  const el = [...sounding][0]!;
  expect(el.volume).toBeLessThan(0.1);
  await flush(1200);
  expect(now()).toEqual([]);
});

it('del resumen a la rutina: al seguir vuelve la música y vuelve a bajar con la voz', async () => {
  remember('marea');
  const h = mount({ running: true });
  await flush();
  h.set({ running: false, finished: true });
  await flush(5000);
  h.set({ finished: false });
  await flush();
  expect(now()).toEqual([]);
  h.set({ running: true });
  await flush();
  expect(now()).toEqual(['marea-1234abcd.m4a']);
  const end = beginVoice();
  await flush(300);
  expect([...sounding][0]!.volume).toBeCloseTo(0.15);
  end();
});

it('agregar una serie antes de que la música se apague: sigue sonando, a su volumen', async () => {
  remember('marea');
  const h = mount({ running: true });
  await flush();
  const end = beginVoice();
  await flush(500);
  h.set({ running: false, finished: true });
  await flush(1500);
  end();
  h.set({ running: true, finished: false });
  await flush(8000);
  expect(now()).toEqual(['marea-1234abcd.m4a']);
  expect([...sounding][0]!.volume).toBeCloseTo(0.5);
});

it('salir de la rutina la para y suelta la voz', async () => {
  remember('marea');
  const h = mount({ running: true });
  await flush();
  h.unmount();
  await flush(200); // Preact limpia los efectos un cuadro después
  expect(now()).toEqual([]);
  beginVoice()();
  await flush(1000);
  expect((await engine.getState()).status).toBe('idle');
});

it('al quitar la música vuelve el audio que sostiene los botones de los audífonos', async () => {
  remember('marea');
  const h = mount({ running: true, mediaKeys: true });
  await flush();
  await act(async () => h.result.current.choose(null));
  await flush();
  expect(now()).toEqual(['blob:silencio']);
});

it('si la pista falla lo dice, conserva los botones y se puede reintentar', async () => {
  remember('marea');
  result = () => Promise.reject(new DOMException('red', 'NotSupportedError'));
  const h = mount({ running: true, mediaKeys: true });
  await flush();
  expect(h.result.current.problem).toBe('No se pudo cargar la música. Tu rutina sigue.');
  expect(now()).toEqual(['blob:silencio']);
  result = async () => {};
  await act(async () => h.result.current.choose('marea'));
  await flush();
  expect(h.result.current.problem).toBeNull();
  expect(now()).toEqual(['marea-1234abcd.m4a']);
});

it('si el navegador pide un toque, lo explica', async () => {
  remember('marea');
  result = () => Promise.reject(new DOMException('toca', 'NotAllowedError'));
  const h = mount({ running: true });
  await flush();
  expect(h.result.current.problem).toBe('Toca la pista para que empiece a sonar.');
});

/** Una llamada u otra app con sonido: el sistema pausa el audio sin avisar a la rutina. */
const interrupt = () =>
  act(async () => {
    const [el] = sounding;
    sounding.delete(el!);
    el!.dispatchEvent(new Event('pause'));
  });

it('si otra app corta la música lo dice, y se puede reanudar donde iba', async () => {
  remember('marea');
  const h = mount({ running: true });
  await flush();
  await interrupt();
  expect(h.result.current.problem).toBe('Se pausó la música.');
  await act(async () => h.result.current.retry());
  await flush();
  expect(h.result.current.problem).toBeNull();
  expect(now()).toEqual(['marea-1234abcd.m4a']);
  expect((await engine.getState()).status).toBe('playing');
});

it('si vuelve sola, el aviso se quita; y pausar la rutina no lo muestra', async () => {
  remember('marea');
  const h = mount({ running: true });
  await flush();
  const [el] = sounding;
  await interrupt();
  sounding.add(el!);
  Object.defineProperty(el!, 'paused', { configurable: true, value: false });
  await act(async () => void el!.dispatchEvent(new Event('playing')));
  expect(h.result.current.problem).toBeNull();
  h.set({ running: false });
  await flush();
  expect(h.result.current.problem).toBeNull();
  delete (el as { paused?: boolean }).paused;
});

const draft = {
  date: '2026-12-10',
  workout: {
    kind: 'gym',
    activity: 'casa',
    template_id: 'x',
    title: 'Fuerza en casa',
    focus: 'casa',
    estimated_duration_min: 30,
    target_rpe: 5,
    rationale_es: 'ok',
    gym_exercises: [{ exercise_id: 'ex_plancha', name: 'Plancha', images: [], sets: 2, reps: 40, rir: 2, rest_s: 45 }],
  },
};
const openPlayer = async () => {
  vi.useRealTimers();
  await localDb.meta.clear();
  await localDb.meta.put({ key: 'workout_draft', value: draft });
  render(<ReproductorRutina />);
  await screen.findByRole('heading', { level: 2, name: 'Plancha' });
};

it('en «Sonido» se elige la música y su volumen', async () => {
  await openPlayer();
  const group = screen.getByRole('group', { name: 'Música de fondo' });
  expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Ninguna', 'Amanecer', 'Marea']);
  expect(screen.queryByLabelText('Volumen de la música')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Marea' }));
  expect(screen.getByRole('button', { name: 'Marea' }).getAttribute('aria-pressed')).toBe('true');
  expect((screen.getByLabelText('Volumen de la música') as HTMLInputElement).value).toBe('50');
});

it('sin pistas de entreno no aparece', async () => {
  tracks.list.length = 0;
  await openPlayer();
  expect(screen.queryByText('Música de fondo')).toBeNull();
});

it('en la rutina: empezar la pone, pausar la pausa y si falla se puede seguir entrenando', async () => {
  remember('marea');
  await openPlayer();
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await vi.waitFor(() => expect(now()).toEqual(['marea-1234abcd.m4a']));
  fireEvent.click(screen.getByRole('button', { name: /Pausar/ }));
  await vi.waitFor(() => expect(now()).toEqual([]));
  result = () => Promise.reject(new DOMException('red', 'NotSupportedError'));
  await stopTracks();
  fireEvent.click(screen.getByRole('button', { name: /Seguir|Continuar|Reanudar/ }));
  expect(await screen.findByText('No se pudo cargar la música. Tu rutina sigue.')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Pausar/ })).toBeTruthy();
});

it('en la pantalla, el aviso trae un botón para reanudar', async () => {
  remember('marea');
  await openPlayer();
  fireEvent.click(screen.getByRole('button', { name: /Empezar 40 s/ }));
  await vi.waitFor(() => expect(now()).toEqual(['marea-1234abcd.m4a']));
  await interrupt();
  expect(screen.getByText('Se pausó la música.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Reanudar música' }));
  await vi.waitFor(() => expect(now()).toEqual(['marea-1234abcd.m4a']));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Reanudar música' })).toBeNull());
});
