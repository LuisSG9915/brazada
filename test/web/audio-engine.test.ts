import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AudioTrack } from '../../src/shared/audio-tracks';
import { isTrackActive } from '../../src/web/audio-engine/active';
import { getAudioEngine, stopTracks } from '../../src/web/audio-engine';
import { SLEEP_FADE_MS, createWebAudioEngine } from '../../src/web/audio-engine/web';
import type { AudioEngineAdapter, AudioEngineState } from '../../src/web/audio-engine/types';
import { startMediaKeepAlive, stopMediaKeepAlive } from '../../src/web/workout-audio';

const prefetch = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/web/audio-cache', () => ({ prefetchTrack: prefetch }));

const OLAS: AudioTrack = { id: 'olas', title: 'Olas', kind: 'sleep', url: '/audio/olas-1234abcd.m4a', durationS: 600 };
const MAREA: AudioTrack = { ...OLAS, id: 'marea', kind: 'workout', url: '/audio/marea-1234abcd.m4a' };

/** Los elementos que de verdad están sonando y desde qué archivo. */
let sounding: Set<HTMLMediaElement>;
let last: HTMLMediaElement;
let playResult: () => Promise<void>;
let engine: AudioEngineAdapter;
const opts = (o: Partial<Parameters<AudioEngineAdapter['play']>[0]> = {}) => ({
  track: OLAS,
  loop: true,
  volume: 0.8,
  sleepMs: null,
  ...o,
});

beforeEach(() => {
  vi.useFakeTimers();
  sounding = new Set();
  playResult = () => Promise.resolve();
  prefetch.mockClear();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:silencio' });
  const starts = async (audio: HTMLMediaElement) => {
    last = audio;
    await playResult();
    sounding.add(audio);
  };
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    return starts(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    sounding.delete(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  engine = createWebAudioEngine();
});
afterEach(async () => {
  await engine.stop();
  stopMediaKeepAlive();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('reproduce en bucle al volumen pedido y guarda la pista para después', async () => {
  const seen: AudioEngineState['status'][] = [];
  engine.subscribe((s) => seen.push(s.status));
  const s = await engine.play(opts());
  expect(s).toMatchObject({ status: 'playing', trackId: 'olas', volume: 0.8, error: null });
  expect(seen).toEqual(['loading', 'playing']);
  expect(last.src).toContain(OLAS.url);
  expect(last.loop).toBe(true);
  expect(last.volume).toBeCloseTo(0.8);
  expect(prefetch).toHaveBeenCalledWith(OLAS);
});

it('otra pista reemplaza a la primera: nunca suenan dos', async () => {
  await engine.play(opts());
  await engine.play(opts({ track: MAREA }));
  expect(sounding.size).toBe(1);
  expect(last.src).toContain(MAREA.url);
  expect((await engine.getState()).trackId).toBe('marea');
});

it('si algo falla lo cuenta en el estado y no lanza', async () => {
  playResult = () => Promise.reject(new DOMException('toca', 'NotAllowedError'));
  expect(await engine.play(opts())).toMatchObject({ status: 'error', error: 'bloqueado' });
  playResult = () => Promise.reject(new DOMException('formato', 'NotSupportedError'));
  expect(await engine.play(opts())).toMatchObject({ status: 'error', error: 'no_disponible' });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(await engine.play(opts())).toMatchObject({ status: 'error', error: 'sin_conexion' });
  expect(isTrackActive()).toBe(false);
});

it('un fallo a media pista también se cuenta', async () => {
  await engine.play(opts());
  last.dispatchEvent(new Event('error'));
  expect(await engine.getState()).toMatchObject({ status: 'error', error: 'no_disponible' });
});

it('pausar mientras carga: no empieza a sonar después', async () => {
  let ready!: () => void;
  playResult = () => new Promise((r) => (ready = r));
  const playing = engine.play(opts());
  expect((await engine.pause()).status).toBe('paused');
  ready();
  await playing;
  expect(sounding.size).toBe(0);
  expect((await engine.getState()).status).toBe('paused');
});

it('pausar mientras vuelve a cargar tras «seguir»: tampoco suena después', async () => {
  await engine.play(opts());
  await engine.pause();
  let ready!: () => void;
  playResult = () => new Promise((r) => (ready = r));
  const resuming = engine.resume();
  await engine.pause();
  ready();
  await resuming;
  expect(sounding.size).toBe(0);
  expect((await engine.getState()).status).toBe('paused');
});

it('seguir mientras se apaga cancela el apagado sin reiniciar la pista', async () => {
  await engine.play(opts());
  void engine.stop({ fadeMs: 4000 });
  await vi.advanceTimersByTimeAsync(2000);
  await engine.resume();
  await vi.advanceTimersByTimeAsync(5000);
  expect((await engine.getState()).status).toBe('playing');
  expect(last.volume).toBeCloseTo(0.8);
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
});

it('pausar y seguir conserva la pista; si el sistema la pausa, el estado lo dice', async () => {
  await engine.play(opts());
  expect((await engine.pause()).status).toBe('paused');
  const src = last.src;
  expect((await engine.resume()).status).toBe('playing');
  expect(last.src).toBe(src);
  last.dispatchEvent(new Event('pause'));
  expect((await engine.getState()).status).toBe('paused');
});

it('el temporizador baja el volumen en los últimos 30 s y para', async () => {
  expect(SLEEP_FADE_MS).toBe(30_000);
  await engine.play(opts({ sleepMs: 60_000 }));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(last.volume).toBeCloseTo(0.8, 1);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(Math.abs(last.volume - 0.4)).toBeLessThan(0.05);
  expect((await engine.getState()).volume).toBe(0.8);
  await vi.advanceTimersByTimeAsync(15_100);
  expect(await engine.getState()).toMatchObject({ status: 'idle', sleepAt: null, trackId: null });
  expect(sounding.size).toBe(0);
});

it('con menos de 30 s baja en lo que queda; quitarlo devuelve el volumen', async () => {
  await engine.play(opts({ sleepMs: 10_000 }));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(Math.abs(last.volume - 0.4)).toBeLessThan(0.05);
  expect((await engine.setSleepTimer(null)).sleepAt).toBe(Date.now() + 8 * 3_600_000);
  expect(last.volume).toBeCloseTo(0.8);
  await vi.advanceTimersByTimeAsync(20_000);
  expect((await engine.getState()).status).toBe('playing');
});

it('sin hora, un sonido para dormir se apaga a las 8 horas con su bajada; la música de entreno no', async () => {
  const s = await engine.play(opts());
  expect(s.sleepAt).toBe(Date.now() + 8 * 3_600_000);
  vi.setSystemTime(Date.now() + 8 * 3_600_000 - 15_000);
  last.dispatchEvent(new Event('timeupdate'));
  expect(Math.abs(last.volume - 0.4)).toBeLessThan(0.05);
  vi.setSystemTime(Date.now() + 15_000);
  last.dispatchEvent(new Event('timeupdate'));
  expect((await engine.getState()).status).toBe('idle');
  expect((await engine.play(opts({ track: MAREA }))).sleepAt).toBeNull();
});

it('con los temporizadores atrasados, timeupdate la apaga a su hora', async () => {
  await engine.play(opts({ sleepMs: 60_000 }));
  vi.setSystemTime(Date.now() + 61_000);
  last.dispatchEvent(new Event('timeupdate'));
  expect((await engine.getState()).status).toBe('idle');
});

it('setVolume cambia poco a poco', async () => {
  await engine.play(opts());
  await engine.setVolume(0.2, 1000);
  await vi.advanceTimersByTimeAsync(500);
  expect(Math.abs(last.volume - 0.5)).toBeLessThan(0.05);
  await vi.advanceTimersByTimeAsync(600);
  expect(last.volume).toBeCloseTo(0.2);
});

it('mientras se apaga nada sube el volumen; una pista nueva sí suena', async () => {
  await engine.play(opts());
  const stopped = engine.stop({ fadeMs: 4000 });
  await vi.advanceTimersByTimeAsync(2000);
  await engine.setVolume(1);
  expect(Math.abs(last.volume - 0.4)).toBeLessThan(0.05);
  await engine.play(opts({ track: MAREA, volume: 0.6 }));
  await stopped;
  await vi.advanceTimersByTimeAsync(5000);
  expect(last.volume).toBeCloseTo(0.6);
  expect(await engine.getState()).toMatchObject({ status: 'playing', trackId: 'marea' });

  const end = engine.stop({ fadeMs: 4000 });
  await vi.advanceTimersByTimeAsync(4100);
  expect((await end).status).toBe('idle');
});

it('tras cancelar la suscripción no llegan avisos', async () => {
  const fn = vi.fn();
  engine.subscribe(fn)();
  await engine.play(opts());
  expect(fn).not.toHaveBeenCalled();
});

it('un solo dueño: con pista cargada el audio silencioso de los audífonos no suena', async () => {
  startMediaKeepAlive();
  await vi.advanceTimersByTimeAsync(0);
  const silent = last;
  expect(sounding.has(silent)).toBe(true);
  await engine.play(opts());
  expect(sounding.has(silent)).toBe(false);
  expect(isTrackActive()).toBe(true);
  startMediaKeepAlive();
  await vi.advanceTimersByTimeAsync(0);
  expect(sounding.size).toBe(1);
  await engine.pause();
  expect(isTrackActive()).toBe(true);
  await engine.stop();
  expect(isTrackActive()).toBe(false);
});

it('dormir y entrenar comparten motor, y stopTracks lo para', async () => {
  const shared = getAudioEngine('sleep');
  expect(getAudioEngine('workout')).toBe(shared);
  expect(shared.kind).toBe('web');
  await shared.play(opts());
  await stopTracks();
  expect((await shared.getState()).status).toBe('idle');
});
