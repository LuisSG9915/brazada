import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { addDays, isLocalDate, localDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { MAX_PROGRESS_PHOTOS, PHOTO_MAX_CHARS, POSES, type ProgressPhoto } from '../../shared/progress-photos';
import { enqueueDeletionStmts, processUserDeletions } from '../account/pending';
import { CONSENT_REQUIRED, hasHealthConsent } from '../consent';
import { scoped } from '../db/scoped';
import { decodeDataUrl } from '../meals/parse';

/** Fotos del cuerpo: nunca se mandan a la IA ni al Coach, y solo las sirve esta ruta a su dueño. */
export const progressPhotoRoutes = new Hono<AppEnv>();

const Upload = z.object({
  local_date: z.string().refine(isLocalDate),
  pose: z.enum(POSES),
  image: z.string().max(PHOTO_MAX_CHARS).regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/),
});

/** Los bytes son de verdad la imagen que dicen ser. */
function matchesType(b: Uint8Array, type: string): boolean {
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const txt = (from: number) => String.fromCharCode(...b.slice(from, from + 4));
  return txt(0) === 'RIFF' && txt(8) === 'WEBP';
}

const work = (keys: string[]) => ({ prefixes: [], keys, vectorIds: [] });

progressPhotoRoutes.get('/', async (c) => {
  const q = scoped(c.env.DB, c.var.userId);
  const [user, photos] = await Promise.all([
    q.first<{ photos_consent_at: string | null }>('SELECT photos_consent_at FROM users WHERE id = :uid'),
    q.all<Omit<ProgressPhoto, 'ext'> & { photo_key: string }>('SELECT id, local_date, pose, photo_key FROM progress_photos WHERE user_id = :uid ORDER BY local_date, pose'),
  ]);
  return c.json({
    consent: !!user?.photos_consent_at,
    photos: photos.map(({ photo_key, ...p }) => ({ ...p, ext: photo_key.slice(photo_key.lastIndexOf('.') + 1) })),
  });
});

progressPhotoRoutes.post('/consent', async (c) => {
  if (!(await hasHealthConsent(c.env.DB, c.var.userId))) return c.json({ error: CONSENT_REQUIRED }, 403);
  await scoped(c.env.DB, c.var.userId).run('UPDATE users SET photos_consent_at = ? WHERE id = :uid', new Date().toISOString());
  return c.json({ ok: true });
});

progressPhotoRoutes.post('/', async (c) => {
  const body = Upload.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const uid = c.var.userId, q = scoped(c.env.DB, uid);
  const { local_date, pose, image } = body.data;
  const [user, health] = await Promise.all([
    q.first<{ tz: string; photos_consent_at: string | null }>('SELECT tz, photos_consent_at FROM users WHERE id = :uid'),
    hasHealthConsent(c.env.DB, uid),
  ]);
  if (!health || !user?.photos_consent_at) return c.json({ error: CONSENT_REQUIRED }, 403);
  // Un día de margen: el teléfono puede ir en otra zona horaria que la guardada.
  if (local_date > addDays(localDate(new Date().toISOString(), user.tz), 1)) return c.json({ error: 'fecha_invalida' }, 400);
  const { bytes, contentType, ext } = decodeDataUrl(image);
  if (!matchesType(bytes, contentType)) return c.json({ error: 'imagen_invalida' }, 400);

  const [prev, count] = await Promise.all([
    q.first<{ id: string; photo_key: string }>('SELECT id, photo_key FROM progress_photos WHERE user_id = :uid AND local_date = ? AND pose = ?', local_date, pose),
    q.first<{ n: number }>('SELECT count(*) n FROM progress_photos WHERE user_id = :uid'),
  ]);
  if (!prev && (count?.n ?? 0) >= MAX_PROGRESS_PHOTOS) return c.json({ error: 'demasiadas_fotos' }, 409);

  const id = newId(), key = `${uid}/progress/${id}.${ext}`;
  await c.env.PHOTOS.put(key, bytes, { httpMetadata: { contentType } });
  // El permiso se vuelve a mirar al insertar: pudo retirarse, o borrarse la cuenta, mientras subía la imagen.
  const insert = q.stmt(
    `INSERT INTO progress_photos (id, user_id, local_date, pose, photo_key, created_at)
     SELECT ?, id, ?, ?, ?, ? FROM users WHERE id = :uid AND photos_consent_at IS NOT NULL
     ON CONFLICT (user_id, local_date, pose) DO UPDATE SET id = excluded.id, photo_key = excluded.photo_key, created_at = excluded.created_at`,
    id, local_date, pose, key, new Date().toISOString());
  try {
    const [res] = await c.env.DB.batch([insert, ...(prev ? enqueueDeletionStmts(c.env.DB, uid, work([prev.photo_key])) : [])]);
    if (!res!.meta.changes) {
      await c.env.PHOTOS.delete(key);
      return c.json({ error: CONSENT_REQUIRED }, 403);
    }
  } catch (err) {
    await c.env.PHOTOS.delete(key).catch(() => undefined);
    throw err;
  }
  if (prev) c.executionCtx.waitUntil(processUserDeletions(c.env, uid));
  return c.json({ id, local_date, pose, ext } satisfies ProgressPhoto, 201);
});

progressPhotoRoutes.get('/:id/image', async (c) => {
  const row = await scoped(c.env.DB, c.var.userId).first<{ photo_key: string }>('SELECT photo_key FROM progress_photos WHERE user_id = :uid AND id = ?', c.req.param('id'));
  const obj = row && (await c.env.PHOTOS.get(row.photo_key));
  if (!obj) return c.json({ error: 'no_encontrado' }, 404);
  // Sin caché: en un teléfono compartido no debe quedar copia al cerrar sesión.
  return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType ?? 'image/webp', 'cache-control': 'private, no-store' } });
});

progressPhotoRoutes.delete('/:id', async (c) => {
  const uid = c.var.userId, q = scoped(c.env.DB, uid);
  const row = await q.first<{ photo_key: string }>('SELECT photo_key FROM progress_photos WHERE user_id = :uid AND id = ?', c.req.param('id'));
  if (!row) return c.json({ error: 'no_encontrado' }, 404);
  await c.env.DB.batch([
    q.stmt('DELETE FROM progress_photos WHERE user_id = :uid AND id = ?', c.req.param('id')),
    ...enqueueDeletionStmts(c.env.DB, uid, work([row.photo_key])),
  ]);
  await processUserDeletions(c.env, uid);
  return c.json({ ok: true });
});

/** Borra todas y retira el permiso. Si R2 falla, el cron reintenta lo pendiente. */
progressPhotoRoutes.delete('/', async (c) => {
  const uid = c.var.userId, q = scoped(c.env.DB, uid);
  // Primero el permiso: desde aquí ya no entra ninguna foto. Se borra por clave y no por prefijo, para que un
  // reintento tardío no se lleve fotos nuevas si la persona vuelve a dar permiso.
  await q.run('UPDATE users SET photos_consent_at = NULL WHERE id = :uid');
  const rows = await q.all<{ photo_key: string }>('SELECT photo_key FROM progress_photos WHERE user_id = :uid');
  await c.env.DB.batch([
    q.stmt('DELETE FROM progress_photos WHERE user_id = :uid'),
    ...enqueueDeletionStmts(c.env.DB, uid, work(rows.map((r) => r.photo_key))),
  ]);
  await processUserDeletions(c.env, uid);
  return c.json({ ok: true });
});
