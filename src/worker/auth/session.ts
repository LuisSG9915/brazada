import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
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

/** Crea la sesión y pone la cookie: el mismo camino para el código por correo y la passkey. */
export async function startSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const sid = await createSession(c.env.DB, userId, c.req.header('user-agent') ?? null);
  setCookie(c, SESSION_COOKIE, sid, {
    httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function sessionUser(db: D1Database, sid: string, now = new Date()): Promise<string | null> {
  const row = await db.prepare('SELECT user_id FROM sessions WHERE id = ? AND expires_at > ?')
    .bind(sid, now.toISOString()).first<{ user_id: string }>();
  return row?.user_id ?? null;
}

/** Antigüedad de la sesión (la sesión no guarda su alta: se deduce de su vencimiento). Infinity si no existe. */
export async function sessionAgeMs(db: D1Database, sid: string, now = new Date()): Promise<number> {
  const row = await db.prepare('SELECT expires_at FROM sessions WHERE id = ?').bind(sid).first<{ expires_at: string }>();
  return row ? now.getTime() - (Date.parse(row.expires_at) - SESSION_TTL_MS) : Number.POSITIVE_INFINITY;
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
