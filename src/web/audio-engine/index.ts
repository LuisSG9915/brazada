import type { AudioTrackKind } from '../../shared/audio-tracks';
import type { AudioEngineAdapter } from './types';
import { createWebAudioEngine } from './web';

export type { AudioEngineAdapter, AudioEngineState } from './types';

let web: AudioEngineAdapter | null = null;

/**
 * El motor para cada tipo de pista. Las de entreno usan siempre el web: comparten los botones de audífonos con la
 * rutina. Las de dormir usarán el nativo de Android cuando exista; un solo motor garantiza que no suenen dos.
 */
export function getAudioEngine(_kind: AudioTrackKind): AudioEngineAdapter {
  return (web ??= createWebAudioEngine());
}

/** Para cualquier pista: al nadar, respirar o cerrar sesión. */
export async function stopTracks(): Promise<void> {
  await web?.stop();
}
