import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { isLocalDate } from '../../shared/dates';
import { aiWeeklyReview } from '../push/weekly-review';
import { parseQuickLog, quickLogInput } from './quick-log';

export const aiRoutes = new Hono<AppEnv>();

aiRoutes.post('/quick-log', async (c) => {
  const input = quickLogInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await parseQuickLog({ env: c.env, userId: c.var.userId }, input.data.text);
  if ('error' in r && r.error === 'cuota_ia') return c.json(r, 429);
  return c.json(r);
});

aiRoutes.get('/weekly-review/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  return c.json({ lines: await aiWeeklyReview(c.env, c.var.userId, end) });
});
