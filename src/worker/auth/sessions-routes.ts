import { Hono } from 'hono';
import type { AppEnv } from '../env';

/** Sesiones activas de la persona: ver dónde está abierta su cuenta y cerrar las que no reconozca. */
export const sessionRoutes = new Hono<AppEnv>();

sessionRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, user_agent, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_seen_at, created_at, expires_at) DESC LIMIT 50',
  )
    .bind(c.var.userId, new Date().toISOString())
    .all<{
      id: string;
      user_agent: string | null;
      created_at: string | null;
      last_seen_at: string | null;
      expires_at: string;
    }>();
  const current = c.var.sessionId;
  return c.json({
    sessions: results.map((s) => ({
      id: s.id,
      user_agent: s.user_agent,
      created_at: s.created_at,
      last_seen_at: s.last_seen_at,
      current: s.id === current,
    })),
  });
});

// Va antes de '/:id' para que 'revoke-others' no se lea como un id.
sessionRoutes.post('/revoke-others', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?')
    .bind(c.var.userId, c.var.sessionId)
    .run();
  return c.body(null, 204);
});

sessionRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  if (id === c.var.sessionId) return c.json({ error: 'sesion_actual' }, 400);
  const r = await c.env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').bind(id, c.var.userId).run();
  if (!r.meta.changes) return c.json({ error: 'no_encontrada' }, 404);
  return c.body(null, 204);
});
