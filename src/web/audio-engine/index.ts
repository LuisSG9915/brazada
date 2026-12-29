import type { AudioTrackKind } from '../../shared/audio-tracks';
import { createNativeAudioEngine, hasNativeAudio } from './native';
import type { AudioEngineAdapter } from './types';
import { createWebAudioEngine } from './web';

export type { AudioEngineAdapter, AudioEngineState } from './types';

let engine: AudioEngineAdapter | null = null;

/**
 * El reproductor de Android si el APK lo trae; si no, el de la página. Uno solo para dormir y entrenar: así nunca suenan
 * dos pistas.
 */
export function getAudioEngine(_kind: AudioTrackKind): AudioEngineAdapter {
  return (engine ??= hasNativeAudio() ? createNativeAudioEngine() : createWebAudioEngine());
}

/** Para cualquier pista: al nadar, respirar o cerrar sesión. */
export async function stopTracks(): Promise<void> {
  // El nativo puede sonar desde antes de que se cargara esta página.
  await (engine ?? (hasNativeAudio() ? getAudioEngine('sleep') : null))?.stop();
}
