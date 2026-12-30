import { useEffect, useRef, useState } from 'preact/hooks';
import { tracksOf, type AudioTrack } from '../shared/audio-tracks';
import { getAudioEngine } from './audio-engine';
import { attachDucking, type Ducking } from './audio-engine/ducking';
import type { AudioEngineState } from './audio-engine/types';
import { startMediaKeepAlive } from './workout-audio';

const MUSIC_KEY = 'brazada.player_music';
const VOLUME_KEY = 'brazada.player_music_volume';
const END_FADE_MS = 4000;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sin almacenamiento */
  }
};
function savedVolume(): number {
  const v = Number.parseFloat(read(VOLUME_KEY) ?? '');
  return v >= 0 && v <= 1 ? v : 0.5;
}

const problemOf = (s: AudioEngineState): string | null =>
  s.status !== 'error'
    ? null
    : s.error === 'bloqueado'
      ? 'Toca la pista para que empiece a sonar.'
      : 'No se pudo cargar la música. Tu rutina sigue.';

export type WorkoutMusicControls = {
  tracks: AudioTrack[];
  trackId: string | null;
  choose(id: string | null): void;
  volume: number;
  setVolume(v: number): void;
  problem: string | null;
  /** Pone la pista elegida desde donde iba. */
  retry(): void;
};

/** Música de fondo de la rutina: suena mientras corre, se pausa con ella y baja cuando habla la voz. */
export function useWorkoutMusic(o: { running: boolean; finished: boolean; mediaKeys: boolean }): WorkoutMusicControls {
  const [tracks] = useState(() => tracksOf('workout'));
  const [trackId, setTrackId] = useState<string | null>(() => {
    const id = read(MUSIC_KEY);
    return tracks.some((t) => t.id === id) ? id : null;
  });
  const [volume, setVolumeState] = useState(savedVolume);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef({ ...o, volume });
  live.current = { ...o, volume };
  const duck = useRef<Ducking | null>(null);
  const engine = getAudioEngine('workout');
  /** Cambia con cada orden: lo que aún espera respuesta del reproductor ya no se aplica. */
  const order = useRef(0);

  const release = () => {
    duck.current?.detach();
    duck.current = null;
  };
  /** Sin pista, los botones de los audífonos vuelven a depender del audio silencioso. */
  const holdKeys = () => {
    if (live.current.mediaKeys && !live.current.finished) startMediaKeepAlive();
  };

  async function start(track: AudioTrack) {
    const mine = ++order.current;
    duck.current ??= attachDucking(engine, live.current.volume);
    const now = await engine.getState();
    if (mine !== order.current) return;
    const level = duck.current?.volumeNow() ?? live.current.volume;
    let s: AudioEngineState;
    if (now.trackId === track.id && (now.status === 'paused' || now.status === 'playing')) {
      // Si se estaba apagando por el resumen, vuelve; y recupera el volumen que tenía si la voz la había bajado.
      s = await engine.resume();
      if (mine !== order.current) return;
      if (s.status === 'playing') await engine.setVolume(level, 500);
    } else s = await engine.play({ track, loop: true, volume: level, sleepMs: null });
    if (mine === order.current) setProblem(problemOf(s));
  }

  // Un sonido para dormir no acompaña el entreno. Al salir, la música tampoco se queda.
  useEffect(() => {
    void engine.stop();
    const off = engine.subscribe((s) => {
      // Con la rutina en marcha nadie pidió pausa: fue otra app, una llamada o los audífonos al desconectarse. A veces vuelve sola.
      if (s.status === 'paused' && live.current.running) setProblem('Se pausó la música.');
      if (s.status === 'playing') setProblem(null);
      if (s.status !== 'error') return;
      setProblem(problemOf(s));
      release();
      holdKeys();
    });
    return () => {
      off();
      order.current += 1;
      release();
      void engine.stop();
    };
  }, []);

  useEffect(() => {
    const track = tracks.find((t) => t.id === trackId);
    if (!track || o.finished) return;
    if (o.running) void start(track);
    else {
      order.current += 1;
      void engine.pause();
    }
  }, [o.running, o.finished, trackId]);

  useEffect(() => {
    if (!o.finished) return;
    order.current += 1;
    // Primero se suelta: si no, al acabar la voz subiría el volumen a media bajada.
    release();
    void engine.stop({ fadeMs: END_FADE_MS });
  }, [o.finished]);

  const retry = () => {
    const track = tracks.find((t) => t.id === trackId);
    if (track && live.current.running) void start(track);
  };

  return {
    tracks,
    trackId,
    choose(id) {
      write(MUSIC_KEY, id ?? '');
      setProblem(null);
      setTrackId(id);
      if (id == null) {
        order.current += 1;
        release();
        void engine.stop().then(holdKeys);
        return;
      }
      // Tocar la misma pista reintenta; una distinta la pone el efecto.
      if (id === trackId) retry();
    },
    volume,
    setVolume(v) {
      write(VOLUME_KEY, String(v));
      setVolumeState(v);
      duck.current?.setBase(v);
    },
    problem,
    retry,
  };
}
