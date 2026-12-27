import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { aiBlockedStatus } from '../ai/run';
import { parseCoachInput, parseCoachRoutine, parseWorkoutInput, parseWorkoutScreenshot } from './parse-screenshot';

export const workoutRoutes = new Hono<AppEnv>();

workoutRoutes.post('/parse-screenshot', async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = parseWorkoutInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await parseWorkoutScreenshot({ env: c.env, userId: c.var.userId }, input.data);
  return c.json(r, aiBlockedStatus(r) ?? 200);
});

workoutRoutes.post('/parse-coach', async (c) => {
  const input = parseCoachInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await parseCoachRoutine({ env: c.env, userId: c.var.userId }, input.data);
  return c.json(r, aiBlockedStatus(r) ?? 200);
});
