import type { Env } from '../env';

export const OTP_TTL_MS = 10 * 60 * 1000;
/** Intentos por código desde una misma IP. */
export const OTP_MAX_ATTEMPTS = 5;
/** Tope por código desde todas las IP: acota las adivinanzas sin que un tercero agote los intentos de la persona. */
export const OTP_MAX_ATTEMPTS_CODE = 15;
export const OTP_MAX_REQUESTS = 3;
export const OTP_WINDOW_MS = 15 * 60 * 1000;
export const OTP_MAX_REQUESTS_DAY = 10;
/** Fallos por día desde una misma IP, y desde todas. */
export const OTP_MAX_FAILED_DAY = 20;
export const OTP_MAX_FAILED_DAY_ALL = 100;
export const RESEND_TIMEOUT_MS = 8000;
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

/** Cuenta de prueba de la tienda: solo si hay correo y código configurados y el correo coincide. */
export function isStoreReview(env: Env, email: string): boolean {
  const e = (env.STORE_REVIEW_EMAIL ?? '').trim().toLowerCase();
  return e !== '' && /^\d{6}$/.test(env.STORE_REVIEW_CODE ?? '') && e === email;
}

/** Crea y envía un código. Devuelve false si se excedió el límite de solicitudes. */
export async function requestCode(env: Env, email: string, now = new Date()): Promise<boolean> {
  if (isStoreReview(env, email)) return true; // el revisor usa el código fijo; no se envía correo
  const nowIso = now.toISOString();
  const windowSince = new Date(now.getTime() - OTP_WINDOW_MS).toISOString();
  const daySince = new Date(now.getTime() - DAY_MS).toISOString();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();

  const code = generateCode();
  const codeHash = await hashCode(email, code);

  // Reserva atómica antes de enviar: evita TOCTOU bajo solicitudes concurrentes.
  const inserted = await env.DB.prepare(
    `INSERT INTO auth_codes (email, code_hash, expires_at, attempts, created_at)
     SELECT ?, ?, ?, 0, ?
     WHERE (SELECT count(*) FROM auth_codes WHERE email = ? AND created_at > ?) < ?
       AND (SELECT count(*) FROM auth_codes WHERE email = ? AND created_at > ?) < ?
     RETURNING rowid`,
  )
    .bind(
      email,
      codeHash,
      expiresAt,
      nowIso,
      email,
      windowSince,
      OTP_MAX_REQUESTS,
      email,
      daySince,
      OTP_MAX_REQUESTS_DAY,
    )
    .first<{ rowid: number }>();
  if (!inserted) return false;

  try {
    await sendCode(env, email, code);
  } catch (err) {
    // Si falla el envío no dejamos un código huérfano que consuma cuota.
    await env.DB.prepare('DELETE FROM auth_codes WHERE rowid = ?').bind(inserted.rowid).run();
    throw err;
  }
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
      subject: `Tu código de Tali Fitness: ${code}`,
      text: `Tu código es ${code}. Vence en 10 minutos.`,
    }),
    signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`resend ${res.status}`);
}

/** Verifica el código más reciente vigente; lo consume atómicamente si coincide. `ip`: huella de quien lo intenta. */
export async function verifyCode(
  env: Env,
  email: string,
  code: string,
  now = new Date(),
  ip = 'sin-ip',
): Promise<boolean> {
  const nowIso = now.toISOString();
  const daySince = new Date(now.getTime() - DAY_MS).toISOString();
  const failed = await env.DB.prepare(
    'SELECT coalesce(sum(attempts), 0) AS n FROM auth_codes WHERE email = ? AND created_at > ?',
  )
    .bind(email, daySince)
    .first<{ n: number }>();
  if ((failed?.n ?? 0) >= OTP_MAX_FAILED_DAY_ALL) return false;

  const review = isStoreReview(env, email);
  const latest = review
    ? null
    : await env.DB.prepare(
        'SELECT code_hash FROM auth_codes WHERE email = ? AND expires_at > ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
      )
        .bind(email, nowIso)
        .first<{ code_hash: string }>();
  if (!review && !latest) return false;
  // Se aparta el intento antes de comparar: varias peticiones a la vez no pasan del tope.
  const key = await hashCode(email, `ip:${ip}`);
  const codeKey = latest?.code_hash ?? 'store-review';
  const slot = await env.DB.prepare(
    `INSERT INTO auth_failures (key, code_key, created_at)
     SELECT ?1, ?2, ?3
      WHERE (SELECT count(*) FROM auth_failures WHERE key = ?1 AND created_at > ?4) < ?5
        AND (SELECT count(*) FROM auth_failures WHERE key = ?1 AND code_key = ?2 AND created_at > ?4) < ?6
     RETURNING rowid`,
  )
    .bind(key, codeKey, nowIso, daySince, OTP_MAX_FAILED_DAY, review ? OTP_MAX_FAILED_DAY : OTP_MAX_ATTEMPTS)
    .first();
  if (!slot) return false;
  const forgive = () => env.DB.prepare('DELETE FROM auth_failures WHERE key = ?').bind(key).run();

  if (review) {
    if (code === env.STORE_REVIEW_CODE) {
      await forgive();
      return true;
    }
    // Cada fallo cuenta contra el límite diario, igual que con códigos normales.
    await env.DB.prepare(
      "INSERT INTO auth_codes (email, code_hash, expires_at, attempts, created_at) VALUES (?, 'store-review', ?, 1, ?)",
    )
      .bind(email, nowIso, nowIso)
      .run();
    return false;
  }

  const expectedHash = await hashCode(email, code);
  const claimed = await env.DB.prepare(
    `UPDATE auth_codes
        SET attempts = attempts + 1
      WHERE rowid = (
        SELECT rowid FROM auth_codes
         WHERE email = ? AND expires_at > ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT 1
      )
        AND attempts < ?
     RETURNING rowid, code_hash`,
  )
    .bind(email, nowIso, OTP_MAX_ATTEMPTS_CODE)
    .first<{ rowid: number; code_hash: string }>();
  if (!claimed || claimed.code_hash !== expectedHash) return false;

  const consumed = await env.DB.prepare('DELETE FROM auth_codes WHERE rowid = ? AND code_hash = ? RETURNING rowid')
    .bind(claimed.rowid, expectedHash)
    .first<{ rowid: number }>();
  if (!consumed) return false;

  await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(email).run();
  await forgive();
  return true;
}
