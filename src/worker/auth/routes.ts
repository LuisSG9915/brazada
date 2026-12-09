import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { newId } from '../../shared/ids';
import { normalizeEmail, requestCode, verifyCode } from './otp';
import { createSession, deleteSession, SESSION_COOKIE, SESSION_TTL_MS } from './session';

const EmailBody = z.object({ email: z.string().transform(normalizeEmail).pipe(z.email()) });
const VerifyBody = EmailBody.extend({ code: z.string().regex(/^\d{6}$/) });

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/request', async (c) => {
  const body = EmailBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'email_invalido' }, 400);
  if (!(await requestCode(c.env, body.data.email))) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  return c.body(null, 204);
});

authRoutes.post('/verify', async (c) => {
  const body = VerifyBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success || !(await verifyCode(c.env, body.data.email, body.data.code))) {
    return c.json({ error: 'codigo_invalido' }, 401);
  }
  const { email } = body.data;
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO users (id, email, created_at) VALUES (?, ?, ?)').bind(newId(), email, now),
    c.env.DB.prepare('INSERT OR IGNORE INTO profiles (user_id, updated_at) SELECT id, ? FROM users WHERE email = ?').bind(now, email),
  ]);
  const user = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  const sid = await createSession(c.env.DB, user!.id, c.req.header('user-agent') ?? null);
  setCookie(c, SESSION_COOKIE, sid, {
    httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_MS / 1000,
  });
  return c.json({ userId: user!.id });
});

authRoutes.post('/logout', async (c) => {
  const sid = getCookie(c, SESSION_COOKIE);
  if (sid) await deleteSession(c.env.DB, sid);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.body(null, 204);
});
