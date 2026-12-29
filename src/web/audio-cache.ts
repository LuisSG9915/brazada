import type { AudioTrack } from '../shared/audio-tracks';
import { cacheKeyFor, synthesizeRangeResponse, trimCache } from './video-cache';

export const AUDIO_CACHE = 'brazada-audio-v1';
/** Una pista pesa varios MB. */
export const AUDIO_CACHE_MAX = 8;

/** Sirve la pista guardada. Si no lo está, no espera a bajarla completa: de eso se encarga `prefetchTrack`. */
export async function handleAudioFetch(
  request: Request,
  cache: Cache,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const hit = await cache.match(cacheKeyFor(request.url)).catch(() => undefined);
  if (hit) return synthesizeRangeResponse(hit, request.headers.get('range'));
  try {
    return await fetcher(request);
  } catch {
    return new Response('', { status: 404, statusText: 'Offline' });
  }
}

/** Guarda la pista para usarla sin conexión. Nunca lanza. */
export async function prefetchTrack(track: AudioTrack): Promise<void> {
  try {
    const cache = await caches.open(AUDIO_CACHE);
    const key = cacheKeyFor(track.url);
    if (await cache.match(key)) return;
    const res = await fetch(track.url);
    // Un archivo que no existe podría responder la página de la app con 200.
    if (res.status !== 200 || !(res.headers.get('content-type') ?? '').startsWith('audio/')) return;
    await cache.put(key, res);
    await trimCache(cache, AUDIO_CACHE_MAX);
  } catch {
    /* sin red o sin espacio: sonará con conexión */
  }
}
