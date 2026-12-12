import { Hono } from 'hono';
import type { AppEnv } from './env';
import { authRoutes } from './auth/routes';
import { requireUser } from './auth/session';
import { isReviewer, reviewRoutes } from './foods/review';
import { foodRoutes } from './foods/routes';
import { exerciseRoutes } from './exercises/routes';
import { syncRoutes } from './sync/routes';
import { mealRoutes } from './meals/routes';
import { recipeRoutes } from './recipes/routes';
import { dayRoutes } from './day/routes';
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
import type { Env } from './env';

const app = new Hono<AppEnv>();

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
app.route('/api/foods/review', reviewRoutes);
app.route('/api/foods', foodRoutes);
app.route('/api/exercises', exerciseRoutes);
app.route('/api/sync', syncRoutes);
app.route('/api/meals', mealRoutes);
app.route('/api/recipes', recipeRoutes);
app.route('/api/day', dayRoutes);
app.route('/api/ingest', ingestRoutes);
app.route('/api/benchmarks', benchmarkRoutes);
app.route('/api/integrations/ingest-token', ingestTokenRoutes);
app.route('/api/integrations/health-sync', healthSyncRoutes);
app.route('/api/progress', progressRoutes);
app.route('/api/wellness', wellnessRoutes);
app.route('/api/workouts', workoutRoutes);
app.route('/api/push', pushRoutes);
app.route('/api/suggestions', suggestionRoutes);
app.route('/api/training-profile', trainingRoutes);

app.get('/api/me', async (c) => {
  const user = await c.env.DB.prepare('SELECT id AS userId, email, tz FROM users WHERE id = ?')
    .bind(c.var.userId).first();
  return user ? c.json({ ...user, is_reviewer: await isReviewer(c.env, c.var.userId) }) : c.json({ error: 'no_autenticado' }, 401);
});

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runMealReminders(env));
    ctx.waitUntil(runWeeklyReview(env).then(() => undefined));
    // Una vez al día (09:00 UTC, de madrugada en México) se recalcula la calibración de porciones.
    const t = new Date(controller.scheduledTime);
    // Los lunes a las 10:00 UTC se estima el TDEE adaptativo de la semana anterior.
    if (t.getUTCDay() === 1 && t.getUTCHours() === 10 && t.getUTCMinutes() < 15) ctx.waitUntil(runWeeklyTdee(env).then(() => undefined));
    if (t.getUTCHours() === 9 && t.getUTCMinutes() < 15) ctx.waitUntil(recalcPortionCalibration(env.DB).then(() => undefined));
  },
};
