import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { aiBlockedStatus } from '../ai/run';
import { parseSleepInput, parseSleepScreenshot } from './parse-sleep';

export const wellnessRoutes = new Hono<AppEnv>();

wellnessRoutes.post('/parse-sleep', async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = parseSleepInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await parseSleepScreenshot({ env: c.env, userId: c.var.userId }, input.data);
  return c.json(r, aiBlockedStatus(r) ?? 200);
});
