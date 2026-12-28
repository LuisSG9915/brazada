import type { Env } from './env';
import { PHOTO_CONTROL, PHOTO_CONTROL_PREFIX, PHOTO_COPY_STATE_KEY } from '../shared/photo-control';
import type { PhotoCopyState } from '../shared/status';
import { DELETION_MARKER_PREFIX } from './account/pending';
import { findReferencedKeys } from './meals/photo-refs';

const LIVE = 'vivas/';
const TRASH = 'borradas/';
/** Más los 2 días que puede tardar la limpieza en quitar la original, cumple los 30 que promete el aviso de privacidad. */
export const TRASH_RETENTION_MS = 27 * 86_400_000;
/** Fotos por vuelta: cada una son 2 o 3 operaciones y un Worker tiene un tope por ejecución. */
const MAX_OPS = 200;
const PARALLEL = 6;
const DELETE_CHUNK = 1000;
/** Desaparecer de golpe tantas fotos no es uso normal. */
const ALERT_MIN = 10;
const ALERT_SHARE = 0.25;

type CopyEnv = Pick<Env, 'DB' | 'PHOTOS' | 'PHOTOS_COPY'>;
export type PhotoCopyResult = PhotoCopyState & { copied: number; restored: number };

/** Clave sin prefijo → fecha de subida. */
async function listAll(bucket: R2Bucket, prefix = ''): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const o of page.objects) out.set(o.key.slice(prefix.length), new Date(o.uploaded).getTime());
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function copyObject(from: R2Bucket, key: string, to: R2Bucket, toKey: string): Promise<boolean> {
  const obj = await from.get(key);
  if (!obj) return false; // se borró mientras tanto
  await to.put(toKey, await obj.arrayBuffer(), { httpMetadata: obj.httpMetadata });
  return true;
}

async function eachParallel<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += PARALLEL) await Promise.all(items.slice(i, i + PARALLEL).map(fn));
}

const ownerOf = (key: string) => key.replace(/^labels\//, '').split('/')[0]!;

/** Quita las de cuentas eliminadas: tras restaurar la base reaparecen hasta que `reapplyDeletions` las borra. */
async function withoutDeletedAccounts(photos: R2Bucket, keys: string[]): Promise<string[]> {
  const gone = new Set<string>();
  await eachParallel([...new Set(keys.map(ownerOf))], async (id) => {
    if (await photos.head(`${DELETION_MARKER_PREFIX}${id}`)) gone.add(id);
  });
  return keys.filter((k) => !gone.has(ownerOf(k)));
}

/**
 * Copia de seguridad de las fotos en otro almacén privado. Cada vuelta:
 * 1. si hay orden de recuperar, devuelve las que la base usa y faltan;
 * 2. copia las nuevas a `vivas/`;
 * 3. pasa a `borradas/` las que ya no están en el original y elimina las que llevan 27 días ahí.
 * Lanza (después de terminar) si desaparecieron demasiadas de golpe, para que se vea en Estado de la app.
 */
export async function runPhotoCopy(
  env: CopyEnv,
  { now = new Date(), maxOps = MAX_OPS }: { now?: Date; maxOps?: number } = {},
): Promise<PhotoCopyResult | null> {
  const { PHOTOS: photos, PHOTOS_COPY: copy } = env;
  if (!photos || !copy) return null;
  let budget = maxOps;
  const take = (keys: string[]) => {
    const part = keys.slice(0, budget);
    budget -= part.length;
    return part;
  };

  // La copia se lista antes: así todo lo que esté en ella y no en el original de verdad se borró.
  const live = await listAll(copy, LIVE);
  const trash = await listAll(copy, TRASH);
  const source = await listAll(photos);
  for (const k of source.keys())
    if (k.startsWith(DELETION_MARKER_PREFIX) || k.startsWith(PHOTO_CONTROL_PREFIX)) source.delete(k);

  let restored = 0;
  if (await copy.head(PHOTO_CONTROL.restore)) {
    const missing = [...new Set([...live.keys(), ...trash.keys()])].filter((k) => !source.has(k));
    const used = await findReferencedKeys(env.DB, missing);
    const wanted = await withoutDeletedAccounts(
      photos,
      missing.filter((k) => used.has(k)),
    );
    const batch = take(wanted);
    await eachParallel(batch, async (k) => {
      if (!(await copyObject(copy, `${live.has(k) ? LIVE : TRASH}${k}`, photos, k))) return;
      source.set(k, 0);
      restored++;
    });
    if (batch.length === wanted.length) await copy.delete(PHOTO_CONTROL.restore);
  }

  const toCopy = [...source].filter(([k, at]) => !live.has(k) || at > live.get(k)!).map(([k]) => k);
  const copyNow = take(toCopy);
  let copied = 0;
  await eachParallel(copyNow, async (k) => {
    if (await copyObject(photos, k, copy, `${LIVE}${k}`)) copied++;
  });

  const gone = [...live.keys()].filter((k) => !source.has(k));
  const trashNow = take(gone);
  await eachParallel(trashNow, async (k) => {
    if (await copyObject(copy, `${LIVE}${k}`, copy, `${TRASH}${k}`)) await copy.delete(`${LIVE}${k}`);
  });

  const expired = [...trash].filter(
    ([k, at]) => now.getTime() - at >= TRASH_RETENTION_MS || (source.has(k) && live.has(k)),
  );
  for (let i = 0; i < expired.length; i += DELETE_CHUNK)
    await copy.delete(expired.slice(i, i + DELETE_CHUNK).map(([k]) => `${TRASH}${k}`));

  const state: PhotoCopyState = {
    at: now.toISOString(),
    total: source.size,
    pending: toCopy.length - copyNow.length + (gone.length - trashNow.length),
  };
  await copy.put(PHOTO_COPY_STATE_KEY, JSON.stringify(state));
  if (gone.length >= ALERT_MIN && gone.length > live.size * ALERT_SHARE)
    throw new Error(`desaparecieron ${gone.length} de ${live.size} fotos; la copia las guarda 27 días`);
  return { ...state, copied, restored };
}

/** Lo que muestra Estado de la app. */
export async function photoStatus(
  env: Partial<CopyEnv>,
): Promise<{ last: PhotoCopyState | null; cleanup_paused: boolean }> {
  const [state, paused] = await Promise.all([
    env.PHOTOS_COPY?.get(PHOTO_COPY_STATE_KEY),
    env.PHOTOS?.head(PHOTO_CONTROL.pause),
  ]);
  return { last: state ? await state.json<PhotoCopyState>() : null, cleanup_paused: !!paused };
}
