import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { isLocalDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { CSS_PROTOCOL, cssInputError, cssPace100 } from '../../shared/css';
import { loadCssHistory, type CssResult } from './css';
import { userToday } from '../suggestions/suggest';

const cssBody = z.object({
  t400_s: z.number().finite(),
  t200_s: z.number().finite(),
  date: z.string().refine(isLocalDate).optional(),
});

export const benchmarkRoutes = new Hono<AppEnv>();

benchmarkRoutes.get('/css', async (c) => {
  const history = await loadCssHistory(c.env.DB, c.var.userId);
  return c.json({ latest: history[0] ?? null, history });
});

benchmarkRoutes.post('/css', async (c) => {
  const body = cssBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const { t400_s, t200_s } = body.data;
  const bad = cssInputError({ t400_s, t200_s });
  if (bad) return c.json({ error: 'tiempos_invalidos', message: bad }, 400);
  const css = cssPace100({ t400_s, t200_s });
  const id = newId();
  const date = body.data.date ?? await userToday(c.env.DB, c.var.userId);
  await c.env.DB.prepare('INSERT INTO benchmarks (id, user_id, workout_id, protocol, result, local_date) VALUES (?, ?, NULL, ?, ?, ?)')
    .bind(id, c.var.userId, CSS_PROTOCOL, JSON.stringify({ t400_s, t200_s, css_pace_100_s: css }), date).run();
  return c.json({ id, local_date: date, t400_s, t200_s, css_pace_100_s: css } satisfies CssResult, 201);
});
