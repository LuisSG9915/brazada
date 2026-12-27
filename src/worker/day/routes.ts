import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';
import { addDays, isLocalDate } from '../../shared/dates';
import { daySummary } from './summary';

export const dayRoutes = new Hono<AppEnv>();

/** Pasos por día, para los hábitos. Antes de `/:date`, que si no lo tomaría por una fecha. */
dayRoutes.get('/steps', async (c) => {
  const from = c.req.query('from') ?? '',
    to = c.req.query('to') ?? '';
  if (!isLocalDate(from) || !isLocalDate(to) || from > to || addDays(from, 31) < to)
    return c.json({ error: 'fecha_invalida' }, 400);
  const rows = await scoped(c.env.DB, c.var.userId).all<{ local_date: string; steps: number }>(
    'SELECT local_date, steps FROM daily_steps WHERE user_id = :uid AND local_date BETWEEN ? AND ?',
    from,
    to,
  );
  return c.json(Object.fromEntries(rows.map((r) => [r.local_date, r.steps])));
});

dayRoutes.get('/:date', async (c) => {
  const date = c.req.param('date');
  if (!isLocalDate(date)) return c.json({ error: 'fecha_invalida' }, 400);
  return c.json(await daySummary(c.env.DB, c.var.userId, date));
});
