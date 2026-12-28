import { Hono } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv, Env } from '../env';
import { enqueueDeletionStmts, processUserDeletions, recordDeletion } from './pending';
import { REAUTH_MAX_AGE_MS, SESSION_COOKIE, sessionAgeMs } from '../auth/session';

const DeleteBody = z.object({ confirm: z.literal('ELIMINAR') });

/** Tablas con `user_id` en orden hijo → padre. `users` va al final. */
const USER_TABLES = [
  'meal_items',
  'meals',
  'swim_sets',
  'gym_sets',
  'benchmarks',
  'workouts',
  'plans',
  'recipe_items',
  'recipes',
  'water_logs',
  'wellness',
  'cycle_logs',
  'practice_logs',
  'medication_logs',
  'medications',
  'day_status',
  'goals',
  'week_goals',
  'habit_logs',
  'habits',
  'routines',
  'body_metrics',
  'progress_photos',
  'daily_steps',
  'daily_energy',
  'daily_targets',
  'tdee_estimates',
  'ai_runs',
  'suggestions',
  'integrations',
  'portion_calibration',
  'calibration_resets',
  'training_profiles',
  'push_subscriptions',
  'sessions',
  'meal_reminders',
  'reminder_logs',
  'weekly_review_logs',
  'feedback',
  'idempotency_keys',
  'passkeys',
  'webauthn_challenges',
  'profiles',
] as const;

export type DeleteAccountResult = { foods: number; photos: number };

/**
 * Borra todo lo de una cuenta: fotos en R2, alimentos personales, datos de salud,
 * integraciones, sesiones y el usuario. Los alimentos compartidos al catálogo se anonimizan.
 */
export async function deleteAccountData(
  env: Pick<Env, 'DB'> & { PHOTOS?: R2Bucket; FOODS_INDEX?: VectorizeIndex },
  userId: string,
  opts: { record?: boolean } = {},
): Promise<DeleteAccountResult> {
  const user = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first<{ email: string }>();
  if (!user) return { foods: 0, photos: 0 };

  const owned = await env.DB.prepare('SELECT id, label_photo_key FROM foods WHERE owner_user_id = ?')
    .bind(userId)
    .all<{ id: string; label_photo_key: string | null }>();
  const sharedLabels = await env.DB.prepare(
    'SELECT label_photo_key FROM foods WHERE created_by = ? AND owner_user_id IS NULL AND label_photo_key IS NOT NULL',
  )
    .bind(userId)
    .all<{ label_photo_key: string }>();
  const mealPhotos = await env.DB.prepare('SELECT photo_key FROM meals WHERE user_id = ? AND photo_key IS NOT NULL')
    .bind(userId)
    .all<{ photo_key: string }>();

  const ownedFoodIds = owned.results.map((r) => r.id);
  const stmts: D1PreparedStatement[] = [
    ...USER_TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(userId)),
    env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(user.email),
    // Alimentos personales y sus datos derivados (las porciones/embeddings cuelgan del alimento).
    env.DB.prepare('DELETE FROM food_portions WHERE food_id IN (SELECT id FROM foods WHERE owner_user_id = ?)').bind(
      userId,
    ),
    env.DB.prepare('DELETE FROM food_embeddings WHERE food_id IN (SELECT id FROM foods WHERE owner_user_id = ?)').bind(
      userId,
    ),
    env.DB.prepare('DELETE FROM foods WHERE owner_user_id = ?').bind(userId),
    // Aportes compartidos al catálogo: se conservan sin autor ni foto de etiqueta.
    env.DB.prepare(
      'UPDATE foods SET created_by = NULL, label_photo_key = NULL WHERE created_by = ? AND owner_user_id IS NULL',
    ).bind(userId),
    env.DB.prepare('DELETE FROM exercises WHERE owner_user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ];
  // Un solo batch: la cuenta desaparece y lo pendiente en R2/Vectorize queda registrado (no se pierde si luego fallan).
  const keys = [
    ...new Set<string>([
      // La clave llega del teléfono: solo se borra lo que está en la carpeta de esta cuenta.
      ...mealPhotos.results.map((r) => r.photo_key).filter((k) => k.startsWith(`${userId}/`)),
      ...owned.results.map((r) => r.label_photo_key).filter((k): k is string => !!k),
      ...sharedLabels.results.map((r) => r.label_photo_key),
    ]),
  ];
  stmts.push(
    ...enqueueDeletionStmts(env.DB, userId, {
      prefixes: env.PHOTOS ? [`${userId}/`, `labels/${userId}/`] : [],
      keys: env.PHOTOS ? keys : [],
      vectorIds: env.FOODS_INDEX ? ownedFoodIds : [],
    }),
  );
  await env.DB.batch(stmts);
  if (opts.record !== false) await recordDeletion(env.PHOTOS, userId);
  const photos = await processUserDeletions(env, userId);

  return { foods: ownedFoodIds.length, photos };
}

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.post('/delete', async (c) => {
  const body = DeleteBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'confirmacion_invalida' }, 400);
  // Acción irreversible: exige una sesión reciente (si no, la persona confirma de nuevo con un código).
  const sid = getCookie(c, SESSION_COOKIE);
  if (!sid || (await sessionAgeMs(c.env.DB, sid)) > REAUTH_MAX_AGE_MS)
    return c.json({ error: 'reautenticacion_requerida' }, 403);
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
    `UPDATE profiles SET consent_withdrawn_at = COALESCE(health_consent_at, consent_withdrawn_at), health_consent_at = NULL, health_consent_version = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), synced_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE user_id = ?`,
  )
    .bind(c.var.userId)
    .run();
  return c.json({ ok: true });
});
