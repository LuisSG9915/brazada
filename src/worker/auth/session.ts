import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../env';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = 'sid';

export function newSessionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Reautenticación reciente: sesión de menos de 15 min (acciones sensibles: passkeys, borrar cuenta, exportar, token de ingesta). */
export const REAUTH_MAX_AGE_MS = 15 * 60_000;

/** Exige sesión iniciada hace menos de `REAUTH_MAX_AGE_MS`; si no, devuelve 403 `reautenticacion_requerida`. */
export async function requireRecentAuth(c: Context<AppEnv>): Promise<Response | null> {
  const sid = getCookie(c, SESSION_COOKIE);
  if (!sid || (await sessionAgeMs(c.env.DB, sid)) > REAUTH_MAX_AGE_MS) {
    return c.json({ error: 'reautenticacion_requerida' }, 403);
  }
  return null;
}
/** Cada cuánto se refresca `last_seen_at` (no se escribe en cada petición). */
const LAST_SEEN_EVERY_MS = 60 * 60_000;
/** La sesión se renueva con el uso, como máximo una vez al día. */
const RENEW_EVERY_MS = 24 * 60 * 60_000;
/**
 * El sync de Android en segundo plano manda la cookie a mano y no puede guardar la nueva: si renovara la fila,
 * el WebView no recibiría cookie fresca y la suya caducaría igual a los 30 días.
 */
const NO_RENEW = /^\/api\/integrations\/health-sync/;

/**
 * Lo que se guarda en D1 es 'h:' + SHA-256 del id de la cookie: quien lea la base no puede usarlo como cookie.
 * Filas anteriores a esto guardan el id en claro; se aceptan solo con `id NOT LIKE 'h:%'` y se pasan a hash al primer uso.
 */
export async function hashSid(sid: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sid));
  return 'h:' + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db: D1Database, userId: string, userAgent: string | null, now = new Date()) {
  const id = newSessionId();
  const iso = now.toISOString();
  await db
    .prepare(
      'INSERT INTO sessions (id, user_id, expires_at, user_agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(await hashSid(id), userId, new Date(now.getTime() + SESSION_TTL_MS).toISOString(), userAgent, iso, iso)
    .run();
  return id;
}

function setSessionCookie(c: Context<AppEnv>, sid: string): void {
  setCookie(c, SESSION_COOKIE, sid, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

/** Crea la sesión y pone la cookie: el mismo camino para el código por correo y la passkey. */
export async function startSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const sid = await createSession(c.env.DB, userId, c.req.header('user-agent') ?? null);
  setSessionCookie(c, sid);
}

/** Alarga la sesión y su cookie otros 30 días. No toca respuestas que ya ponen cookie (borrar cuenta) o que se cachean (fotos). */
async function renewSession(c: Context<AppEnv>, sid: string, row: SessionRow & { hash: string }): Promise<void> {
  const left = Date.parse(row.expires_at) - Date.now();
  if (left > SESSION_TTL_MS - RENEW_EVERY_MS || NO_RENEW.test(c.req.path)) return;
  if (c.res.status === 401 || c.res.headers.has('set-cookie') || c.res.headers.has('cache-control')) return;
  // `created_at` se rellena antes de perder el vencimiento original: de él depende la reautenticación reciente.
  const created = row.created_at ?? new Date(Date.parse(row.expires_at) - SESSION_TTL_MS).toISOString();
  try {
    const res = await c.env.DB.prepare('UPDATE sessions SET expires_at = ?, created_at = ? WHERE id = ?')
      .bind(new Date(Date.now() + SESSION_TTL_MS).toISOString(), created, row.hash)
      .run();
    if (res.meta.changes) setSessionCookie(c, sid);
  } catch (err) {
    console.error('session renew error', err);
  }
}

interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
  created_at: string | null;
  last_seen_at: string | null;
}

/** Fila de la sesión para el id de la cookie. Rechaza cookies que sean un hash ('h:…'): nunca valen como id. */
async function findSession(db: D1Database, sid: string): Promise<(SessionRow & { hash: string }) | null> {
  if (!sid || sid.startsWith('h:')) return null;
  const hash = await hashSid(sid);
  const cols = 'id, user_id, expires_at, created_at, last_seen_at';
  let row = await db.prepare(`SELECT ${cols} FROM sessions WHERE id = ?`).bind(hash).first<SessionRow>();
  if (!row) {
    row = await db
      .prepare(`SELECT ${cols} FROM sessions WHERE id = ? AND id NOT LIKE 'h:%'`)
      .bind(sid)
      .first<SessionRow>();
    if (row)
      await db
        .prepare('UPDATE sessions SET id = ? WHERE id = ?')
        .bind(hash, sid)
        .run()
        .catch(() => undefined);
  }
  return row ? { ...row, hash } : null;
}

export async function sessionUser(db: D1Database, sid: string, now = new Date()): Promise<string | null> {
  const row = await findSession(db, sid);
  return row && row.expires_at > now.toISOString() ? row.user_id : null;
}

/** Antigüedad de la sesión (`created_at`; en filas viejas se deduce del vencimiento). Infinity si no existe. */
export async function sessionAgeMs(db: D1Database, sid: string, now = new Date()): Promise<number> {
  const row = await findSession(db, sid);
  if (!row) return Number.POSITIVE_INFINITY;
  const created = row.created_at ? Date.parse(row.created_at) : Date.parse(row.expires_at) - SESSION_TTL_MS;
  return now.getTime() - created;
}

export async function deleteSession(db: D1Database, sid: string) {
  const row = await findSession(db, sid);
  if (row) await db.prepare('DELETE FROM sessions WHERE id = ?').bind(row.hash).run();
}

/** `/api/ingest/` se autentica con su propio token Bearer (ver ingest/token.ts). */
const PUBLIC = [/^\/api\/health$/, /^\/api\/auth\//, /^\/api\/ingest\//];

/** Exige sesión en /api/* salvo rutas públicas; pone c.var.userId. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (PUBLIC.some((r) => r.test(c.req.path))) return next();
  const sid = getCookie(c, SESSION_COOKIE);
  const row = sid ? await findSession(c.env.DB, sid) : null;
  if (!sid || !row || row.expires_at <= new Date().toISOString()) return c.json({ error: 'no_autenticado' }, 401);
  c.set('userId', row.user_id);
  c.set('sessionId', row.hash);
  const stale = !row.last_seen_at || Date.now() - Date.parse(row.last_seen_at) > LAST_SEEN_EVERY_MS;
  if (stale) {
    const upd = c.env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), row.hash)
      .run()
      .catch(() => undefined);
    try {
      c.executionCtx.waitUntil(upd);
    } catch {
      /* sin executionCtx (tests): la promesa ya corre */
    }
  }
  await next();
  await renewSession(c, sid, row);
};
