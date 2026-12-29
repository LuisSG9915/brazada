import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  clearWorkoutMediaSession,
  loadMediaKeys,
  saveMediaKeys,
  setupWorkoutMediaSession,
} from '../../src/web/workout-audio';

const createObjectURL = vi.fn((_b: Blob) => 'blob:silencio');
beforeEach(() => {
  createObjectURL.mockClear();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
});

afterEach(() => {
  clearWorkoutMediaSession();
  localStorage.clear();
  vi.restoreAllMocks();
});

it('con "Audífonos" activo, la Media Session arranca un audio silencioso en bucle y lo detiene al limpiar', () => {
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: { metadata: null, playbackState: 'none', setActionHandler: vi.fn() },
  });
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});

  expect(loadMediaKeys()).toBe(false);
  const off = setupWorkoutMediaSession({ title: 'x' });
  expect(play).not.toHaveBeenCalled();
  off();

  saveMediaKeys(true);
  setupWorkoutMediaSession({ title: 'y' });
  expect(play).toHaveBeenCalledTimes(1);
  clearWorkoutMediaSession();
  expect(pause).toHaveBeenCalled();
});

it('el audio silencioso es blob:, porque la CSP bloquea data:', async () => {
  // La URL se guarda en el módulo: uno nuevo para contar desde cero.
  vi.resetModules();
  const { startMediaKeepAlive, stopMediaKeepAlive } = await import('../../src/web/workout-audio');
  const played: string[] = [];
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.src);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});

  startMediaKeepAlive();
  stopMediaKeepAlive();
  startMediaKeepAlive();
  stopMediaKeepAlive();

  expect(played).toEqual(['blob:silencio', 'blob:silencio']);
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  const blob = createObjectURL.mock.calls[0]![0];
  expect(blob.type).toBe('audio/wav');
  expect(blob.size).toBe(44 + 8000 * 6);
});
