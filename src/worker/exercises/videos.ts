import { Hono } from 'hono';
import { parseByteRange, type ByteRange } from '../../shared/byte-range';
import type { AppEnv } from '../env';
import { serveR2Media } from '../r2-media';

export { parseByteRange, type ByteRange };

export const VIDEO_FILE_RE = /^[a-z0-9-]+-[a-f0-9]{8}\.mp4$/;

export const exerciseVideoRoutes = new Hono<AppEnv>();

exerciseVideoRoutes.on(['GET', 'HEAD'], '/:file', async (c) => {
  const file = c.req.param('file');
  const bucket = c.env.EXERCISE_VIDEOS;
  if (!bucket || !VIDEO_FILE_RE.test(file)) return c.notFound();
  return serveR2Media(c, bucket, file, 'video/mp4');
});
