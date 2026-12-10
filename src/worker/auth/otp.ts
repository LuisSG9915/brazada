import type { Env } from '../env';

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_REQUESTS = 3;
export const OTP_WINDOW_MS = 15 * 60 * 1000;
export const OTP_MAX_REQUESTS_DAY = 10;
export const OTP_MAX_FAILED_DAY = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function generateCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return n.toString().padStart(6, '0');
}

export async function hashCode(email: string, code: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${email}:${code}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Crea y envía un código. Devuelve false si se excedió el límite de solicitudes. */
export async function requestCode(env: Env, email: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - OTP_WINDOW_MS).toISOString();
  const recent = await env.DB.prepare('SELECT count(*) AS n FROM auth_codes WHERE email = ? AND created_at > ?')
    .bind(email, since).first<{ n: number }>();
  if ((recent?.n ?? 0) >= OTP_MAX_REQUESTS) return false;
  const daily = await env.DB.prepare('SELECT count(*) AS n FROM auth_codes WHERE email = ? AND created_at > ?')
    .bind(email, new Date(now.getTime() - DAY_MS).toISOString()).first<{ n: number }>();
  if ((daily?.n ?? 0) >= OTP_MAX_REQUESTS_DAY) return false;

  const code = generateCode();
  // Primero se envía: si el correo falla no queda un código que cuente para el límite.
  await sendCode(env, email, code);
  await env.DB.prepare('INSERT INTO auth_codes (email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)')
    .bind(email, await hashCode(email, code), new Date(now.getTime() + OTP_TTL_MS).toISOString(), now.toISOString())
    .run();
  return true;
}

async function sendCode(env: Env, email: string, code: string) {
  if (env.DEV_LOG_OTP === '1') {
    console.log(`[otp] ${email} ${code}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: email,
      subject: `Tu código de Brazada: ${code}`,
      text: `Tu código es ${code}. Vence en 10 minutos.`,
    }),
  });
  if (!res.ok) throw new Error(`resend ${res.status}`);
}

/** Verifica el código más reciente vigente; lo consume si coincide. */
export async function verifyCode(env: Env, email: string, code: string, now = new Date()): Promise<boolean> {
  const failed = await env.DB.prepare('SELECT coalesce(sum(attempts), 0) AS n FROM auth_codes WHERE email = ? AND created_at > ?')
    .bind(email, new Date(now.getTime() - DAY_MS).toISOString()).first<{ n: number }>();
  if ((failed?.n ?? 0) >= OTP_MAX_FAILED_DAY) return false;
  const row = await env.DB.prepare(
    'SELECT rowid, code_hash, attempts FROM auth_codes WHERE email = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1',
  ).bind(email, now.toISOString()).first<{ rowid: number; code_hash: string; attempts: number }>();
  if (!row || row.attempts >= OTP_MAX_ATTEMPTS) return false;
  if (row.code_hash !== (await hashCode(email, code))) {
    await env.DB.prepare('UPDATE auth_codes SET attempts = attempts + 1 WHERE rowid = ?').bind(row.rowid).run();
    return false;
  }
  await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(email).run();
  return true;
}
