import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { isLocalDate } from '../../shared/dates';
import { aiWeeklyReview } from '../push/weekly-review';
import { parseQuickLog, quickLogInput } from './quick-log';
import { coachAnswer, coachInput } from './coach';
import { withIdempotency } from '../idempotency';

export const aiRoutes = new Hono<AppEnv>();

aiRoutes.post('/quick-log', async (c) => {
  const input = quickLogInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  return withIdempotency(c, 'ai/quick-log', async () => {
    const r = await parseQuickLog({ env: c.env, userId: c.var.userId }, input.data.text);
    if ('error' in r && r.error === 'cuota_ia') return { status: 429, body: r };
    return { status: 200, body: r };
  });
});

/** Coach IA ("Preguntar a Tali"): responde con datos reales del usuario; cuota de `ai_runs` y clave de idempotencia. */
aiRoutes.post('/coach', async (c) => {
  const input = coachInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  return withIdempotency(c, 'ai/coach', async () => {
    const r = await coachAnswer({ env: c.env, userId: c.var.userId }, input.data.question, input.data.date);
    if ('error' in r && r.error === 'cuota_ia') return { status: 429, body: r };
    if ('error' in r && r.error === 'consentimiento_requerido') return { status: 403, body: r };
    return { status: 200, body: r };
  });
});

aiRoutes.get('/weekly-review/:end', async (c) => {
  const end = c.req.param('end');
  if (!isLocalDate(end)) return c.json({ error: 'fecha_invalida' }, 400);
  return c.json({ lines: await aiWeeklyReview(c.env, c.var.userId, end) });
});
