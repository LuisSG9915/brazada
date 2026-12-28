import type { Env } from '../env';
import { DELETION_MARKER_PREFIX } from '../account/pending';
import { PHOTO_CONTROL, PHOTO_CONTROL_PREFIX } from '../../shared/photo-control';
import { findDeletedMealKeys, findReferencedKeys } from './photo-refs';
import { pastGrace } from './photo-grace';

export const R2_GC_DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const R2_GC_DEFAULT_LIST_LIMIT = 500;
export const R2_GC_DEFAULT_MAX_PAGES = 20;
const R2_DELETE_CHUNK_SIZE = 100;
/** Freno: tantas fotos sin ningún registro apuntan a una base restaurada o dañada, no a uso normal. */
const BRAKE_MIN = 10;
const BRAKE_SHARE = 0.25;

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

/**
 * Elimina objetos huérfanos en `env.PHOTOS` con más de 24 h de antigüedad
 * que no estén referenciados por `meals.photo_key` (ni `foods.label_photo_key` ni `progress_photos.photo_key`) en D1.
 * No-op seguro si el binding `PHOTOS` no está configurado o si la limpieza está en pausa.
 * Si demasiadas fotos perdieron su registro, borra solo las de comidas que la persona eliminó y lanza.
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

  if (await env.PHOTOS.head(PHOTO_CONTROL.pause)) return { scanned: 0, deleted: 0, skipped: 0, truncated: false };

  let cursor: string | undefined;
  let pages = 0;
  let scanned = 0;
  let deleted = 0;
  let skipped = 0;
  let truncated = false;
  let aged = 0;
  const orphans: string[] = [];

  while (pages < maxPages) {
    const page = await env.PHOTOS.list({ cursor, limit: listLimit });
    pages++;
    scanned += page.objects.length;

    const uploadedAt = new Map<string, number>();
    const candidates: string[] = [];
    for (const obj of page.objects) {
      // Marcadores de cuentas borradas (ver account/restore-guard.ts) y órdenes: no son fotos y no están en D1.
      if (obj.key.startsWith(DELETION_MARKER_PREFIX) || obj.key.startsWith(PHOTO_CONTROL_PREFIX)) {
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
      const ready = await pastGrace(
        env.DB,
        candidates.filter((key) => !referenced.has(key)),
        uploadedAt,
        nowMs,
      );
      aged += candidates.length;
      skipped += candidates.length - ready.length;
      orphans.push(...ready);
    }

    if (!page.truncated || !page.cursor) {
      truncated = false;
      break;
    }
    cursor = page.cursor;
    truncated = true;
  }

  const removed = await findDeletedMealKeys(env.DB, orphans);
  const unknown = orphans.length - removed.size;
  let stop: string | null = null;
  if (unknown > 0 && !(await env.DB.prepare('SELECT 1 AS x FROM users LIMIT 1').first()))
    stop = `no hay cuentas en la base y hay ${unknown} fotos`;
  else if (unknown >= BRAKE_MIN && unknown > aged * BRAKE_SHARE)
    stop = `${unknown} de ${aged} fotos no tienen registro`;
  if (stop && (await env.PHOTOS.head(PHOTO_CONTROL.force))) stop = null;

  const toDelete = stop ? [...removed] : orphans;
  for (let i = 0; i < toDelete.length; i += R2_DELETE_CHUNK_SIZE) {
    const batch = toDelete.slice(i, i + R2_DELETE_CHUNK_SIZE);
    await env.PHOTOS.delete(batch);
    deleted += batch.length;
  }
  if (stop) throw new Error(`limpieza de fotos detenida: ${stop} (docs/respaldos.md)`);
  await env.PHOTOS.delete(PHOTO_CONTROL.force);

  return { scanned, deleted, skipped, truncated };
}
