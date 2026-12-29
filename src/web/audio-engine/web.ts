import { sleepLimit, type AudioTrackKind } from '../../shared/audio-tracks';
import { prefetchTrack } from '../audio-cache';
import { stopMediaKeepAlive } from '../workout-audio';
import { setTrackActive } from './active';
import type { AudioEngineAdapter, AudioEngineState } from './types';

/** Lo que tarda en apagarse para dormir; termina justo a la hora elegida. */
export const SLEEP_FADE_MS = 30_000;
const STEP_MS = 50;

/** Cambio de volumen en curso. Se calcula con la hora: un temporizador atrasado no lo alarga. */
type Ramp = { from: number; to: number; at: number; ms: number };
const rampAt = (r: Ramp, now: number) =>
  r.ms <= 0 ? r.to : r.from + (r.to - r.from) * Math.min(1, Math.max(0, (now - r.at) / r.ms));

const savesData = () => (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Motor con un solo `<audio>`. En iPhone, Safari ignora los cambios de volumen: ahí solo reproduce, pausa y para. */
export function createWebAudioEngine(): AudioEngineAdapter {
  let state: AudioEngineState = { status: 'idle', trackId: null, volume: 1, sleepAt: null, error: null };
  let el: HTMLAudioElement | null = null;
  const listeners = new Set<(s: AudioEngineState) => void>();
  /** Cambia con cada orden: lo que siga cargando de antes ya no suena. */
  let order = 0;
  let volume: Ramp = { from: 1, to: 1, at: 0, ms: 0 };
  let kind: AudioTrackKind = 'sleep';
  let sleep: Ramp | null = null;
  let stopping: { ramp: Ramp; done: Promise<void>; finish: () => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const set = (change: Partial<AudioEngineState>) => {
    state = { ...state, ...change };
    setTrackActive(state.status !== 'idle' && state.status !== 'error');
    for (const fn of listeners) fn(state);
  };

  const endStopping = () => {
    const s = stopping;
    stopping = null;
    s?.finish();
  };

  /** Suelta el archivo y deja el motor en reposo o en error. */
  const release = (change: Partial<AudioEngineState>) => {
    order += 1;
    sleep = null;
    if (timer) clearTimeout(timer);
    timer = null;
    set({ status: 'idle', trackId: null, sleepAt: null, error: null, ...change });
    el?.pause();
    el?.removeAttribute('src');
    el?.load();
    endStopping();
  };

  const fail = (e?: unknown) =>
    release({
      status: 'error',
      error:
        (e as { name?: string } | undefined)?.name === 'NotAllowedError'
          ? 'bloqueado'
          : navigator.onLine === false
            ? 'sin_conexion'
            : 'no_disponible',
    });

  /** Pone el volumen que toca ahora y programa el siguiente cambio. */
  const update = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!el || state.status === 'idle' || state.status === 'error') return;
    const now = Date.now();
    if ((sleep && now >= sleep.at + sleep.ms) || (stopping && now >= stopping.ramp.at + stopping.ramp.ms)) {
      release({});
      return;
    }
    const level = rampAt(volume, now) * (sleep ? rampAt(sleep, now) : 1) * (stopping ? rampAt(stopping.ramp, now) : 1);
    el.volume = Math.min(1, Math.max(0, level));
    if (stopping || now < volume.at + volume.ms || (sleep && now >= sleep.at)) timer = setTimeout(update, STEP_MS);
    else if (sleep) timer = setTimeout(update, sleep.at - now);
  };

  const armSleep = (wanted: number | null) => {
    const ms = sleepLimit(kind, wanted);
    if (ms == null) {
      sleep = null;
      return null;
    }
    const end = Date.now() + Math.max(0, ms);
    const fade = Math.min(SLEEP_FADE_MS, Math.max(0, ms));
    sleep = { from: 1, to: 0, at: end - fade, ms: fade };
    return end;
  };

  const element = () => {
    if (el) return el;
    el = new Audio();
    el.preload = 'auto';
    // `status` distingue lo que pidió la app de lo que decide el sistema (una llamada, otra app con sonido).
    el.addEventListener('pause', () => state.status === 'playing' && el!.paused && set({ status: 'paused' }));
    el.addEventListener('playing', () => state.status === 'paused' && !el!.paused && set({ status: 'playing' }));
    el.addEventListener('error', () => state.trackId != null && fail());
    el.addEventListener('ended', () => release({}));
    el.addEventListener('timeupdate', update);
    return el;
  };

  const sound = async (mine: number): Promise<boolean> => {
    try {
      await element().play();
    } catch (e) {
      if (mine === order) fail(e);
      return false;
    }
    if (mine === order) {
      set({ status: 'playing' });
      return true;
    }
    // Se pidió pausa o parar mientras cargaba.
    if (state.status !== 'playing' && state.status !== 'loading') el?.pause();
    return false;
  };

  return {
    kind: 'web',
    async play({ track, loop, volume: v, sleepMs }) {
      const mine = ++order;
      kind = track.kind;
      endStopping();
      stopMediaKeepAlive();
      const audio = element();
      volume = { from: v, to: v, at: 0, ms: 0 };
      set({ status: 'loading', trackId: track.id, volume: v, sleepAt: armSleep(sleepMs), error: null });
      audio.src = track.url;
      audio.loop = loop;
      update();
      if ((await sound(mine)) && !savesData()) void prefetchTrack(track);
      return state;
    },
    async pause() {
      if (stopping) release({});
      if (state.status !== 'playing' && state.status !== 'loading') return state;
      order += 1;
      set({ status: 'paused' });
      el?.pause();
      return state;
    },
    async resume() {
      if (stopping) {
        endStopping();
        update();
      } else if (state.status === 'paused') {
        // «Cargando» y no «en pausa»: así una pausa que llegue antes de que suene sí la detiene.
        const mine = ++order;
        set({ status: 'loading' });
        await sound(mine);
      }
      return state;
    },
    async stop({ fadeMs = 0 } = {}) {
      if (fadeMs > 0 && state.status === 'playing') {
        if (!stopping) {
          let finish!: () => void;
          const done = new Promise<void>((r) => (finish = r));
          stopping = { ramp: { from: 1, to: 0, at: Date.now(), ms: fadeMs }, done, finish };
          update();
        }
        await stopping!.done;
        return state;
      }
      if (state.status !== 'idle') release({});
      return state;
    },
    async setVolume(v, fadeMs = 0) {
      if (stopping) return state;
      const now = Date.now();
      volume = { from: rampAt(volume, now), to: v, at: now, ms: fadeMs };
      set({ volume: v });
      update();
      return state;
    },
    async setSleepTimer(ms) {
      if (state.status === 'idle' || state.status === 'error') return state;
      set({ sleepAt: armSleep(ms) });
      update();
      return state;
    },
    getState: async () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
