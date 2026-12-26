import { parseByteRange } from '../shared/byte-range';
import { VIDEO_URLS, videoOf } from '../shared/exercise-videos';

export const VIDEO_CACHE = 'brazada-ex-video-v1';
export const VIDEO_CACHE_MAX = 80;

const VIDEO_PREFIX = '/ex-video/';
const PREFETCH_BATCH_SIZE = 4;

const isVideoResponse = (res: Response): boolean =>
  (res.headers.get('content-type') ?? '').toLowerCase().startsWith('video/');

function cacheKeyFor(url: string): string {
  const base =
    typeof self !== 'undefined' && self.location?.origin && self.location.origin !== 'null'
      ? self.location.origin
      : undefined;
  const parsed = base ? new URL(url, base) : new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
}

async function trimCache(cache: Cache, maxEntries: number): Promise<void> {
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((k) => cache.delete(k)));
}

/** Construye una respuesta 200 o 206/416 (HTTP Range de un solo rango) a partir de una respuesta completa en caché. */
export async function synthesizeRangeResponse(
  full: Response,
  rangeHeader: string | null,
): Promise<Response> {
  if (!rangeHeader) {
    const headers = new Headers(full.headers);
    headers.set('accept-ranges', 'bytes');
    if (!headers.has('content-type')) headers.set('content-type', 'video/mp4');
    return new Response(full.body, { status: 200, headers });
  }

  const buffer = await full.arrayBuffer();
  const parsed = parseByteRange(rangeHeader, buffer.byteLength);
  if (parsed === 'invalid') {
    return new Response(null, {
      status: 416,
      headers: {
        'accept-ranges': 'bytes',
        'content-range': `bytes */${buffer.byteLength}`,
      },
    });
  }

  const contentType = full.headers.get('content-type') || 'video/mp4';
  const length = parsed.end - parsed.start + 1;
  const slice = buffer.slice(parsed.start, parsed.end + 1);
  const headers = new Headers(full.headers);
  headers.set('accept-ranges', 'bytes');
  headers.set('content-type', contentType);
  headers.set('content-range', `bytes ${parsed.start}-${parsed.end}/${buffer.byteLength}`);
  headers.set('content-length', String(length));
  return new Response(slice, { status: 206, headers });
}

/** Cache-first para videos: siempre guarda el 200 completo (clave origin + pathname) y sintetiza Range 206. */
export async function handleVideoFetch(
  request: Request,
  cache: Cache,
  fetcher: typeof fetch = fetch,
  maxEntries: number = VIDEO_CACHE_MAX,
): Promise<Response> {
  const key = cacheKeyFor(request.url);
  const rangeHeader = request.headers.get('range');

  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    return synthesizeRangeResponse(hit, rangeHeader);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new Response('', { status: 404, statusText: 'Offline' });
  }

  const upstreamHeaders = new Headers(request.headers);
  upstreamHeaders.delete('range');
  upstreamHeaders.delete('if-none-match');
  upstreamHeaders.delete('if-modified-since');
  upstreamHeaders.delete('if-range');
  const upstreamReq = new Request(request.url, {
    method: 'GET',
    headers: upstreamHeaders,
  });

  let res: Response;
  try {
    res = await fetcher(upstreamReq);
  } catch {
    // 404 en vez de 5xx: Chromium reintenta respuestas 5xx de <video> varios segundos antes de disparar error.
    return new Response('', { status: 404, statusText: 'Offline' });
  }

  if (res.status === 200 && isVideoResponse(res)) {
    await cache.put(key, res.clone()).catch(() => undefined);
    await trimCache(cache, maxEntries).catch(() => undefined);
    return synthesizeRangeResponse(res, rangeHeader);
  }

  return res;
}

const openCache = async (): Promise<Cache | null> => {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(VIDEO_CACHE);
  } catch {
    return null;
  }
};

async function fetchAndCache(url: string, cache: Cache): Promise<void> {
  const key = cacheKeyFor(url);
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) return;
  const res = await fetch(url);
  if (res.status === 200 && isVideoResponse(res)) {
    if (await cache.match(key).catch(() => undefined)) return;
    await cache.put(key, res).catch(() => undefined);
  }
}

/** Precarga en lotes de 4 los videos de la sesión y purga entradas obsoletas. Nunca lanza. */
export async function prefetchVideos(exerciseIds: string[]): Promise<void> {
  try {
    const cache = await openCache();
    if (!cache) return;
    const keys = (await cache.keys().catch(() => [])) ?? [];
    await Promise.allSettled(
      keys
        .filter((k) => {
          try {
            const pathname = new URL(k.url).pathname;
            return pathname.startsWith(VIDEO_PREFIX) && !VIDEO_URLS.has(pathname);
          } catch {
            return false;
          }
        })
        .map((k) => cache.delete(k)),
    );
    const urls = [
      ...new Set(
        exerciseIds.flatMap((id) => {
          const video = videoOf(id);
          return video ? [video.url] : [];
        }),
      ),
    ];
    for (let i = 0; i < urls.length; i += PREFETCH_BATCH_SIZE) {
      await Promise.allSettled(
        urls.slice(i, i + PREFETCH_BATCH_SIZE).map((url) => fetchAndCache(url, cache)),
      );
    }
    await trimCache(cache, VIDEO_CACHE_MAX).catch(() => undefined);
  } catch {
    // La precarga es oportunista y nunca debe interrumpir la sesión.
  }
}
