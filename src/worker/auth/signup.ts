import type { Env } from '../env';
import { isStoreReview } from './otp';

export type SignupCheck = { ok: true } | { ok: false; error: 'registro_cerrado' | 'cupo_lleno' };

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/**
 * Control del registro de cuentas nuevas. Quien ya tiene cuenta siempre puede entrar.
 * `SIGNUP_ALLOWLIST` (correos separados por comas): si existe, solo esos correos pueden crear cuenta.
 * `MAX_USERS` (entero): si existe, no se crean cuentas con ese número de usuarios o más.
 * Sin ninguna de las dos, el registro está abierto.
 */
export async function checkSignup(env: Env, email: string): Promise<SignupCheck> {
  if (await env.DB.prepare('SELECT 1 AS x FROM users WHERE email = ?').bind(email).first()) return { ok: true };
  if (isStoreReview(env, email)) return { ok: true };
  const allow = list(env.SIGNUP_ALLOWLIST);
  if (env.SIGNUP_ALLOWLIST !== undefined && env.SIGNUP_ALLOWLIST.trim() !== '' && !allow.includes(email.toLowerCase()))
    return { ok: false, error: 'registro_cerrado' };
  const max = Number.parseInt(env.MAX_USERS ?? '', 10);
  if (Number.isFinite(max)) {
    const n = (await env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>())?.n ?? 0;
    if (n >= max) return { ok: false, error: 'cupo_lleno' };
  }
  return { ok: true };
}
