import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from './env';
import { FEEDBACK_KINDS, FEEDBACK_MAX, type FeedbackItem } from '../shared/feedback';
import { onlyReviewers } from './foods/review';

export const FEEDBACK_RETENTION_DAYS = 180;
const MAX_PER_DAY = 10;
const MAX_LIST = 100;

const body = z.object({
  /** Lo pone el teléfono: reintentar el mismo envío no lo duplica. */
  id: z.string().regex(/^[\w-]{8,64}$/),
  kind: z.enum(FEEDBACK_KINDS),
  message: z.string().trim().min(1).max(FEEDBACK_MAX),
  route: z.string().max(200).optional(),
});

export const feedbackRoutes = new Hono<AppEnv>();

feedbackRoutes.post('/', async (c) => {
  const parsed = body.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  const d = parsed.data;
  const n = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > ? AND id <> ?',
  )
    .bind(c.var.userId, new Date(Date.now() - 86_400_000).toISOString(), d.id)
    .first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_PER_DAY) return c.json({ error: 'demasiados_mensajes' }, 429);
  await c.env.DB.prepare(
    `INSERT INTO feedback (id, user_id, kind, message, route, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
  )
    .bind(
      d.id,
      c.var.userId,
      d.kind,
      d.message,
      d.route ?? null,
      c.req.header('user-agent')?.slice(0, 300) ?? null,
      new Date().toISOString(),
    )
    .run();
  return c.body(null, 204);
});

// Estas dos cruzan usuarios a propósito: son para quien revisa.
feedbackRoutes.get('/', onlyReviewers, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT f.id, f.kind, f.message, f.route, f.device, u.email, f.created_at, f.resolved_at
       FROM feedback f JOIN users u ON u.id = f.user_id
      ORDER BY f.resolved_at IS NOT NULL, f.created_at DESC LIMIT ${MAX_LIST}`,
  ).all<FeedbackItem>();
  return c.json(results);
});

feedbackRoutes.post('/:id/resolve', onlyReviewers, async (c) => {
  const parsed = z.object({ resolved: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  const r = await c.env.DB.prepare('UPDATE feedback SET resolved_at = ? WHERE id = ?')
    .bind(parsed.data.resolved ? new Date().toISOString() : null, c.req.param('id'))
    .run();
  if (!r.meta.changes) return c.json({ error: 'no_encontrado' }, 404);
  return c.body(null, 204);
});
