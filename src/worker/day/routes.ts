import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { isLocalDate } from '../../shared/dates';
import { daySummary } from './summary';

export const dayRoutes = new Hono<AppEnv>();

dayRoutes.get('/:date', async (c) => {
  const date = c.req.param('date');
  if (!isLocalDate(date)) return c.json({ error: 'fecha_invalida' }, 400);
  return c.json(await daySummary(c.env.DB, c.var.userId, date));
});
