import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SLEEP_MS, sleepLimit, type AudioTrack } from '../../src/shared/audio-tracks';

const h = vi.hoisted(() => ({
  native: true,
  plugin: true,
  state: null as any,
  fail: false,
  calls: [] as [string, any][],
  on: {} as Record<string, Set<(x: any) => void>>,
}));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: {
    isNativePlatform: () => h.native,
    getPlatform: () => (h.native ? 'android' : 'web'),
    isPluginAvailable: (n: string) => n === 'AudioEngine' && h.plugin,
  },
  registerPlugin: (name: string) =>
    name !== 'AudioEngine'
      ? {}
      : new Proxy(
          {},
          {
            get: (_t, method: string) => {
              if (method === 'then') return undefined;
              if (method === 'addListener')
                return async (event: string, fn: (x: any) => void) => {
                  (h.on[event] ??= new Set()).add(fn);
                  return { remove: async () => void h.on[event]!.delete(fn) };
                };
              return async (args: any) => {
                h.calls.push([method, args]);
                if (h.fail) throw new Error('plugin');
                return h.state;
              };
            },
          },
        ),
}));
const prefetch = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/web/audio-cache', () => ({ prefetchTrack: prefetch }));

const OLAS: AudioTrack = { id: 'olas', title: 'Olas', kind: 'sleep', url: '/audio/olas-f3c87668.m4a', durationS: 600 };
const MAREA: AudioTrack = { ...OLAS, id: 'marea', title: 'Marea', kind: 'workout', url: '/audio/marea-2b2ac27c.m4a' };
const IDLE = { status: 'idle', trackId: null, volume: 1, sleepAt: null, error: null };
const PLAYING = { status: 'playing', trackId: 'olas', volume: 0.5, sleepAt: 123, error: null };
const emit = (event: string, x: any) => h.on[event]?.forEach((fn) => fn(x));
const flush = () => new Promise((r) => setTimeout(r, 0));
const sent = (method: string) => h.calls.filter(([m]) => m === method).map(([, a]) => a);

/** Módulos nuevos: el motor se elige una vez por página. */
const load = async () => {
  vi.resetModules();
  const engine = await import('../../src/web/audio-engine');
  const active = await import('../../src/web/audio-engine/active');
  const audio = await import('../../src/web/workout-audio');
  return { ...engine, ...active, ...audio };
};

beforeEach(() => {
  Object.assign(h, { native: true, plugin: true, state: IDLE, fail: false, calls: [], on: {} });
  prefetch.mockClear();
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('elección del motor', () => {
  it('con el plugin, el mismo motor nativo para dormir y entrenar', async () => {
    const m = await load();
    expect(m.getAudioEngine('sleep').kind).toBe('native');
    expect(m.getAudioEngine('workout')).toBe(m.getAudioEngine('sleep'));
  });

  it('con un APK anterior o en el navegador, el web', async () => {
    h.plugin = false;
    expect((await load()).getAudioEngine('sleep').kind).toBe('web');
    Object.assign(h, { plugin: true, native: false });
    expect((await load()).getAudioEngine('sleep').kind).toBe('web');
    expect(h.calls).toEqual([]);
  });

  it('stopTracks para lo que siga sonando de antes de recargar la página', async () => {
    const m = await load();
    await m.stopTracks();
    expect(sent('stop')).toEqual([{ fadeMs: 0 }]);
  });
});

describe('motor nativo', () => {
  it('manda cada orden y devuelve el estado', async () => {
    const e = (await load()).getAudioEngine('sleep');
    h.state = PLAYING;
    expect(await e.play({ track: OLAS, loop: true, volume: 0.5, sleepMs: 60_000 })).toEqual(PLAYING);
    expect(sent('play')).toEqual([
      { id: 'olas', title: 'Olas', path: OLAS.url, kind: 'sleep', loop: true, volume: 0.5, sleepMs: 60_000 },
    ]);
    await e.pause();
    await e.resume();
    await e.setVolume(0.2, 150);
    await e.setSleepTimer(30_000);
    await e.stop({ fadeMs: 4000 });
    expect(h.calls.slice(-5)).toEqual([
      ['pause', undefined],
      ['resume', undefined],
      ['setVolume', { volume: 0.2, fadeMs: 150 }],
      ['setSleepTimer', { ms: 30_000 }],
      ['stop', { fadeMs: 4000 }],
    ]);
  });

  it('no usa el audio de la página ni su caché', async () => {
    const audio = vi.fn();
    vi.stubGlobal('Audio', audio);
    const e = (await load()).getAudioEngine('workout');
    h.state = { ...PLAYING, trackId: 'marea' };
    await e.play({ track: MAREA, loop: true, volume: 1, sleepMs: null });
    expect(audio).not.toHaveBeenCalled();
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('si el plugin falla lo cuenta en el estado y no lanza', async () => {
    const e = (await load()).getAudioEngine('sleep');
    h.fail = true;
    for (const run of [
      () => e.play({ track: OLAS, loop: true, volume: 1, sleepMs: null }),
      () => e.pause(),
      () => e.stop(),
      () => e.getState(),
    ])
      expect(await run()).toMatchObject({ status: 'error', error: 'no_disponible' });
  });

  it('avisa de lo que cuenta el sistema, sin repetir, hasta cancelar', async () => {
    const m = await load();
    const e = m.getAudioEngine('sleep');
    await flush();
    const fn = vi.fn();
    const off = e.subscribe(fn);
    emit('state', PLAYING);
    emit('state', { ...PLAYING });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(m.isTrackActive()).toBe(true);
    emit('state', { ...PLAYING, status: 'paused' });
    expect(m.isTrackActive()).toBe(true);
    off();
    emit('state', IDLE);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(m.isTrackActive()).toBe(false);
  });

  it('si ya sonaba al abrir la página, lo refleja sin volver a poner la pista', async () => {
    h.state = PLAYING;
    const m = await load();
    const seen: string[] = [];
    m.getAudioEngine('sleep').subscribe((s) => seen.push(`${s.status} ${s.trackId}`));
    await flush();
    expect(seen).toEqual(['playing olas']);
    expect(m.isTrackActive()).toBe(true);
    expect(sent('play')).toEqual([]);
  });

  it('un sonido para dormir siempre lleva hora: 8 horas como máximo', async () => {
    expect(MAX_SLEEP_MS).toBe(8 * 3_600_000);
    expect(sleepLimit('sleep', null)).toBe(MAX_SLEEP_MS);
    expect(sleepLimit('sleep', 20 * 3_600_000)).toBe(MAX_SLEEP_MS);
    expect(sleepLimit('sleep', 60_000)).toBe(60_000);
    expect(sleepLimit('workout', null)).toBeNull();
    const e = (await load()).getAudioEngine('sleep');
    await e.play({ track: OLAS, loop: true, volume: 1, sleepMs: null });
    expect(sent('play')[0].sleepMs).toBe(MAX_SLEEP_MS);
    await e.play({ track: MAREA, loop: true, volume: 1, sleepMs: null });
    expect(sent('play')[1].sleepMs).toBeNull();
  });
});

describe('controles del sistema', () => {
  const session = () => ({
    title: 'Plancha',
    artist: 'Fuerza en casa',
    playbackState: 'playing' as const,
    onPlay: vi.fn(),
    onPause: vi.fn(),
    onNext: vi.fn(),
    onPrev: vi.fn(),
  });
  const playMusic = async (m: Awaited<ReturnType<typeof load>>) => {
    h.state = { ...PLAYING, trackId: 'marea' };
    await m.getAudioEngine('workout').play({ track: MAREA, loop: true, volume: 1, sleepMs: null });
  };

  it('se ofrecen con el plugin y no con un APK anterior', async () => {
    expect((await load()).canUseMediaKeys()).toBe(true);
    h.plugin = false;
    expect((await load()).canUseMediaKeys()).toBe(false);
  });

  it('sin música y con el ajuste apagado no toma los botones', async () => {
    const m = await load();
    m.setupWorkoutMediaSession(session());
    m.updateWorkoutMediaSession({ title: 'Sentadilla' });
    expect(sent('setControls').filter((c) => !c.off)).toEqual([]);
  });

  it('con el ajuste encendido muestra el ejercicio y si va en marcha; encenderlo a media rutina también', async () => {
    const m = await load();
    m.setupWorkoutMediaSession(session());
    m.saveMediaKeys(true);
    m.startMediaKeepAlive();
    expect(sent('setControls').at(-1)).toEqual({ title: 'Plancha', subtitle: 'Fuerza en casa', playing: true });
    m.updateWorkoutMediaSession({ title: 'Descanso', playbackState: 'paused' });
    expect(sent('setControls').at(-1)).toEqual({ title: 'Descanso', subtitle: 'Fuerza en casa', playing: false });
    const n = h.calls.length;
    m.updateWorkoutMediaSession({ title: 'Descanso', playbackState: 'paused' });
    expect(h.calls).toHaveLength(n);
    m.saveMediaKeys(false);
    m.stopMediaKeepAlive();
    expect(sent('setControls').at(-1)).toEqual({ off: true });
  });

  it('con música los toma aunque el ajuste esté apagado, y los suelta al quitarla', async () => {
    const m = await load();
    m.setupWorkoutMediaSession(session());
    await playMusic(m);
    expect(sent('setControls').at(-1)).toMatchObject({ title: 'Plancha', playing: true });
    emit('state', IDLE);
    expect(sent('setControls').at(-1)).toEqual({ off: true });
  });

  it('nunca pone el audio silencioso de la página', async () => {
    const audio = vi.fn();
    vi.stubGlobal('Audio', audio);
    const m = await load();
    m.saveMediaKeys(true);
    m.setupWorkoutMediaSession(session());
    m.startMediaKeepAlive();
    expect(audio).not.toHaveBeenCalled();
  });

  it('cada botón llega a la rutina abierta, y a nadie cuando se cierra', async () => {
    const m = await load();
    const a = session();
    const closeA = m.setupWorkoutMediaSession(a);
    await flush();
    for (const action of ['play', 'pause', 'next', 'previous']) emit('command', { action });
    for (const fn of [a.onPlay, a.onPause, a.onNext, a.onPrev]) expect(fn).toHaveBeenCalledTimes(1);
    const b = session();
    m.setupWorkoutMediaSession(b);
    closeA(); // la limpieza de la anterior no cierra la nueva
    emit('command', { action: 'pause' });
    expect(a.onPause).toHaveBeenCalledTimes(1);
    expect(b.onPause).toHaveBeenCalledTimes(1);
    m.clearWorkoutMediaSession();
    emit('command', { action: 'pause' });
    expect(b.onPause).toHaveBeenCalledTimes(1);
  });

  it('un botón que la pantalla no atiende no rompe nada', async () => {
    const m = await load();
    m.setupWorkoutMediaSession({ title: 'Alberca' });
    await flush();
    emit('command', { action: 'previous' });
    emit('command', { action: 'otra' });
  });
});
