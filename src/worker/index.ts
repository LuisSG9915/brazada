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

app.get('/api/me', async (c) => {
  const user = await c.env.DB.prepare('SELECT id AS userId, email, tz FROM users WHERE id = ?')
    .bind(c.var.userId).first();
  return user ? c.json({ ...user, is_reviewer: await isReviewer(c.env, c.var.userId) }) : c.json({ error: 'no_autenticado' }, 401);
});

export default app;
