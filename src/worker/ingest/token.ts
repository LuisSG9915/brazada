import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';

export const INGEST_PROVIDER = 'ingest';

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Token personal: `bz_` + 32 bytes aleatorios. Solo se guarda su hash; se muestra una vez. */
export function newIngestToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `bz_${btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')}`;
}

export async function createIngestToken(db: D1Database, userId: string): Promise<string> {
  const token = newIngestToken();
  await db
    .prepare(
      `INSERT INTO integrations (user_id, provider, ingest_token_hash) VALUES (?, ?, ?)
     ON CONFLICT (user_id, provider) DO UPDATE SET ingest_token_hash = excluded.ingest_token_hash`,
    )
    .bind(userId, INGEST_PROVIDER, await sha256Hex(token))
    .run();
  return token;
}

export const hasIngestToken = async (db: D1Database, userId: string) =>
  !!(await db
    .prepare('SELECT 1 AS x FROM integrations WHERE user_id = ? AND provider = ? AND ingest_token_hash IS NOT NULL')
    .bind(userId, INGEST_PROVIDER)
    .first());

export const revokeIngestToken = (db: D1Database, userId: string) =>
  db
    .prepare('UPDATE integrations SET ingest_token_hash = NULL WHERE user_id = ? AND provider = ?')
    .bind(userId, INGEST_PROVIDER)
    .run();

/** Autentica `Authorization: Bearer bz_…` y pone c.var.userId. */
export const requireIngestToken: MiddlewareHandler<AppEnv> = async (c, next) => {
  const m = /^Bearer (bz_[A-Za-z0-9_-]{20,})$/.exec(c.req.header('authorization') ?? '');
  const row = m
    ? await c.env.DB.prepare('SELECT user_id FROM integrations WHERE provider = ? AND ingest_token_hash = ?')
        .bind(INGEST_PROVIDER, await sha256Hex(m[1]))
        .first<{ user_id: string }>()
    : null;
  if (!row) return c.json({ error: 'token_invalido' }, 401);
  c.set('userId', row.user_id);
  await next();
};
