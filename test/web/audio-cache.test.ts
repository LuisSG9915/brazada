import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AUDIO_CACHE, AUDIO_CACHE_MAX, handleAudioFetch, prefetchTrack } from '../../src/web/audio-cache';
import type { AudioTrack } from '../../src/shared/audio-tracks';

const track = (n: number): AudioTrack => ({
  id: `p${n}`,
  title: `Pista ${n}`,
  kind: 'sleep',
  url: `/audio/p${n}-1234abcd.m4a`,
  durationS: 600,
});
const href = (n: number) => new URL(track(n).url, location.origin).href;
const audio = (type = 'audio/mp4') =>
  new Response(new Uint8Array([10, 20, 30, 40, 50]), { headers: { 'content-type': type } });

let store: Map<string, Response>;
let cache: Cache;
beforeEach(() => {
  store = new Map();
  const key = (r: RequestInfo | URL) => new URL(r instanceof Request ? r.url : String(r), location.origin).href;
  cache = {
    match: async (r: RequestInfo | URL) => store.get(key(r))?.clone(),
    put: async (r: RequestInfo | URL, res: Response) => void store.set(key(r), res),
    delete: async (r: RequestInfo | URL) => store.delete(key(r)),
    keys: async () => [...store.keys()].map((k) => new Request(k)),
  } as unknown as Cache;
  vi.stubGlobal('caches', { open: vi.fn(async () => cache) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('una pista guardada suena sin conexión, también por tramos', async () => {
  store.set(href(1), audio());
  const offline = vi.fn(async () => {
    throw new TypeError('sin red');
  }) as unknown as typeof fetch;
  const whole = await handleAudioFetch(new Request(href(1)), cache, offline);
  expect(whole.status).toBe(200);
  const part = await handleAudioFetch(new Request(href(1), { headers: { Range: 'bytes=1-2' } }), cache, offline);
  expect(part.status).toBe(206);
  expect(part.headers.get('content-range')).toBe('bytes 1-2/5');
  expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([20, 30]);
  expect(offline).not.toHaveBeenCalled();
});

it('sin guardar pasa la petición tal cual, con su Range, y no espera a guardarla', async () => {
  const fetcher = vi.fn(async (_r: Request) => new Response('x', { status: 206 }));
  const req = new Request(href(1), { headers: { Range: 'bytes=0-1' } });
  const res = await handleAudioFetch(req, cache, fetcher as unknown as typeof fetch);
  expect(res.status).toBe(206);
  expect(fetcher.mock.calls[0]![0].headers.get('range')).toBe('bytes=0-1');
  expect(store.size).toBe(0);
});

it('sin guardar y sin red responde un error, no una excepción', async () => {
  const offline = vi.fn(async () => {
    throw new TypeError('sin red');
  }) as unknown as typeof fetch;
  expect((await handleAudioFetch(new Request(href(1)), cache, offline)).status).toBe(404);
});

it('prefetchTrack guarda la pista una vez y nunca una página', async () => {
  const fetchMock = vi.fn(async () => audio());
  vi.stubGlobal('fetch', fetchMock);
  await prefetchTrack(track(1));
  await prefetchTrack(track(1));
  expect(caches.open).toHaveBeenCalledWith(AUDIO_CACHE);
  expect([...store.keys()]).toEqual([href(1)]);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  fetchMock.mockImplementation(async () => audio('text/html'));
  await prefetchTrack(track(2));
  expect(store.has(href(2))).toBe(false);
});

it('guarda como máximo 8 pistas: sale la más antigua', async () => {
  vi.stubGlobal('fetch', async () => audio());
  for (let n = 1; n <= 9; n++) await prefetchTrack(track(n));
  expect(AUDIO_CACHE_MAX).toBe(8);
  expect(store.size).toBe(8);
  expect(store.has(href(1))).toBe(false);
});

it('prefetchTrack nunca lanza', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('sin red');
  });
  await prefetchTrack(track(1));
  vi.stubGlobal('caches', undefined);
  await prefetchTrack(track(1));
});

it('/audio llega al Worker y no a la página de la app', () => {
  expect(readFileSync('wrangler.jsonc', 'utf8')).toMatch(/"run_worker_first":\s*\[[^\]]*"\/audio\/\*"/);
  expect(readFileSync('src/web/sw.ts', 'utf8')).toContain('/^\\/audio\\//');
});
