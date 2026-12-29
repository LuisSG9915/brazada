export type AudioTrackKind = 'sleep' | 'workout';

/** Pista larga que se repite de fondo. El hash del nombre cambia con el contenido. */
export type AudioTrack = { id: string; title: string; kind: AudioTrackKind; url: string; durationS: number };

/** Las que Luis ya escuchó y están en R2. Se generan con scripts/audio/generar.py. */
export const AUDIO_TRACKS: readonly AudioTrack[] = [];

export const tracksOf = (kind: AudioTrackKind): AudioTrack[] => AUDIO_TRACKS.filter((t) => t.kind === kind);
