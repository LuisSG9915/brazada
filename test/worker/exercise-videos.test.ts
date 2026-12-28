import { env, SELF } from 'cloudflare:test';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../../src/worker/env';
import { exerciseVideoRoutes, parseByteRange } from '../../src/worker/exercises/videos';
import { runR2OrphanGc } from '../../src/worker/meals/r2-gc';
import { resetDb } from './helpers';

const SAMPLE_KEY = 'barbell-bench-press-12345678.mp4';
const SAMPLE_BYTES = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

function fakeVideoBucket(objects: Record<string, Uint8Array>) {
  const head = vi.fn(async (key: string) => {
    const data = objects[key];
    if (!data) return null;
    return {
      key,
      size: data.byteLength,
      httpEtag: `"etag-${key}"`,
    } as unknown as R2Object;
  });

  const get = vi.fn(async (key: string, opts?: R2GetOptions) => {
    const data = objects[key];
    if (!data) return null;
    let slice = data;
    if (opts?.range && 'offset' in opts.range) {
      const offset = opts.range.offset ?? 0;
      const length = opts.range.length ?? data.byteLength - offset;
      slice = data.subarray(offset, offset + length);
    }
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(slice);
        controller.close();
      },
    });
    return {
      key,
      size: data.byteLength,
      httpEtag: `"etag-${key}"`,
      body,
    } as unknown as R2ObjectBody;
  });

  return {
    bucket: { head, get } as unknown as R2Bucket,
    head,
    get,
  };
}

function makeApp(bucket?: R2Bucket) {
  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.env = { ...env, EXERCISE_VIDEOS: bucket } as AppEnv['Bindings'];
    await next();
  });
  app.route('/ex-video', exerciseVideoRoutes);
  return app;
}

describe('parseByteRange', () => {
  it('acepta rangos explícitos, abiertos al final y de sufijo', () => {
    expect(parseByteRange('bytes=0-1', 10)).toEqual({ start: 0, end: 1 });
    expect(parseByteRange('bytes=5-', 10)).toEqual({ start: 5, end: 9 });
    expect(parseByteRange('bytes=-4', 10)).toEqual({ start: 6, end: 9 });
    expect(parseByteRange('bytes=4-999', 10)).toEqual({ start: 4, end: 9 });
    expect(parseByteRange('bytes=-999', 10)).toEqual({ start: 0, end: 9 });
  });

  it('rechaza rangos inválidos, multi-rango o fuera de límites', () => {
    expect(parseByteRange('bytes=10-12', 10)).toBe('invalid');
    expect(parseByteRange('bytes=8-3', 10)).toBe('invalid');
    expect(parseByteRange('bytes=0-1,2-3', 10)).toBe('invalid');
    expect(parseByteRange('items=0-1', 10)).toBe('invalid');
    expect(parseByteRange('bytes=-0', 10)).toBe('invalid');
    expect(parseByteRange('bytes=-', 10)).toBe('invalid');
    expect(parseByteRange('bytes=0-0', 0)).toBe('invalid');
  });
});

describe('exerciseVideoRoutes', () => {
  it('sirve el archivo completo con cabeceras públicas e inmutables sin Range', async () => {
    const { bucket } = fakeVideoBucket({ [SAMPLE_KEY]: SAMPLE_BYTES });
    const app = makeApp(bucket);

    const res = await app.request(`/ex-video/${SAMPLE_KEY}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-length')).toBe(String(SAMPLE_BYTES.byteLength));
    expect(res.headers.get('etag')).toBe(`"etag-${SAMPLE_KEY}"`);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(SAMPLE_BYTES);
  });

  it('responde 206 para Range bytes=0-1, bytes=4- y bytes=-3', async () => {
    const { bucket } = fakeVideoBucket({ [SAMPLE_KEY]: SAMPLE_BYTES });
    const app = makeApp(bucket);

    const r1 = await app.request(`/ex-video/${SAMPLE_KEY}`, { headers: { Range: 'bytes=0-1' } });
    expect(r1.status).toBe(206);
    expect(r1.headers.get('content-range')).toBe(`bytes 0-1/${SAMPLE_BYTES.byteLength}`);
    expect(r1.headers.get('content-length')).toBe('2');
    expect(new Uint8Array(await r1.arrayBuffer())).toEqual(new Uint8Array([0, 1]));

    const r2 = await app.request(`/ex-video/${SAMPLE_KEY}`, { headers: { Range: 'bytes=4-' } });
    expect(r2.status).toBe(206);
    expect(r2.headers.get('content-range')).toBe(`bytes 4-${SAMPLE_BYTES.byteLength - 1}/${SAMPLE_BYTES.byteLength}`);
    expect(r2.headers.get('content-length')).toBe('6');
    expect(new Uint8Array(await r2.arrayBuffer())).toEqual(new Uint8Array([4, 5, 6, 7, 8, 9]));

    const r3 = await app.request(`/ex-video/${SAMPLE_KEY}`, { headers: { Range: 'bytes=-3' } });
    expect(r3.status).toBe(206);
    expect(r3.headers.get('content-range')).toBe(`bytes 7-${SAMPLE_BYTES.byteLength - 1}/${SAMPLE_BYTES.byteLength}`);
    expect(r3.headers.get('content-length')).toBe('3');
    expect(new Uint8Array(await r3.arrayBuffer())).toEqual(new Uint8Array([7, 8, 9]));
  });

  it('responde 416 cuando el Range está fuera de límites', async () => {
    const { bucket } = fakeVideoBucket({ [SAMPLE_KEY]: SAMPLE_BYTES });
    const app = makeApp(bucket);

    const res = await app.request(`/ex-video/${SAMPLE_KEY}`, { headers: { Range: 'bytes=9999-' } });
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe(`bytes */${SAMPLE_BYTES.byteLength}`);
  });

  it('soporta HEAD con cabeceras completas y cuerpo vacío', async () => {
    const { bucket } = fakeVideoBucket({ [SAMPLE_KEY]: SAMPLE_BYTES });
    const app = makeApp(bucket);

    const res = await app.request(`/ex-video/${SAMPLE_KEY}`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(SAMPLE_BYTES.byteLength));
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([]));
  });

  it('devuelve 404 para nombres inválidos, objeto inexistente o binding ausente', async () => {
    const { bucket } = fakeVideoBucket({ [SAMPLE_KEY]: SAMPLE_BYTES });
    const app = makeApp(bucket);

    for (const invalid of [
      '..%2Fsecret.mp4',
      '../secret.mp4',
      'sin-hash.mp4',
      'UPPER-12345678.mp4',
      'bad-1234567.mp4',
    ]) {
      const res = await app.request(`/ex-video/${invalid}`);
      expect(res.status).toBe(404);
    }

    const missing = await app.request('/ex-video/missing-exercise-12345678.mp4');
    expect(missing.status).toBe(404);

    const appNoBucket = makeApp(undefined);
    const noBinding = await appNoBucket.request(`/ex-video/${SAMPLE_KEY}`);
    expect(noBinding.status).toBe(404);
  });
});

describe('integración pública y aislamiento de R2', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('SELF.fetch a /ex-video/sin-hash.mp4 no exige autenticación (404, nunca 401)', async () => {
    const res = await SELF.fetch('https://x/ex-video/sin-hash.mp4');
    expect(res.status).toBe(404);
  });

  it('runR2OrphanGc solo inspecciona env.PHOTOS y nunca EXERCISE_VIDEOS', async () => {
    const photosList = vi.fn(async () => ({ objects: [], truncated: false }));
    const videosList = vi.fn(async () => ({ objects: [], truncated: false }));
    const videosHead = vi.fn(async () => null);
    const videosDelete = vi.fn(async () => {});
    const photosBucket = {
      list: photosList,
      head: async () => null,
      delete: async () => {},
    } as unknown as R2Bucket;
    const videosBucket = { list: videosList, head: videosHead, delete: videosDelete } as unknown as R2Bucket;

    await runR2OrphanGc(
      { DB: env.DB, PHOTOS: photosBucket, EXERCISE_VIDEOS: videosBucket } as Parameters<typeof runR2OrphanGc>[0],
      { now: new Date('2026-12-10T09:00:00Z') },
    );

    expect(photosList).toHaveBeenCalledTimes(1);
    expect(videosList).not.toHaveBeenCalled();
    expect(videosHead).not.toHaveBeenCalled();
    expect(videosDelete).not.toHaveBeenCalled();
  });
});
