import { Hono } from 'hono';
import type { AppEnv } from './env';
import { authRoutes } from './auth/routes';
import { requireUser } from './auth/session';
import { foodRoutes } from './foods/routes';

const app = new Hono<AppEnv>();

app.use('/api/*', requireUser);
app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', authRoutes);
app.route('/api/foods', foodRoutes);

app.get('/api/me', async (c) => {
  const user = await c.env.DB.prepare('SELECT id AS userId, email, tz FROM users WHERE id = ?')
    .bind(c.var.userId).first();
  return user ? c.json(user) : c.json({ error: 'no_autenticado' }, 401);
});

export default app;
