import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv, Env } from '../env';
import { SESSION_COOKIE } from '../auth/session';

const DeleteBody = z.object({ confirm: z.literal('ELIMINAR') });

/** Tablas con `user_id` en orden hijo → padre. `users` va al final. */
const USER_TABLES = [
  'meal_items', 'meals', 'swim_sets', 'gym_sets', 'benchmarks', 'workouts', 'plans',
  'recipe_items', 'recipes', 'water_logs', 'wellness', 'cycle_logs', 'practice_logs', 'body_metrics',
  'daily_steps', 'daily_targets', 'tdee_estimates', 'ai_runs', 'suggestions',
  'integrations', 'portion_calibration', 'training_profiles', 'push_subscriptions',
  'sessions', 'meal_reminders', 'reminder_logs', 'weekly_review_logs',
  'idempotency_keys', 'passkeys', 'webauthn_challenges', 'profiles',
] as const;

const R2_DELETE_CHUNK = 100;

export type DeleteAccountResult = { foods: number; photos: number };

async function deletePrefix(bucket: R2Bucket, prefix: string): Promise<number> {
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

/**
 * Borra todo lo de una cuenta: fotos en R2, alimentos personales, datos de salud,
 * integraciones, sesiones y el usuario. Los alimentos compartidos al catálogo se anonimizan.
 */
export async function deleteAccountData(
  env: Pick<Env, 'DB'> & { PHOTOS?: R2Bucket; FOODS_INDEX?: VectorizeIndex },
  userId: string,
): Promise<DeleteAccountResult> {
  const user = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first<{ email: string }>();
  if (!user) return { foods: 0, photos: 0 };

  const owned = await env.DB.prepare('SELECT id, label_photo_key FROM foods WHERE owner_user_id = ?')
    .bind(userId).all<{ id: string; label_photo_key: string | null }>();
  const sharedLabels = await env.DB.prepare(
    'SELECT label_photo_key FROM foods WHERE created_by = ? AND owner_user_id IS NULL AND label_photo_key IS NOT NULL',
  ).bind(userId).all<{ label_photo_key: string }>();
  const mealPhotos = await env.DB.prepare('SELECT photo_key FROM meals WHERE user_id = ? AND photo_key IS NOT NULL')
    .bind(userId).all<{ photo_key: string }>();

  let photos = 0;
  if (env.PHOTOS) {
    photos += await deletePrefix(env.PHOTOS, `${userId}/`);
    photos += await deletePrefix(env.PHOTOS, `labels/${userId}/`);
    // Por si quedara alguna clave con otro prefijo.
    const extra = new Set<string>([
      ...mealPhotos.results.map((r) => r.photo_key),
      ...owned.results.map((r) => r.label_photo_key).filter((k): k is string => !!k),
      ...sharedLabels.results.map((r) => r.label_photo_key),
    ]);
    const all = [...extra];
    for (let i = 0; i < all.length; i += R2_DELETE_CHUNK) {
      await env.PHOTOS.delete(all.slice(i, i + R2_DELETE_CHUNK));
    }
  }

  const ownedFoodIds = owned.results.map((r) => r.id);
  const stmts: D1PreparedStatement[] = [
    ...USER_TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(userId)),
    env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(user.email),
    // Alimentos personales y sus datos derivados (las porciones/embeddings cuelgan del alimento).
    env.DB.prepare('DELETE FROM food_portions WHERE food_id IN (SELECT id FROM foods WHERE owner_user_id = ?)').bind(userId),
    env.DB.prepare('DELETE FROM food_embeddings WHERE food_id IN (SELECT id FROM foods WHERE owner_user_id = ?)').bind(userId),
    env.DB.prepare('DELETE FROM foods WHERE owner_user_id = ?').bind(userId),
    // Aportes compartidos al catálogo: se conservan sin autor ni foto de etiqueta.
    env.DB.prepare(
      'UPDATE foods SET created_by = NULL, label_photo_key = NULL WHERE created_by = ? AND owner_user_id IS NULL',
    ).bind(userId),
    env.DB.prepare('DELETE FROM exercises WHERE owner_user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ];
  await env.DB.batch(stmts);

  if (env.FOODS_INDEX && ownedFoodIds.length > 0) {
    try {
      await env.FOODS_INDEX.deleteByIds(ownedFoodIds);
    } catch (err) {
      console.error('account delete: no se pudieron borrar embeddings', err);
    }
  }

  return { foods: ownedFoodIds.length, photos };
}

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.post('/delete', async (c) => {
  const body = DeleteBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'confirmacion_invalida' }, 400);
  try {
    await deleteAccountData(c.env, c.var.userId);
  } catch (err) {
    console.error('account delete failed', err);
    return c.json({ error: 'no_se_pudo_eliminar' }, 500);
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.body(null, 204);
});

/** Retirar el consentimiento de datos de salud: el servidor deja de aceptar datos sensibles y el Coach, hasta que se acepte de nuevo. */
accountRoutes.post('/consent/withdraw', async (c) => {
  await c.env.DB.prepare(
    `UPDATE profiles SET health_consent_at = NULL, health_consent_version = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), synced_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE user_id = ?`,
  ).bind(c.var.userId).run();
  return c.json({ ok: true });
});
