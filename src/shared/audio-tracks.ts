export type AudioTrackKind = 'sleep' | 'workout';

/** Pista larga que se repite de fondo. El hash del nombre cambia con el contenido. */
export type AudioTrack = { id: string; title: string; kind: AudioTrackKind; url: string; durationS: number };

/** Las que Luis ya escuchó y están en R2. Se generan con scripts/audio/generar.py. */
export const AUDIO_TRACKS: readonly AudioTrack[] = [
  { id: 'ruido-rosa', title: 'Ruido rosa', kind: 'sleep', url: '/audio/ruido-rosa-d78bc4fa.m4a', durationS: 600 },
  { id: 'ruido-cafe', title: 'Ruido café', kind: 'sleep', url: '/audio/ruido-cafe-a92979a5.m4a', durationS: 600 },
  { id: 'olas', title: 'Olas', kind: 'sleep', url: '/audio/olas-f3c87668.m4a', durationS: 600 },
  { id: 'lluvia', title: 'Lluvia', kind: 'sleep', url: '/audio/lluvia-ddb9989b.m4a', durationS: 600 },
  { id: 'amanecer', title: 'Amanecer', kind: 'workout', url: '/audio/amanecer-e89d668b.m4a', durationS: 600 },
  { id: 'marea', title: 'Marea', kind: 'workout', url: '/audio/marea-2b2ac27c.m4a', durationS: 600 },
];

export const tracksOf = (kind: AudioTrackKind): AudioTrack[] => AUDIO_TRACKS.filter((t) => t.kind === kind);

/** «Toda la noche»: un sonido olvidado no se queda para siempre. El servicio de Android aplica el mismo tope. */
export const MAX_SLEEP_MS = 8 * 3_600_000;
/** Cuánto puede sonar una pista; null sin límite. */
export const sleepLimit = (kind: AudioTrackKind, ms: number | null): number | null =>
  kind === 'sleep' ? Math.min(ms ?? MAX_SLEEP_MS, MAX_SLEEP_MS) : ms;
