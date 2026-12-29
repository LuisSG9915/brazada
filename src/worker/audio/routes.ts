import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { serveR2Media } from '../r2-media';

export const AUDIO_FILE_RE = /^[a-z0-9-]+-[a-f0-9]{8}\.m4a$/;

/** Pistas genéricas, sin datos de nadie. Públicas porque el reproductor nativo de Android no lleva la cookie de sesión. */
export const audioRoutes = new Hono<AppEnv>();

audioRoutes.on(['GET', 'HEAD'], '/:file', async (c) => {
  const file = c.req.param('file');
  const bucket = c.env.EXERCISE_VIDEOS;
  if (!bucket || !AUDIO_FILE_RE.test(file)) return c.notFound();
  return serveR2Media(c, bucket, `audio/${file}`, 'audio/mp4');
});
