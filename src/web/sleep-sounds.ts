import { useEffect, useState } from 'preact/hooks';
import { MAX_SLEEP_MS, tracksOf, type AudioTrack } from '../shared/audio-tracks';
import { getAudioEngine } from './audio-engine';
import type { AudioEngineState } from './audio-engine/types';

const KEY = 'brazada.sleep_sounds';
const MIN = 60_000;

export const SLEEP_OPTIONS: { label: string; ms: number }[] = [
  { label: '15 min', ms: 15 * MIN },
  { label: '30 min', ms: 30 * MIN },
  { label: '1 h', ms: 60 * MIN },
  { label: '2 h', ms: 120 * MIN },
  { label: 'Toda la noche', ms: MAX_SLEEP_MS },
];

/** Lo último elegido en este dispositivo. */
export type SleepPrefs = { sound: string | null; ms: number; volume: number };

export function loadSleepPrefs(): SleepPrefs {
  let p: Partial<SleepPrefs> | null = null;
  try {
    p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    /* sin almacenamiento o dañado */
  }
  const v = p?.volume;
  return {
    sound: tracksOf('sleep').find((t) => t.id === p?.sound)?.id ?? null,
    ms: SLEEP_OPTIONS.find((o) => o.ms === p?.ms)?.ms ?? 30 * MIN,
    volume: typeof v === 'number' && v >= 0 && v <= 1 ? v : 0.5,
  };
}

export function saveSleepPrefs(p: SleepPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* sin almacenamiento */
  }
}

/** El sonido para dormir cargado, suene o esté en pausa. La música de una rutina no cuenta. */
export const sleepTrackOf = (s: AudioEngineState): AudioTrack | null =>
  tracksOf('sleep').find((t) => t.id === s.trackId) ?? null;

/** «23:45», con la hora del teléfono. */
export function clockAt(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
}

export function useAudioEngineState(): AudioEngineState {
  const [state, setState] = useState<AudioEngineState>({
    status: 'idle',
    trackId: null,
    volume: 1,
    sleepAt: null,
    error: null,
  });
  useEffect(() => {
    const engine = getAudioEngine('sleep');
    let on = true;
    const refresh = () => void engine.getState().then((s) => on && setState(s));
    // Con la página dormida toda la noche pudo perderse el aviso de que terminó.
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    const off = engine.subscribe(setState);
    refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      on = false;
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return state;
}
