import { Hono } from 'hono';
import { getCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { recordServerError } from '../client-errors';
import { newId } from '../../shared/ids';
import { normalizeEmail, requestCode, verifyCode } from './otp';
import { checkSignup } from './signup';
import { IP_MAX_VERIFY, ipHash, takeIpSlot } from './ip';
import { deleteSession, SESSION_COOKIE, sessionUser, startSession } from './session';
import { deleteAccountData } from '../account/routes';

const EmailBody = z.object({ email: z.string().transform(normalizeEmail).pipe(z.email()) });
const VerifyBody = EmailBody.extend({ code: z.string().regex(/^\d{6}$/) });

const DeleteBody = VerifyBody.extend({ confirm: z.literal('ELIMINAR') });

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/request', async (c) => {
  const body = EmailBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'email_invalido' }, 400);
  // Tope por IP: sin él, una sola persona podría gastar la cuota de correo con muchas direcciones.
  if (!(await takeIpSlot(c.env.DB, await ipHash(c)))) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  // Misma respuesta exista o no la cuenta (o esté cerrado el registro): no se revela quién usa una app de salud.
  const gate = await checkSignup(c.env, body.data.email);
  if (!gate.ok) return c.body(null, 204);
  let ok: boolean;
  try {
    ok = await requestCode(c.env, body.data.email);
  } catch (e) {
    console.error('otp: no se pudo enviar el correo', e);
    await recordServerError(c.env.DB, 'correo de acceso', e);
    return c.json({ error: 'correo_no_enviado' }, 503);
  }
  if (!ok) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  return c.body(null, 204);
});

authRoutes.post('/verify', async (c) => {
  const ip = await ipHash(c);
  if (!(await takeIpSlot(c.env.DB, `v:${ip}`, IP_MAX_VERIFY))) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  const body = VerifyBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success || !(await verifyCode(c.env, body.data.email, body.data.code, new Date(), ip))) {
    return c.json({ error: 'codigo_invalido' }, 401);
  }
  const { email } = body.data;
  const gate = await checkSignup(c.env, email);
  if (!gate.ok) return c.json({ error: gate.error }, 403);
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO users (id, email, created_at) VALUES (?, ?, ?)').bind(newId(), email, now),
    // updated_at en época: la primera edición del teléfono siempre gana por LWW; synced_at para que se descargue.
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO profiles (user_id, updated_at, synced_at) SELECT id, '1970-01-01T00:00:00.000Z', strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM users WHERE email = ?",
    ).bind(email),
  ]);
  const user = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  await startSession(c, user!.id);
  return c.json({ userId: user!.id });
});

/**
 * Borrar la cuenta sin sesión (página pública /eliminar-cuenta): lo autoriza el código del correo.
 * No pasa por /verify, que crearía la cuenta si no existe. `current`: era la cuenta abierta en este navegador.
 */
authRoutes.post('/delete-account', async (c) => {
  const ip = await ipHash(c);
  if (!(await takeIpSlot(c.env.DB, `v:${ip}`, IP_MAX_VERIFY))) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  const body = DeleteBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'datos_invalidos' }, 400);
  const { email, code } = body.data;
  if (!(await verifyCode(c.env, email, code, new Date(), ip))) return c.json({ error: 'codigo_invalido' }, 401);
  const user = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  if (!user) return c.json({ deleted: false, current: false });
  const sid = getCookie(c, SESSION_COOKIE);
  const current = !!sid && (await sessionUser(c.env.DB, sid)) === user.id;
  await deleteAccountData(c.env, user.id);
  if (current) deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ deleted: true, current });
});

authRoutes.post('/logout', async (c) => {
  const sid = getCookie(c, SESSION_COOKIE);
  if (sid) await deleteSession(c.env.DB, sid);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.body(null, 204);
});
