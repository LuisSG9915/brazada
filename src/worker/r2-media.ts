import type { Context } from 'hono';
import { parseByteRange } from '../shared/byte-range';
import type { AppEnv } from './env';

function mediaHeaders(obj: Pick<R2Object, 'httpEtag'>, contentType: string): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': contentType,
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
  };
  if (obj.httpEtag) headers.etag = obj.httpEtag;
  return headers;
}

/** Sirve un archivo público de R2 con nombre inmutable: completo, por tramos (Range) o solo sus cabeceras (HEAD). */
export async function serveR2Media(
  c: Context<AppEnv>,
  bucket: R2Bucket,
  key: string,
  contentType: string,
): Promise<Response> {
  const rangeHeader = c.req.header('range');
  if (rangeHeader !== undefined) {
    const head = await bucket.head(key);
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
          ...mediaHeaders(head, contentType),
          'content-length': String(length),
          'content-range': `bytes ${parsed.start}-${parsed.end}/${head.size}`,
        },
      });
    }

    const obj = await bucket.get(key, { range: { offset: parsed.start, length } });
    if (!obj) return c.notFound();
    return new Response(obj.body, {
      status: 206,
      headers: {
        ...mediaHeaders(obj, contentType),
        'content-length': String(length),
        'content-range': `bytes ${parsed.start}-${parsed.end}/${head.size}`,
      },
    });
  }

  if (c.req.method === 'HEAD') {
    const head = await bucket.head(key);
    if (!head) return c.notFound();
    return new Response(null, {
      status: 200,
      headers: {
        ...mediaHeaders(head, contentType),
        'content-length': String(head.size),
      },
    });
  }

  const obj = await bucket.get(key);
  if (!obj) return c.notFound();
  return new Response(obj.body, {
    status: 200,
    headers: {
      ...mediaHeaders(obj, contentType),
      'content-length': String(obj.size),
    },
  });
}
