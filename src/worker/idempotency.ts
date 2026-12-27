import type { Context } from 'hono';
import type { AppEnv } from './env';

/** Vigencia de una respuesta guardada. */
export const IDEMPOTENCY_TTL_MS = 24 * 3_600_000;
/** Una reserva sin respuesta más vieja que esto se considera abandonada (el worker murió) y se puede retomar. */
const IN_FLIGHT_MS = 2 * 60_000;
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Clave del header `Idempotency-Key`, o null si falta o no es válida (entonces la ruta corre normal). */
export function idempotencyKey(c: Context<AppEnv>): string | null {
  const k = c.req.header('idempotency-key')?.trim();
  return k && KEY_RE.test(k) ? k : null;
}

type Result = { status: number; body: unknown };

/**
 * Ejecuta `run` una sola vez por (usuario, clave, ruta):
 * - con respuesta 200 guardada → la devuelve sin ejecutar (no cobra IA otra vez);
 * - con otra petición en curso → 409 `en_proceso`;
 * - solo se guardan respuestas 200 exitosas: un 429/400/500, o un 200 con `error: 'no_entendido'`, libera la clave para reintentar.
 */
export async function withIdempotency(
  c: Context<AppEnv>,
  route: string,
  run: (key: string | null) => Promise<Result>,
): Promise<Response> {
  const key = idempotencyKey(c);
  if (!key) {
    const r = await run(null);
    return c.json(r.body as object, r.status as 200);
  }
  const db = c.env.DB;
  const userId = c.var.userId;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const staleIso = new Date(now - IN_FLIGHT_MS).toISOString();
  const expiredIso = new Date(now - IDEMPOTENCY_TTL_MS).toISOString();

  // Reserva atómica: inserta, o retoma una fila vencida o una reserva abandonada.
  const claim = await db
    .prepare(
      `INSERT INTO idempotency_keys (user_id, key, route, status, body, created_at) VALUES (?, ?, ?, 0, NULL, ?)
     ON CONFLICT (user_id, key, route) DO UPDATE SET status = 0, body = NULL, created_at = excluded.created_at
     WHERE idempotency_keys.created_at < ? OR (idempotency_keys.status = 0 AND idempotency_keys.created_at < ?)`,
    )
    .bind(userId, key, route, nowIso, expiredIso, staleIso)
    .run();

  if (claim.meta.changes === 0) {
    const row = await db
      .prepare('SELECT status, body FROM idempotency_keys WHERE user_id = ? AND key = ? AND route = ?')
      .bind(userId, key, route)
      .first<{ status: number; body: string | null }>();
    if (row && row.status === 200 && row.body != null) {
      c.header('idempotent-replay', 'true');
      return c.json(JSON.parse(row.body), 200);
    }
    return c.json({ error: 'en_proceso' }, 409);
  }

  const release = () =>
    db
      .prepare('DELETE FROM idempotency_keys WHERE user_id = ? AND key = ? AND route = ? AND status = 0')
      .bind(userId, key, route)
      .run();
  let r: Result;
  try {
    r = await run(key);
  } catch (e) {
    await release().catch(() => undefined);
    throw e;
  }
  // Un fallo de la IA (`no_entendido`) viaja con 200 pero no es un resultado: no se guarda, así "Reintentar" vuelve a llamar.
  const failed =
    typeof r.body === 'object' && r.body !== null && (r.body as { error?: unknown }).error === 'no_entendido';
  if (r.status === 200 && !failed) {
    await db
      .prepare('UPDATE idempotency_keys SET status = 200, body = ? WHERE user_id = ? AND key = ? AND route = ?')
      .bind(JSON.stringify(r.body), userId, key, route)
      .run();
  } else {
    await release();
  }
  return c.json(r.body as object, r.status as 200);
}

/** Purga diaria de claves vencidas. */
export async function purgeIdempotencyKeys(db: D1Database, now = new Date()): Promise<void> {
  await db
    .prepare('DELETE FROM idempotency_keys WHERE created_at < ?')
    .bind(new Date(now.getTime() - IDEMPOTENCY_TTL_MS).toISOString())
    .run();
}
