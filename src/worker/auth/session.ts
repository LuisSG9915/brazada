import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../env';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = 'sid';

export function newSessionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function createSession(db: D1Database, userId: string, userAgent: string | null, now = new Date()) {
  const id = newSessionId();
  await db.prepare('INSERT INTO sessions (id, user_id, expires_at, user_agent) VALUES (?, ?, ?, ?)')
    .bind(id, userId, new Date(now.getTime() + SESSION_TTL_MS).toISOString(), userAgent)
    .run();
  return id;
}

export async function sessionUser(db: D1Database, sid: string, now = new Date()): Promise<string | null> {
  const row = await db.prepare('SELECT user_id FROM sessions WHERE id = ? AND expires_at > ?')
    .bind(sid, now.toISOString()).first<{ user_id: string }>();
  return row?.user_id ?? null;
}

export const deleteSession = (db: D1Database, sid: string) => db.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();

/** `/api/ingest/` se autentica con su propio token Bearer (ver ingest/token.ts). */
const PUBLIC = [/^\/api\/health$/, /^\/api\/auth\//, /^\/api\/ingest\//];

/** Exige sesión en /api/* salvo rutas públicas; pone c.var.userId. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (PUBLIC.some((r) => r.test(c.req.path))) return next();
  const sid = getCookie(c, SESSION_COOKIE);
  const userId = sid ? await sessionUser(c.env.DB, sid) : null;
  if (!userId) return c.json({ error: 'no_autenticado' }, 401);
  c.set('userId', userId);
  await next();
};
