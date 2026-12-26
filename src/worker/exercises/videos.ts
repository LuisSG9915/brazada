import { Hono } from 'hono';
import { parseByteRange, type ByteRange } from '../../shared/byte-range';
import type { AppEnv } from '../env';

export { parseByteRange, type ByteRange };

export const VIDEO_FILE_RE = /^[a-z0-9-]+-[a-f0-9]{8}\.mp4$/;

export const exerciseVideoRoutes = new Hono<AppEnv>();

function videoHeaders(obj: Pick<R2Object, 'httpEtag'>): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'video/mp4',
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
  };
  if (obj.httpEtag) headers.etag = obj.httpEtag;
  return headers;
}

exerciseVideoRoutes.on(['GET', 'HEAD'], '/:file', async (c) => {
  const file = c.req.param('file');
  const bucket = c.env.EXERCISE_VIDEOS;
  if (!bucket || !VIDEO_FILE_RE.test(file)) return c.notFound();

  const rangeHeader = c.req.header('range');
  if (rangeHeader !== undefined) {
    const head = await bucket.head(file);
    if (!head) return c.notFound();

    const parsed = parseByteRange(rangeHeader, head.size);
    if (parsed === 'invalid') {
      return new Response(null, {
        status: 416,
        headers: {
          'content-range': `bytes */${head.size}`,
          'accept-ranges': 'bytes',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    const length = parsed.end - parsed.start + 1;
    if (c.req.method === 'HEAD') {
      return new Response(null, {
        status: 206,
        headers: {
          ...videoHeaders(head),
          'content-length': String(length),
          'content-range': `bytes ${parsed.start}-${parsed.end}/${head.size}`,
        },
      });
    }

    const obj = await bucket.get(file, { range: { offset: parsed.start, length } });
    if (!obj) return c.notFound();
    return new Response(obj.body, {
      status: 206,
      headers: {
        ...videoHeaders(obj),
        'content-length': String(length),
        'content-range': `bytes ${parsed.start}-${parsed.end}/${head.size}`,
      },
    });
  }

  if (c.req.method === 'HEAD') {
    const head = await bucket.head(file);
    if (!head) return c.notFound();
    return new Response(null, {
      status: 200,
      headers: {
        ...videoHeaders(head),
        'content-length': String(head.size),
      },
    });
  }

  const obj = await bucket.get(file);
  if (!obj) return c.notFound();
  return new Response(obj.body, {
    status: 200,
    headers: {
      ...videoHeaders(obj),
      'content-length': String(obj.size),
    },
  });
});
