import type { AudioTrack } from '../../shared/audio-tracks';

export type AudioEngineState = {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  trackId: string | null;
  /** El elegido, de 0 a 1: no refleja la bajada para dormir. */
  volume: number;
  /** Epoch en ms en que queda en silencio; null sin temporizador. */
  sleepAt: number | null;
  error: 'bloqueado' | 'sin_conexion' | 'no_disponible' | null;
};

/** Reproductor de pistas largas. Ningún método lanza: un fallo llega como `status: 'error'`. */
export interface AudioEngineAdapter {
  readonly kind: 'web' | 'native';
  /** Llamar dentro de un toque o poco después. Reemplaza lo que suene. */
  play(o: { track: AudioTrack; loop: boolean; volume: number; sleepMs: number | null }): Promise<AudioEngineState>;
  pause(): Promise<AudioEngineState>;
  /** También cancela un `stop` que todavía está bajando. */
  resume(): Promise<AudioEngineState>;
  /** Con `fadeMs` baja poco a poco y se resuelve al quedar en silencio. */
  stop(o?: { fadeMs?: number }): Promise<AudioEngineState>;
  setVolume(volume: number, fadeMs?: number): Promise<AudioEngineState>;
  setSleepTimer(ms: number | null): Promise<AudioEngineState>;
  getState(): Promise<AudioEngineState>;
  subscribe(fn: (s: AudioEngineState) => void): () => void;
}
