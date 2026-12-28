import type { Context } from 'hono';
import type { AppEnv } from '../env';

export const IP_WINDOW_MS = 60 * 60 * 1000;
export const IP_MAX_CODE_REQUESTS = 10;
/** Comprobaciones de código por hora: holgado para una red compartida, corto para adivinar. */
export const IP_MAX_VERIFY = 60;

/** Huella de la IP del cliente (no se guarda la IP). Sin cabecera de Cloudflare (pruebas locales) cae en un valor fijo. */
export async function ipHash(c: Context<AppEnv>): Promise<string> {
  const ip = c.req.header('cf-connecting-ip') ?? 'sin-ip';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`brazada-ip:${ip}`));
  return [...new Uint8Array(buf)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Reserva atómica de una solicitud por IP: false si ya se superó el límite en la ventana. */
export async function takeIpSlot(
  db: D1Database,
  hash: string,
  limit = IP_MAX_CODE_REQUESTS,
  now = new Date(),
): Promise<boolean> {
  const since = new Date(now.getTime() - IP_WINDOW_MS).toISOString();
  const row = await db
    .prepare(
      `INSERT INTO auth_ip_requests (ip_hash, created_at)
     SELECT ?, ? WHERE (SELECT count(*) FROM auth_ip_requests WHERE ip_hash = ? AND created_at > ?) < ?
     RETURNING rowid`,
    )
    .bind(hash, now.toISOString(), hash, since, limit)
    .first();
  return !!row;
}
