import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { sleepLimit, type AudioTrackKind } from '../../shared/audio-tracks';
import { setTrackActive } from './active';
import type { AudioEngineAdapter, AudioEngineState } from './types';

/** Botones de los audífonos y de la pantalla bloqueada. */
export type NativeCommand = 'play' | 'pause' | 'next' | 'previous';
/** Lo que muestran los controles del sistema durante una rutina o la alberca. */
export type NativeControls = { title: string; subtitle: string; playing: boolean };

/** android/app/src/main/java/app/brazada/AudioEnginePlugin.kt */
interface AudioEnginePlugin {
  play(o: {
    id: string;
    title: string;
    path: string;
    kind: AudioTrackKind;
    loop: boolean;
    volume: number;
    sleepMs: number | null;
  }): Promise<AudioEngineState>;
  pause(): Promise<AudioEngineState>;
  resume(): Promise<AudioEngineState>;
  stop(o: { fadeMs: number }): Promise<AudioEngineState>;
  setVolume(o: { volume: number; fadeMs: number }): Promise<AudioEngineState>;
  setSleepTimer(o: { ms: number | null }): Promise<AudioEngineState>;
  getState(): Promise<AudioEngineState>;
  setControls(o: NativeControls | { off: true }): Promise<void>;
  addListener(event: 'state', fn: (s: AudioEngineState) => void): Promise<PluginListenerHandle>;
  addListener(event: 'command', fn: (c: { action: NativeCommand }) => void): Promise<PluginListenerHandle>;
}

let registered: AudioEnginePlugin | null = null;
const plugin = (): AudioEnginePlugin => (registered ??= registerPlugin<AudioEnginePlugin>('AudioEngine'));

/** Los APK anteriores a 1.12 no traen el plugin: ahí y en el navegador suena la página. */
export const hasNativeAudio = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AudioEngine');

/** El mismo contrato que el motor web, sobre el reproductor de Android: sigue sonando aunque la página muera. */
export function createNativeAudioEngine(): AudioEngineAdapter {
  let state: AudioEngineState = { status: 'idle', trackId: null, volume: 1, sleepAt: null, error: null };
  let kind: AudioTrackKind = 'sleep';
  const listeners = new Set<(s: AudioEngineState) => void>();

  const apply = (next: AudioEngineState): AudioEngineState => {
    const { status, trackId, volume, sleepAt, error } = next;
    const same =
      status === state.status &&
      trackId === state.trackId &&
      volume === state.volume &&
      sleepAt === state.sleepAt &&
      error === state.error;
    if (same) return state;
    state = { status, trackId, volume, sleepAt, error };
    setTrackActive(status !== 'idle' && status !== 'error');
    for (const fn of listeners) fn(state);
    return state;
  };
  const ask = async (order: Promise<AudioEngineState>): Promise<AudioEngineState> => {
    try {
      return apply(await order);
    } catch {
      return apply({ ...state, status: 'error', trackId: null, sleepAt: null, error: 'no_disponible' });
    }
  };

  void plugin()
    .addListener('state', apply)
    .catch(() => undefined);
  // Puede venir sonando de antes de que la página se recargara.
  void plugin()
    .getState()
    .then(apply)
    .catch(() => undefined);

  return {
    kind: 'native',
    play({ track, loop, volume, sleepMs }) {
      kind = track.kind;
      const { id, title, url } = track;
      return ask(plugin().play({ id, title, path: url, kind, loop, volume, sleepMs: sleepLimit(kind, sleepMs) }));
    },
    pause: () => ask(plugin().pause()),
    resume: () => ask(plugin().resume()),
    stop: ({ fadeMs = 0 } = {}) => ask(plugin().stop({ fadeMs })),
    setVolume: (volume, fadeMs = 0) => ask(plugin().setVolume({ volume, fadeMs })),
    // El tope de un sonido para dormir lo pone también el servicio: aquí `kind` puede ser de antes de recargar.
    setSleepTimer: (ms) => ask(plugin().setSleepTimer({ ms: sleepLimit(kind, ms) })),
    getState: () => ask(plugin().getState()),
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

let shown = '';
/** Pone, cambia o quita (null) los controles del sistema. Mientras están, los botones llegan a `onNativeCommand`. */
export function setNativeControls(c: NativeControls | null): void {
  const next = JSON.stringify(c);
  if (next === shown || (c == null && shown === '')) return;
  shown = c == null ? '' : next;
  void plugin()
    .setControls(c ?? { off: true })
    .catch(() => undefined);
}

export function onNativeCommand(fn: (c: NativeCommand) => void): () => void {
  let on = true;
  const handle = plugin()
    .addListener('command', (c) => {
      if (on) fn(c.action);
    })
    .catch(() => null);
  return () => {
    on = false;
    void handle.then((h) => h?.remove());
  };
}
