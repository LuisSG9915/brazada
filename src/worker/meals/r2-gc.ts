import type { Env } from '../env';
import { DELETION_MARKER_PREFIX } from '../account/pending';
import { pastGrace } from './photo-grace';

export const R2_GC_DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const R2_GC_DEFAULT_LIST_LIMIT = 500;
export const R2_GC_DEFAULT_MAX_PAGES = 20;
const D1_IN_CHUNK_SIZE = 80;
const R2_DELETE_CHUNK_SIZE = 100;

export type R2GcOptions = {
  now?: Date;
  maxAgeMs?: number;
  listLimit?: number;
  maxPages?: number;
};

export type R2GcResult = {
  scanned: number;
  deleted: number;
  skipped: number;
  truncated: boolean;
};

async function findReferencedKeys(db: D1Database, keys: string[]): Promise<Set<string>> {
  const referenced = new Set<string>();
  for (let i = 0; i < keys.length; i += D1_IN_CHUNK_SIZE) {
    const chunk = keys.slice(i, i + D1_IN_CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const stmts = [
      db
        .prepare(`SELECT photo_key AS key FROM meals WHERE deleted_at IS NULL AND photo_key IN (${placeholders})`)
        .bind(...chunk),
    ];
    const progressKeys = chunk.filter((k) => k.includes('/progress/'));
    if (progressKeys.length > 0) {
      stmts.push(
        db
          .prepare(
            `SELECT photo_key AS key FROM progress_photos WHERE photo_key IN (${progressKeys.map(() => '?').join(', ')})`,
          )
          .bind(...progressKeys),
      );
    }
    const labelKeys = chunk.filter((k) => k.startsWith('labels/'));
    if (labelKeys.length > 0) {
      const labelPlaceholders = labelKeys.map(() => '?').join(', ');
      stmts.push(
        db
          .prepare(`SELECT label_photo_key AS key FROM foods WHERE label_photo_key IN (${labelPlaceholders})`)
          .bind(...labelKeys),
      );
    }
    const results = await db.batch<{ key: string }>(stmts);
    for (const res of results) {
      for (const row of res.results) {
        if (row.key) referenced.add(row.key);
      }
    }
  }
  return referenced;
}

/**
 * Elimina objetos huérfanos en `env.PHOTOS` con más de 24 h de antigüedad
 * que no estén referenciados por `meals.photo_key` (ni `foods.label_photo_key` ni `progress_photos.photo_key`) en D1.
 * No-op seguro si el binding `PHOTOS` no está configurado.
 */
export async function runR2OrphanGc(
  env: Pick<Env, 'DB'> & { PHOTOS?: R2Bucket },
  opts: R2GcOptions = {},
): Promise<R2GcResult> {
  if (!env.PHOTOS) {
    return { scanned: 0, deleted: 0, skipped: 0, truncated: false };
  }

  const nowMs = (opts.now ?? new Date()).getTime();
  const maxAgeMs = opts.maxAgeMs ?? R2_GC_DEFAULT_MAX_AGE_MS;
  const listLimit = Math.max(1, Math.min(1000, opts.listLimit ?? R2_GC_DEFAULT_LIST_LIMIT));
  const maxPages = Math.max(1, opts.maxPages ?? R2_GC_DEFAULT_MAX_PAGES);

  let cursor: string | undefined;
  let pages = 0;
  let scanned = 0;
  let deleted = 0;
  let skipped = 0;
  let truncated = false;

  while (pages < maxPages) {
    const page = await env.PHOTOS.list({ cursor, limit: listLimit });
    pages++;
    scanned += page.objects.length;

    const uploadedAt = new Map<string, number>();
    const candidates: string[] = [];
    for (const obj of page.objects) {
      // Marcadores de cuentas borradas (ver account/restore-guard.ts): no son fotos y no están en D1.
      if (obj.key.startsWith(DELETION_MARKER_PREFIX)) {
        skipped++;
        continue;
      }
      const uploadedMs = obj.uploaded instanceof Date ? obj.uploaded.getTime() : new Date(obj.uploaded).getTime();
      if (!Number.isFinite(uploadedMs) || nowMs - uploadedMs < maxAgeMs) {
        skipped++;
        continue;
      }
      candidates.push(obj.key);
      uploadedAt.set(obj.key, uploadedMs);
    }

    if (candidates.length > 0) {
      const referenced = await findReferencedKeys(env.DB, candidates);
      const orphans = await pastGrace(
        env.DB,
        candidates.filter((key) => !referenced.has(key)),
        uploadedAt,
        nowMs,
      );
      skipped += candidates.length - orphans.length;

      for (let i = 0; i < orphans.length; i += R2_DELETE_CHUNK_SIZE) {
        const batch = orphans.slice(i, i + R2_DELETE_CHUNK_SIZE);
        await env.PHOTOS.delete(batch);
        deleted += batch.length;
      }
    }

    if (!page.truncated || !page.cursor) {
      truncated = false;
      break;
    }
    cursor = page.cursor;
    truncated = true;
  }

  return { scanned, deleted, skipped, truncated };
}
