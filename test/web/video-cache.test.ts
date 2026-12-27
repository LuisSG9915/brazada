import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VIDEO_CACHE,
  VIDEO_CACHE_MAX,
  handleVideoFetch,
  prefetchVideos,
  synthesizeRangeResponse,
} from '../../src/web/video-cache';
import { videoOf } from '../../src/shared/exercise-videos';

const SAMPLE_BYTES = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);

function videoResponse(bytes: Uint8Array = SAMPLE_BYTES, contentType = 'video/mp4', status = 200): Response {
  const copy = new Uint8Array(bytes);
  return new Response(copy, {
    status,
    headers: { 'content-type': contentType },
  });
}

function createMemoryCache(initial: Array<[string, Response]> = []) {
  const store = new Map<string, Response>();
  const toKey = (input: RequestInfo | URL): string => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(raw, window.location.origin);
    return `${u.origin}${u.pathname}${u.search}`;
  };
  for (const [k, v] of initial) store.set(toKey(k), v);

  const cache = {
    async match(req: RequestInfo | URL): Promise<Response | undefined> {
      const hit = store.get(toKey(req));
      return hit ? hit.clone() : undefined;
    },
    async put(req: RequestInfo | URL, res: Response): Promise<void> {
      store.set(toKey(req), res.clone());
    },
    async delete(req: RequestInfo | URL): Promise<boolean> {
      return store.delete(toKey(req));
    },
    async keys(): Promise<readonly Request[]> {
      return [...store.keys()].map((k) => new Request(k));
    },
  } as unknown as Cache;

  return {
    cache,
    keys: () => [...store.keys()],
    has: (url: string) => store.has(toKey(url)),
  };
}

async function readBytes(res: Response): Promise<number[]> {
  return [...new Uint8Array(await res.arrayBuffer())];
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('video-cache constants', () => {
  it('expone nombre de caché y límite FIFO esperados', () => {
    expect(VIDEO_CACHE).toBe('brazada-ex-video-v1');
    expect(VIDEO_CACHE_MAX).toBe(80);
  });
});

describe('synthesizeRangeResponse', () => {
  it('sin Range devuelve 200 con cuerpo completo y accept-ranges: bytes', async () => {
    const res = await synthesizeRangeResponse(videoResponse(), null);
    expect(res.status).toBe(200);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(await readBytes(res)).toEqual([...SAMPLE_BYTES]);
  });

  it('bytes=0-1 devuelve 206 con los 2 primeros bytes y cabeceras exactas', async () => {
    const res = await synthesizeRangeResponse(videoResponse(), 'bytes=0-1');
    expect(res.status).toBe(206);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(res.headers.get('content-range')).toBe(`bytes 0-1/${SAMPLE_BYTES.length}`);
    expect(res.headers.get('content-length')).toBe('2');
    expect(await readBytes(res)).toEqual([10, 20]);
  });

  it('bytes=4- devuelve 206 hasta el final', async () => {
    const res = await synthesizeRangeResponse(videoResponse(), 'bytes=4-');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 4-${SAMPLE_BYTES.length - 1}/${SAMPLE_BYTES.length}`);
    expect(res.headers.get('content-length')).toBe(String(SAMPLE_BYTES.length - 4));
    expect(await readBytes(res)).toEqual([50, 60, 70, 80, 90, 100]);
  });

  it('bytes=-3 devuelve 206 con los últimos 3 bytes', async () => {
    const res = await synthesizeRangeResponse(videoResponse(), 'bytes=-3');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 7-9/${SAMPLE_BYTES.length}`);
    expect(res.headers.get('content-length')).toBe('3');
    expect(await readBytes(res)).toEqual([80, 90, 100]);
  });

  it('bytes=9999- devuelve 416 con content-range bytes */<len>', async () => {
    const res = await synthesizeRangeResponse(videoResponse(), 'bytes=9999-');
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe(`bytes */${SAMPLE_BYTES.length}`);
  });
});

describe('handleVideoFetch', () => {
  it('cache miss con Range llama a fetcher sin Range ni cabeceras condicionales, guarda 200 completo y devuelve 206', async () => {
    const mem = createMemoryCache();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const req = input instanceof Request ? input : new Request(input);
      expect(req.headers.has('range')).toBe(false);
      expect(req.headers.has('if-none-match')).toBe(false);
      expect(req.headers.has('if-modified-since')).toBe(false);
      expect(req.headers.has('if-range')).toBe(false);
      return videoResponse();
    });

    const req = new Request(`${window.location.origin}/ex-video/clip-12345678.mp4?v=1`, {
      headers: {
        range: 'bytes=0-1',
        'if-none-match': '"abc"',
        'if-modified-since': 'Wed, 21 Oct 2015 07:28:00 GMT',
        'if-range': '"abc"',
      },
    });
    const res = await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-1/${SAMPLE_BYTES.length}`);
    expect(res.headers.get('content-length')).toBe('2');
    expect(await readBytes(res)).toEqual([10, 20]);

    const expectedKey = `${window.location.origin}/ex-video/clip-12345678.mp4`;
    expect(mem.keys()).toEqual([expectedKey]);
    const stored = await mem.cache.match(expectedKey);
    expect(stored?.status).toBe(200);
    expect(await readBytes(stored!)).toEqual([...SAMPLE_BYTES]);
  });

  it('no guarda respuestas 200 text/html (fallback SPA)', async () => {
    const mem = createMemoryCache();
    const fetcher = vi.fn(
      async () =>
        new Response('<html>SPA</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    );

    const req = new Request(`${window.location.origin}/ex-video/missing-12345678.mp4`);
    const res = await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch);

    expect(res.headers.get('content-type')).toContain('text/html');
    expect(mem.keys()).toEqual([]);
  });

  it('cache hit con Range devuelve 206 sin llamar a fetcher (offline)', async () => {
    const url = `${window.location.origin}/ex-video/clip-12345678.mp4`;
    const mem = createMemoryCache([[url, videoResponse()]]);
    const fetcher = vi.fn(async () => {
      throw new Error('should not fetch');
    });

    const req = new Request(`${url}?ignored=1`, { headers: { range: 'bytes=0-1' } });
    const res = await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch);

    expect(fetcher).not.toHaveBeenCalled();
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-1/${SAMPLE_BYTES.length}`);
    expect(await readBytes(res)).toEqual([10, 20]);
  });

  it('error de red sin caché devuelve 404 para fallback inmediato del <video>', async () => {
    const mem = createMemoryCache();
    const fetcher = vi.fn(async () => {
      throw new Error('offline');
    });

    const req = new Request(`${window.location.origin}/ex-video/clip-12345678.mp4`);
    const res = await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch);

    expect(res.status).toBe(404);
  });

  it('con navigator.onLine false: cache miss devuelve 404 sin llamar a fetcher y cache hit sigue sirviendo 206', async () => {
    const mem = createMemoryCache();
    const onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetcher = vi.fn(async () => videoResponse(new Uint8Array([1, 2, 3])));
    try {
      const missReq = new Request(`${window.location.origin}/ex-video/miss-12345678.mp4`);
      const missRes = await handleVideoFetch(missReq, mem.cache, fetcher as unknown as typeof fetch);
      expect(missRes.status).toBe(404);
      expect(fetcher).not.toHaveBeenCalled();

      const hitUrl = `${window.location.origin}/ex-video/hit-12345678.mp4`;
      await mem.cache.put(hitUrl, videoResponse(new Uint8Array([10, 20, 30, 40])));
      const hitReq = new Request(hitUrl, { headers: { range: 'bytes=1-2' } });
      const hitRes = await handleVideoFetch(hitReq, mem.cache, fetcher as unknown as typeof fetch);
      expect(hitRes.status).toBe(206);
      expect(await readBytes(hitRes)).toEqual([20, 30]);
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      onLineSpy.mockRestore();
    }
  });

  it('FIFO: al superar maxEntries elimina las llaves más antiguas', async () => {
    const mem = createMemoryCache();
    const fetcher = vi.fn(async () => videoResponse());

    for (const name of ['one', 'two', 'three']) {
      const req = new Request(`${window.location.origin}/ex-video/${name}-00000001.mp4`);
      await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch, 2);
    }

    expect(mem.keys()).toEqual([
      `${window.location.origin}/ex-video/two-00000001.mp4`,
      `${window.location.origin}/ex-video/three-00000001.mp4`,
    ]);
  });

  it('si cache.match rechaza sigue consultando red y devuelve 206', async () => {
    const mem = createMemoryCache();
    vi.spyOn(mem.cache, 'match').mockRejectedValue(new DOMException('Cache unavailable', 'SecurityError'));
    const fetcher = vi.fn(async () => videoResponse());

    const req = new Request(`${window.location.origin}/ex-video/clip-12345678.mp4`, {
      headers: { range: 'bytes=0-1' },
    });
    const res = await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-1/${SAMPLE_BYTES.length}`);
    expect(res.headers.get('content-length')).toBe('2');
    expect(await readBytes(res)).toEqual([10, 20]);
  });

  it('si cache.put o trimCache fallan con errores de almacenamiento sigue devolviendo 206', async () => {
    const mem = createMemoryCache();
    vi.spyOn(mem.cache, 'put').mockRejectedValue(new DOMException('Quota exceeded', 'QuotaExceededError'));
    vi.spyOn(mem.cache, 'keys').mockRejectedValue(new DOMException('Storage unavailable', 'SecurityError'));
    const fetcher = vi.fn(async () => videoResponse());

    const req = new Request(`${window.location.origin}/ex-video/clip-12345678.mp4`, {
      headers: { range: 'bytes=0-1' },
    });
    const res = await handleVideoFetch(req, mem.cache, fetcher as unknown as typeof fetch);

    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-1/${SAMPLE_BYTES.length}`);
    expect(res.headers.get('content-length')).toBe('2');
    expect(await readBytes(res)).toEqual([10, 20]);
  });
});

describe('prefetchVideos', () => {
  it('deduplica IDs que comparten URL, omite IDs sin video y purga entradas obsoletas', async () => {
    const stale = `${window.location.origin}/ex-video/old-clip-deadbeef.mp4`;
    const other = `${window.location.origin}/other/keep.bin`;
    const mem = createMemoryCache([
      [stale, videoResponse()],
      [other, videoResponse()],
    ]);
    const events: string[] = [];
    const origDelete = mem.cache.delete.bind(mem.cache);
    vi.spyOn(mem.cache, 'delete').mockImplementation(async (req) => {
      events.push('delete');
      return origDelete(req);
    });
    vi.stubGlobal('caches', {
      open: vi.fn(async (name: string) => {
        expect(name).toBe(VIDEO_CACHE);
        return mem.cache;
      }),
    });
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => {
      events.push('fetch');
      return videoResponse();
    });
    vi.stubGlobal('fetch', fetchMock);

    // ex_pullover y fx_Straight-Arm_Pulldown comparten straight-arm-lat-pull-down-fa032c54.mp4
    await prefetchVideos(['ex_pullover', 'fx_Straight-Arm_Pulldown', 'ex_sin_video', 'ex_press_banca']);

    const requested = fetchMock.mock.calls.map((c) => c[0]);
    expect(requested).toEqual([videoOf('ex_pullover')!.url, videoOf('ex_press_banca')!.url]);
    expect(events[0]).toBe('delete');
    expect(mem.has(videoOf('ex_pullover')!.url)).toBe(true);
    expect(mem.has(videoOf('ex_press_banca')!.url)).toBe(true);
    expect(mem.has(stale)).toBe(false);
    expect(mem.has(other)).toBe(true);
  });

  it('omite cache.put si el clip ya quedó en caché mientras corría fetch (p. ej. vía SW)', async () => {
    const mem = createMemoryCache();
    const putSpy = vi.spyOn(mem.cache, 'put');
    const url = videoOf('ex_press_banca')!.url;
    vi.stubGlobal('caches', { open: vi.fn(async () => mem.cache) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await mem.cache.put(`${window.location.origin}${url}`, videoResponse());
        putSpy.mockClear();
        return videoResponse();
      }),
    );

    await prefetchVideos(['ex_press_banca']);
    expect(putSpy).not.toHaveBeenCalled();
  });

  it('no guarda respuestas no-video/*', async () => {
    const mem = createMemoryCache();
    vi.stubGlobal('caches', { open: vi.fn(async () => mem.cache) });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html>SPA</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
      ),
    );

    await prefetchVideos(['ex_press_banca']);
    expect(mem.keys()).toEqual([]);
  });

  it('nunca lanza si fetch falla o caches no existe', async () => {
    const mem = createMemoryCache();
    vi.stubGlobal('caches', { open: vi.fn(async () => mem.cache) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );
    await expect(prefetchVideos(['ex_press_banca'])).resolves.toBeUndefined();

    vi.stubGlobal('caches', undefined);
    await expect(prefetchVideos(['ex_press_banca'])).resolves.toBeUndefined();
  });
});
