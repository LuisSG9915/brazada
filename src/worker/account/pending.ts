import type { Env } from '../env';

export const R2_DELETE_CHUNK = 100;

/** Objetos vacíos `deletions/<user_id>` en R2: sobreviven a un restore de D1 y permiten volver a borrar las cuentas eliminadas. */
export const DELETION_MARKER_PREFIX = 'deletions/';

export async function recordDeletion(bucket: R2Bucket | undefined, userId: string): Promise<void> {
  if (!bucket) return;
  try {
    await bucket.put(`${DELETION_MARKER_PREFIX}${userId}`, '');
  } catch (err) {
    console.error('account delete: no se pudo guardar el marcador de borrado', err);
  }
}
const VECTORIZE_CHUNK = 1000;
const MAX_ATTEMPTS = 10;
const BATCH_PER_RUN = 50;

type Kind = 'r2_prefix' | 'r2_keys' | 'vectorize_ids';
export interface PendingRow {
  id: string;
  user_id: string;
  kind: Kind;
  payload: string;
  attempts: number;
}
type PendingEnv = Pick<Env, 'DB'> & { PHOTOS?: R2Bucket; FOODS_INDEX?: VectorizeIndex };

export async function deletePrefix(bucket: R2Bucket, prefix: string): Promise<number> {
  let cursor: string | undefined;
  let deleted = 0;
  for (;;) {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    const keys = page.objects.map((o) => o.key);
    for (let i = 0; i < keys.length; i += R2_DELETE_CHUNK) {
      const chunk = keys.slice(i, i + R2_DELETE_CHUNK);
      await bucket.delete(chunk);
      deleted += chunk.length;
    }
    if (!page.truncated || !page.cursor) return deleted;
    cursor = page.cursor;
  }
}

/** INSERTs de lo que hay que borrar fuera de D1; van en el mismo batch que el borrado de la cuenta. */
export function enqueueDeletionStmts(
  db: D1Database,
  userId: string,
  work: { prefixes: string[]; keys: string[]; vectorIds: string[] },
  now = new Date(),
): D1PreparedStatement[] {
  const iso = now.toISOString();
  const ins = (kind: Kind, payload: unknown) =>
    db
      .prepare(
        'INSERT INTO pending_deletions (id, user_id, kind, payload, attempts, next_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
      )
      .bind(crypto.randomUUID(), userId, kind, JSON.stringify(payload), iso, iso);
  const out: D1PreparedStatement[] = work.prefixes.map((p) => ins('r2_prefix', p));
  for (let i = 0; i < work.keys.length; i += R2_DELETE_CHUNK)
    out.push(ins('r2_keys', work.keys.slice(i, i + R2_DELETE_CHUNK)));
  for (let i = 0; i < work.vectorIds.length; i += VECTORIZE_CHUNK)
    out.push(ins('vectorize_ids', work.vectorIds.slice(i, i + VECTORIZE_CHUNK)));
  return out;
}

/** Ejecuta una tarea; devuelve cuántos objetos de R2 se borraron. Lanza si falla. */
async function run(env: PendingEnv, row: PendingRow): Promise<number> {
  const payload = JSON.parse(row.payload) as unknown;
  if (row.kind === 'r2_prefix') return env.PHOTOS ? deletePrefix(env.PHOTOS, String(payload)) : 0;
  if (row.kind === 'r2_keys') {
    const keys = payload as string[];
    if (env.PHOTOS && keys.length) await env.PHOTOS.delete(keys);
    return keys.length;
  }
  const ids = payload as string[];
  if (env.FOODS_INDEX && ids.length) await env.FOODS_INDEX.deleteByIds(ids);
  return 0;
}

/** Procesa filas; las que fallan suman un intento y se reprograman con espera exponencial (máx. 10). */
async function processRows(env: PendingEnv, rows: PendingRow[], now: Date): Promise<number> {
  let r2 = 0;
  for (const row of rows) {
    try {
      r2 += await run(env, row);
      await env.DB.prepare('DELETE FROM pending_deletions WHERE id = ?').bind(row.id).run();
    } catch (err) {
      const attempts = row.attempts + 1;
      if (attempts >= MAX_ATTEMPTS)
        console.error('pending deletion: sin más reintentos, revisar a mano', row.id, row.kind, err);
      const next = new Date(now.getTime() + Math.min(2 ** attempts * 15 * 60_000, 24 * 3_600_000)).toISOString();
      await env.DB.prepare('UPDATE pending_deletions SET attempts = ?, next_at = ? WHERE id = ?')
        .bind(attempts, attempts >= MAX_ATTEMPTS ? '9999-12-31T00:00:00.000Z' : next, row.id)
        .run()
        .catch(() => undefined);
    }
  }
  return r2;
}

/** Intento inmediato (en la misma petición) de lo pendiente de una cuenta. Nunca lanza. */
export async function processUserDeletions(env: PendingEnv, userId: string, now = new Date()): Promise<number> {
  try {
    const { results } = await env.DB.prepare(
      'SELECT id, user_id, kind, payload, attempts FROM pending_deletions WHERE user_id = ?',
    )
      .bind(userId)
      .all<PendingRow>();
    return await processRows(env, results, now);
  } catch (err) {
    console.error('pending deletion: intento inmediato falló', err);
    return 0;
  }
}

/** Cron: reintenta lo vencido (tareas que se dieron por perdidas tras 10 intentos quedan con next_at lejano). */
export async function processPendingDeletions(env: PendingEnv, now = new Date()): Promise<void> {
  const { results } = await env.DB.prepare(
    'SELECT id, user_id, kind, payload, attempts FROM pending_deletions WHERE next_at <= ? ORDER BY next_at LIMIT ?',
  )
    .bind(now.toISOString(), BATCH_PER_RUN)
    .all<PendingRow>();
  await processRows(env, results, now);
}
