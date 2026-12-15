import { it, expect, vi, afterEach } from 'vitest';
import {
  clearWorkoutMediaSession,
  loadMediaKeys,
  saveMediaKeys,
  setupWorkoutMediaSession,
} from '../../src/web/workout-audio';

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
