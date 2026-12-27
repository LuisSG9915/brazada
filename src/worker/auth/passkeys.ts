import { Hono, type Context } from 'hono';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL, isoUint8Array } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import type { AppEnv, Env } from '../env';
import { newId } from '../../shared/ids';
import { checkSignup } from './signup';
import { getCookie } from 'hono/cookie';
import { REAUTH_MAX_AGE_MS, SESSION_COOKIE, sessionAgeMs, startSession } from './session';
import { ipHash } from './ip';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_PASSKEYS = 10;

/** Huellas SHA-256 en hex con ':' (como las muestra keytool), separadas por comas. */
const certHashes = (env: Env) =>
  (env.ANDROID_CERT_SHA256 ?? '')
    .split(',')
    .map((h) => h.trim().toUpperCase())
    .filter((h) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(h));

/** El WebView de Android firma con `android:apk-key-hash:` en vez del origen web. */
export function expectedOrigins(env: Env): string[] {
  const apk = certHashes(env).map(
    (h) => `android:apk-key-hash:${isoBase64URL.fromBuffer(new Uint8Array(h.split(':').map((b) => parseInt(b, 16))))}`,
  );
  return [env.WEBAUTHN_ORIGIN, ...apk];
}

export function assetLinks(env: Env) {
  const fingerprints = certHashes(env);
  return fingerprints.length
    ? [
        {
          relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
          target: { namespace: 'android_app', package_name: 'app.brazada', sha256_cert_fingerprints: fingerprints },
        },
      ]
    : [];
}

/** Tope de retos de login vivos a la vez: /options es público y sin él se podría inflar la tabla. */
export const MAX_PENDING_LOGIN_CHALLENGES = 500;
/** Tope de retos de login vivos por IP. */
export const MAX_PENDING_LOGIN_CHALLENGES_PER_IP = 20;
/** Registrar una passkey deja acceso persistente: exige una sesión iniciada hace poco (reautenticación). */
export { REAUTH_MAX_AGE_MS };

async function newChallenge(
  db: D1Database,
  kind: 'register' | 'login',
  userId: string | null,
  challenge: string,
  ip: string | null = null,
) {
  const id = newId();
  await db.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?').bind(new Date().toISOString()).run();
  await db
    .prepare(
      'INSERT INTO webauthn_challenges (id, user_id, kind, challenge, expires_at, ip_hash) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(id, userId, kind, challenge, new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(), ip)
    .run();
  return id;
}

/** Un solo uso: se borra al leerlo, valga o no la respuesta. */
async function takeChallenge(db: D1Database, id: string, kind: 'register' | 'login', userId: string | null) {
  const row = await db
    .prepare(
      'DELETE FROM webauthn_challenges WHERE id = ? AND kind = ? AND user_id IS ? AND expires_at > ? RETURNING challenge',
    )
    .bind(id, kind, userId, new Date().toISOString())
    .first<{ challenge: string }>();
  return row?.challenge ?? null;
}

const body = (c: Context<AppEnv>) => c.req.json().catch(() => null);
const credential = z.looseObject({ id: z.string().min(1).max(1024), response: z.looseObject({}) });
const verifyBody = z.object({ challenge_id: z.string().min(1).max(40), response: credential });

/** Rutas con sesión (/api/passkeys): registrar, listar y borrar las propias. */
export const passkeyRoutes = new Hono<AppEnv>();

passkeyRoutes.get('/', async (c) =>
  c.json(
    (
      await c.env.DB.prepare(
        'SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at',
      )
        .bind(c.var.userId)
        .all()
    ).results,
  ),
);

passkeyRoutes.post('/register/options', async (c) => {
  const userId = c.var.userId;
  // Una sesión robada no debe poder dejar una passkey permanente: pide haber entrado hace menos de 15 min.
  const sid = getCookie(c, SESSION_COOKIE);
  if (!sid || (await sessionAgeMs(c.env.DB, sid)) > REAUTH_MAX_AGE_MS)
    return c.json({ error: 'reautenticacion_requerida' }, 403);
  const user = await c.env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first<{ email: string }>();
  if (!user) return c.json({ error: 'no_autenticado' }, 401);
  const mine = (await c.env.DB.prepare('SELECT id FROM passkeys WHERE user_id = ?').bind(userId).all<{ id: string }>())
    .results;
  if (mine.length >= MAX_PASSKEYS) return c.json({ error: 'demasiadas_passkeys' }, 409);
  const options = await generateRegistrationOptions({
    rpName: 'Tali Fitness',
    rpID: c.env.WEBAUTHN_RP_ID,
    userName: user.email,
    userID: isoUint8Array.fromUTF8String(userId),
    attestationType: 'none',
    excludeCredentials: mine.map((m) => ({ id: m.id })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  return c.json({ challenge_id: await newChallenge(c.env.DB, 'register', userId, options.challenge), options });
});

passkeyRoutes.post('/register/verify', async (c) => {
  const input = verifyBody
    .extend({ name: z.string().trim().min(1).max(60).default('Passkey') })
    .safeParse(await body(c));
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const challenge = await takeChallenge(c.env.DB, input.data.challenge_id, 'register', c.var.userId);
  if (!challenge) return c.json({ error: 'challenge_vencido' }, 400);
  let info;
  try {
    const r = await verifyRegistrationResponse({
      response: input.data.response as never,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigins(c.env),
      expectedRPID: c.env.WEBAUTHN_RP_ID,
      requireUserVerification: true,
    });
    info = r.verified ? r.registrationInfo : undefined;
  } catch (e) {
    console.warn('passkey: registro rechazado', e instanceof Error ? e.message : e);
  }
  if (!info) return c.json({ error: 'passkey_invalida' }, 400);
  const res = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO passkeys (id, user_id, public_key, counter, transports, backed_up, name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      info.credential.id,
      c.var.userId,
      isoBase64URL.fromBuffer(info.credential.publicKey),
      info.credential.counter,
      JSON.stringify(info.credential.transports ?? []),
      info.credentialBackedUp ? 1 : 0,
      input.data.name,
      new Date().toISOString(),
    )
    .run();
  if (!res.meta.changes) return c.json({ error: 'passkey_repetida' }, 409);
  return c.json({ id: info.credential.id }, 201);
});

passkeyRoutes.delete('/:id', async (c) => {
  const res = await c.env.DB.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.var.userId)
    .run();
  return res.meta.changes ? c.body(null, 204) : c.json({ error: 'no_encontrada' }, 404);
});

/** Rutas públicas (/api/auth/passkey): entrar sin correo con una credencial descubrible. */
export const passkeyLoginRoutes = new Hono<AppEnv>();

passkeyLoginRoutes.post('/options', async (c) => {
  const now = new Date().toISOString();
  const ip = await ipHash(c);
  // Tope por IP: con solo el tope global, cualquiera sin sesión podía agotar los retos de todos.
  const mine = await c.env.DB.prepare(
    "SELECT count(*) AS n FROM webauthn_challenges WHERE kind = 'login' AND expires_at > ? AND ip_hash = ?",
  )
    .bind(now, ip)
    .first<{ n: number }>();
  if ((mine?.n ?? 0) >= MAX_PENDING_LOGIN_CHALLENGES_PER_IP) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  const pending = await c.env.DB.prepare(
    "SELECT count(*) AS n FROM webauthn_challenges WHERE kind = 'login' AND expires_at > ?",
  )
    .bind(now)
    .first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_LOGIN_CHALLENGES) return c.json({ error: 'demasiadas_solicitudes' }, 429);
  const options = await generateAuthenticationOptions({ rpID: c.env.WEBAUTHN_RP_ID, userVerification: 'required' });
  return c.json({ challenge_id: await newChallenge(c.env.DB, 'login', null, options.challenge, ip), options });
});

passkeyLoginRoutes.post('/verify', async (c) => {
  const input = verifyBody.safeParse(await body(c));
  const denied = () => c.json({ error: 'passkey_invalida' }, 401);
  if (!input.success) return denied();
  const challenge = await takeChallenge(c.env.DB, input.data.challenge_id, 'login', null);
  if (!challenge) return denied();
  // La identidad sale de la credencial guardada, nunca del userHandle que manda el cliente.
  const key = await c.env.DB.prepare(
    `SELECT p.id, p.user_id, p.public_key, p.counter, u.email FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.id = ?`,
  )
    .bind(input.data.response.id)
    .first<{ id: string; user_id: string; public_key: string; counter: number; email: string }>();
  if (!key) return denied();
  let info;
  try {
    const r = await verifyAuthenticationResponse({
      response: input.data.response as never,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigins(c.env),
      expectedRPID: c.env.WEBAUTHN_RP_ID,
      requireUserVerification: true,
      credential: { id: key.id, publicKey: isoBase64URL.toBuffer(key.public_key), counter: key.counter },
    });
    info = r.verified ? r.authenticationInfo : undefined;
  } catch (e) {
    console.warn('passkey: acceso rechazado', e instanceof Error ? e.message : e);
  }
  if (!info) return denied();
  const gate = await checkSignup(c.env, key.email);
  if (!gate.ok) return c.json({ error: gate.error }, 403);
  await c.env.DB.prepare('UPDATE passkeys SET counter = ?, backed_up = ?, last_used_at = ? WHERE id = ?')
    .bind(info.newCounter, info.credentialBackedUp ? 1 : 0, new Date().toISOString(), key.id)
    .run();
  await startSession(c, key.user_id);
  return c.json({ userId: key.user_id });
});
