import { Hono } from 'hono';
import type { AppEnv } from './env';
import { aiRoutes } from './ai/routes';
import { assetLinks, passkeyLoginRoutes, passkeyRoutes } from './auth/passkeys';
import { authRoutes } from './auth/routes';
import { processPendingDeletions } from './account/pending';
import { reapplyDeletions } from './account/restore-guard';
import { uxRoutes, UX_RETENTION_DAYS } from './ux-counters';
import { clientErrorRoutes, CLIENT_ERRORS_RETENTION_DAYS, recordServerError } from './client-errors';
import { runPhotoCopy } from './photo-copy';
import { statusRoutes } from './status';
import { feedbackRoutes, FEEDBACK_RETENTION_DAYS } from './feedback';
import { requireUser } from './auth/session';
import { sessionRoutes } from './auth/sessions-routes';
import { isReviewer, reviewRoutes } from './foods/review';
import { foodRoutes } from './foods/routes';
import { exportRoutes } from './export/routes';
import { accountRoutes } from './account/routes';
import { exerciseRoutes } from './exercises/routes';
import { exerciseVideoRoutes } from './exercises/videos';
import { audioRoutes } from './audio/routes';
import { syncRoutes } from './sync/routes';
import { mealRoutes } from './meals/routes';
import { recipeRoutes } from './recipes/routes';
import { dayRoutes } from './day/routes';
import { progressPhotoRoutes } from './progress-photos/routes';
import { progressRoutes } from './progress/routes';
import { wellnessRoutes } from './wellness/routes';
import { workoutRoutes } from './workouts/routes';
import { pushRoutes, runMealReminders } from './push/routes';
import { suggestionRoutes } from './suggestions/routes';
import { trainingRoutes } from './training/routes';
import { benchmarkRoutes } from './benchmarks/routes';
import { healthSyncRoutes, ingestRoutes, ingestTokenRoutes } from './ingest/routes';
import { runWeeklyReview } from './push/weekly-review';
import { runWeeklyTdee } from './tdee/estimate';
import { recalcPortionCalibration } from './meals/calibration';
import { runR2OrphanGc } from './meals/r2-gc';
import { purgeIdempotencyKeys } from './idempotency';
import { purgeTombstones } from './purge-tombstones';
import { backfillFoodEmbeddings } from './foods/semantic';
import type { Env } from './env';

const app = new Hono<AppEnv>();

app.route('/ex-video', exerciseVideoRoutes);
app.route('/audio', audioRoutes);

// Cabeceras de seguridad y nada de caché para datos de salud (las rutas que quieran caché, como la foto, la fijan antes).
app.use('/api/*', async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('x-frame-options', 'DENY');
  c.header('content-security-policy', "frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  c.header('referrer-policy', 'no-referrer');
  c.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});

// CSRF: un formulario de otro sitio no puede mandar application/json sin preflight.
app.use('/api/*', async (c, next) => {
  if (c.req.method === 'POST' && !(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return c.json({ error: 'se_requiere_json' }, 415);
  }
  await next();
});
app.use('/api/*', requireUser);
app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', authRoutes);
app.route('/api/auth/passkey', passkeyLoginRoutes);
app.route('/api/passkeys', passkeyRoutes);
app.route('/api/sessions', sessionRoutes);
app.route('/api/client-errors', clientErrorRoutes);
app.route('/api/ux', uxRoutes);
app.route('/api/status', statusRoutes);
app.route('/api/feedback', feedbackRoutes);
app.get('/.well-known/assetlinks.json', (c) => c.json(assetLinks(c.env)));
app.route('/api/ai', aiRoutes);
app.route('/api/foods/review', reviewRoutes);
app.route('/api/foods', foodRoutes);
app.route('/api/exercises', exerciseRoutes);
app.route('/api/export', exportRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/sync', syncRoutes);
app.route('/api/meals', mealRoutes);
app.route('/api/recipes', recipeRoutes);
app.route('/api/day', dayRoutes);
app.route('/api/ingest', ingestRoutes);
app.route('/api/benchmarks', benchmarkRoutes);
app.route('/api/integrations/ingest-token', ingestTokenRoutes);
app.route('/api/integrations/health-sync', healthSyncRoutes);
app.route('/api/progress', progressRoutes);
app.route('/api/progress-photos', progressPhotoRoutes);
app.route('/api/wellness', wellnessRoutes);
app.route('/api/workouts', workoutRoutes);
app.route('/api/push', pushRoutes);
app.route('/api/suggestions', suggestionRoutes);
app.route('/api/training-profile', trainingRoutes);

app.onError(async (err, c) => {
  console.error('unhandled worker error', err);
  await recordServerError(c.env.DB, `${c.req.method} ${c.req.path}`, err);
  return c.json({ error: 'error_interno' }, 500);
});

app.get('/api/me', async (c) => {
  const user = await c.env.DB.prepare('SELECT id AS userId, email, tz, tz_updated_at FROM users WHERE id = ?')
    .bind(c.var.userId)
    .first();
  return user
    ? c.json({ ...user, is_reviewer: await isReviewer(c.env, c.var.userId) })
    : c.json({ error: 'no_autenticado' }, 401);
});

/** Zona IANA con región («America/Tijuana»). UTC y desfases fijos se rechazan: los reportan navegadores que ocultan la zona real. */
function isRegionTz(tz: unknown): tz is string {
  if (
    typeof tz !== 'string' ||
    tz.length > 64 ||
    !/^[A-Z][A-Za-z_]+\/[A-Za-z0-9_+\-/]+$/.test(tz) ||
    tz.startsWith('Etc/')
  )
    return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** `claim`: el dispositivo solo fija la zona si nadie la había confirmado. Responde siempre con la vigente. */
app.post('/api/me/tz', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { tz?: unknown; claim?: unknown } | null;
  if (!body || !isRegionTz(body.tz)) return c.json({ error: 'datos_invalidos' }, 400);
  await c.env.DB.prepare(
    `UPDATE users SET tz = ?, tz_updated_at = ? WHERE id = ?${body.claim === true ? ' AND tz_updated_at IS NULL' : ''}`,
  )
    .bind(body.tz, new Date().toISOString(), c.var.userId)
    .run();
  return c.json(await c.env.DB.prepare('SELECT tz FROM users WHERE id = ?').bind(c.var.userId).first<{ tz: string }>());
});

export async function purgeExpiredAuth(db: D1Database, nowIso = new Date().toISOString()) {
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso),
    // Los códigos vencidos cuentan para los límites diarios: se conservan 24 h tras vencer.
    db
      .prepare('DELETE FROM auth_codes WHERE expires_at < ?')
      .bind(new Date(Date.parse(nowIso) - 24 * 3_600_000).toISOString()),
    db
      .prepare('DELETE FROM auth_ip_requests WHERE created_at < ?')
      .bind(new Date(Date.parse(nowIso) - 24 * 3_600_000).toISOString()),
    db
      .prepare('DELETE FROM auth_failures WHERE created_at < ?')
      .bind(new Date(Date.parse(nowIso) - 24 * 3_600_000).toISOString()),
    db.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').bind(nowIso),
    db
      .prepare('DELETE FROM client_errors WHERE at < ?')
      .bind(new Date(Date.parse(nowIso) - CLIENT_ERRORS_RETENTION_DAYS * 86_400_000).toISOString()),
    db
      .prepare('DELETE FROM feedback WHERE created_at < ?')
      .bind(new Date(Date.parse(nowIso) - FEEDBACK_RETENTION_DAYS * 86_400_000).toISOString()),
    db
      .prepare('DELETE FROM ux_counters WHERE week < ?')
      .bind(new Date(Date.parse(nowIso) - UX_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10)),
  ]);
}

function safeWait(db: D1Database, label: string, p: Promise<unknown>): Promise<void> {
  return p
    .then(() => undefined)
    .catch(async (err) => {
      console.error(`cron ${label} error`, err);
      await recordServerError(db, `cron ${label}`, err);
    });
}

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(safeWait(env.DB, 'meal-reminders', runMealReminders(env)));
    ctx.waitUntil(safeWait(env.DB, 'weekly-review', runWeeklyReview(env)));
    // Backfill incremental de embeddings de alimentos (no-op si FOODS_INDEX no está configurado).
    ctx.waitUntil(safeWait(env.DB, 'food-embeddings', backfillFoodEmbeddings(env)));
    ctx.waitUntil(safeWait(env.DB, 'pending-deletions', processPendingDeletions(env)));
    // Una vez al día (09:00 UTC, de madrugada en México) se recalcula la calibración de porciones, se purgan sesiones/códigos expirados y se limpian fotos huérfanas en R2.
    const t = new Date(controller.scheduledTime);
    // Lunes y martes a las 10:00 UTC se estima el TDEE adaptativo de la semana anterior; el martes recoge el domingo marcado como completo el lunes.
    if ((t.getUTCDay() === 1 || t.getUTCDay() === 2) && t.getUTCHours() === 10 && t.getUTCMinutes() < 15) {
      ctx.waitUntil(safeWait(env.DB, 'weekly-tdee', runWeeklyTdee(env)));
    }
    // Cada hora se copian las fotos nuevas al almacén de respaldo.
    if (t.getUTCMinutes() < 15) ctx.waitUntil(safeWait(env.DB, 'photo-copy', runPhotoCopy(env, { now: t })));
    if (t.getUTCHours() === 9 && t.getUTCMinutes() < 15) {
      ctx.waitUntil(safeWait(env.DB, 'portion-calibration', recalcPortionCalibration(env.DB)));
      ctx.waitUntil(safeWait(env.DB, 'purge-expired-auth', purgeExpiredAuth(env.DB, t.toISOString())));
      ctx.waitUntil(safeWait(env.DB, 'r2-orphan-gc', runR2OrphanGc(env, { now: t })));
      ctx.waitUntil(safeWait(env.DB, 'reapply-deletions', reapplyDeletions(env, t)));
      ctx.waitUntil(safeWait(env.DB, 'purge-idempotency', purgeIdempotencyKeys(env.DB, t)));
      ctx.waitUntil(safeWait(env.DB, 'purge-tombstones', purgeTombstones(env.DB, t)));
    }
  },
};
