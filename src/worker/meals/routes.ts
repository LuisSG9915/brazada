import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { parseMeal, parseMealInput } from './parse';

export const mealRoutes = new Hono<AppEnv>();

mealRoutes.post('/parse', async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = parseMealInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await parseMeal({ env: c.env, userId: c.var.userId }, input.data);
  if ('error' in r && r.error === 'cuota_ia') return c.json({ error: 'cuota_ia' }, 429);
  return c.json(r);
});
