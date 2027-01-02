import { useEffect, useState } from 'preact/hooks';
import { MAX_SLEEP_MS, tracksOf, type AudioTrack } from '../shared/audio-tracks';
import { getAudioEngine } from './audio-engine';
import type { AudioEngineState } from './audio-engine/types';
import { loadPrefs } from './breath/presets';
import { ensureResumed, getContext } from './workout-audio';

const KEY = 'brazada.sleep_sounds';
const MIN = 60_000;

export const SLEEP_OPTIONS: { label: string; ms: number }[] = [
  { label: '15 min', ms: 15 * MIN },
  { label: '30 min', ms: 30 * MIN },
  { label: '1 h', ms: 60 * MIN },
  { label: '2 h', ms: 120 * MIN },
  { label: '8 h', ms: MAX_SLEEP_MS },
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

export const SLEEP_PROBLEM: Record<NonNullable<AudioEngineState['error']>, string> = {
  sin_conexion: 'Necesitas conexión la primera vez que uses este sonido.',
  bloqueado: 'Toca el sonido otra vez para que empiece.',
  no_disponible: 'No se pudo poner el sonido. Inténtalo otra vez.',
};

export const SOUND_ABOUT: Record<string, string> = {
  'ruido-rosa': 'Suave, como un ventilador',
  'ruido-cafe': 'Grave y profundo',
  olas: 'Va y viene, despacio',
  lluvia: 'Constante y pareja',
};

/** Lo último elegido, si hay, y con cuánto tiempo. */
export function lastSleepSound(): { track: AudioTrack | null; ms: number } {
  const p = loadSleepPrefs();
  return { track: tracksOf('sleep').find((t) => t.id === p.sound) ?? null, ms: p.ms };
}

/** Pone un sonido en bucle con el volumen y el tiempo guardados. Hay que llamarlo dentro de un toque. */
export function playSleep(track: AudioTrack, sleepMs?: number): Promise<AudioEngineState> {
  const p = loadSleepPrefs();
  saveSleepPrefs({ ...p, sound: track.id });
  return getAudioEngine('sleep').play({ track, loop: true, volume: p.volume, sleepMs: sleepMs ?? p.ms });
}

/** «Quedan 1 h 20 min»: redondeado hacia arriba y nunca negativo. */
export function timeLeft(sleepAt: number, now = Date.now()): string {
  const min = Math.max(0, Math.ceil((sleepAt - now) / MIN));
  const h = Math.floor(min / 60);
  const rest = min % 60;
  const text = h ? `${h} h${rest ? ` ${rest} min` : ''}` : `${min} min`;
  return `${min === 1 ? 'Queda' : 'Quedan'} ${text}`.replace(/^Quedan 0 min$/, 'Queda 0 min');
}

/** La sesión común de Respiración para dormir: empieza sola y, según el perfil, cambia a un ritmo sin retención. */
export const BREATH_HREF = '/respiracion?p=478&t=night&m=3&go=1';

/** El navegador solo deja arrancar el audio dentro de un toque: se prepara antes de ir a respirar. */
export function prepareBreathAudio(): void {
  const { soundscape, voice } = loadPrefs();
  const ctx = soundscape === 'silencio' && voice === 'no' ? null : getContext();
  if (ctx) void ensureResumed(ctx);
}
