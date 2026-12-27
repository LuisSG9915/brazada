import type { Env } from '../env';
import { deleteAccountData } from './routes';
import { DELETION_MARKER_PREFIX } from './pending';

/** Tiempo que se conserva un marcador: más que la retención de las copias de D1 (Time Travel: 30 días). */
export const MARKER_RETENTION_MS = 60 * 24 * 3_600_000;
const PAGE = 500;

/**
 * Si se restaura D1 a un punto anterior, las cuentas borradas después de ese punto reaparecen. Cada borrado dejó un
 * marcador en R2 (que no se restaura con D1): aquí se vuelve a borrar toda cuenta que tenga marcador y exista de nuevo.
 */
export async function reapplyDeletions(
  env: Pick<Env, 'DB'> & { PHOTOS?: R2Bucket; FOODS_INDEX?: VectorizeIndex },
  now = new Date(),
): Promise<{ reapplied: number; expired: number }> {
  if (!env.PHOTOS) return { reapplied: 0, expired: 0 };
  let cursor: string | undefined;
  let reapplied = 0;
  let expired = 0;
  for (let pages = 0; pages < 20; pages++) {
    const page = await env.PHOTOS.list({ prefix: DELETION_MARKER_PREFIX, cursor, limit: PAGE });
    const old: string[] = [];
    for (const obj of page.objects) {
      const userId = obj.key.slice(DELETION_MARKER_PREFIX.length);
      if (!userId) continue;
      const exists = await env.DB.prepare('SELECT 1 AS x FROM users WHERE id = ?').bind(userId).first();
      if (exists) {
        console.error('restore-guard: cuenta borrada reapareció, se vuelve a borrar', userId);
        await deleteAccountData(env, userId, { record: false });
        reapplied++;
      }
      const up = obj.uploaded instanceof Date ? obj.uploaded.getTime() : new Date(obj.uploaded).getTime();
      if (Number.isFinite(up) && now.getTime() - up > MARKER_RETENTION_MS) old.push(obj.key);
    }
    if (old.length) {
      await env.PHOTOS.delete(old);
      expired += old.length;
    }
    if (!page.truncated || !page.cursor) break;
    cursor = page.cursor;
  }
  return { reapplied, expired };
}
