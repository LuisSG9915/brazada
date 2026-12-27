import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { isoBase64URL, isoCBOR, isoUint8Array } from '@simplewebauthn/server/helpers';
import app from '../../src/worker';
import { expectedOrigins } from '../../src/worker/auth/passkeys';
import { createSession } from '../../src/worker/auth/session';
import { resetDb } from './helpers';

beforeEach(resetDb);

const ORIGIN = 'https://brazada.lectal.app';
const RP = 'brazada.lectal.app';
const b64 = (b: Uint8Array) => isoBase64URL.fromBuffer(b as Uint8Array<ArrayBuffer>);
const sha = async (b: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
const concat = (...parts: (Uint8Array | number[])[]) => new Uint8Array(parts.flatMap((p) => [...p]));
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** WebCrypto firma en crudo (r||s); WebAuthn exige DER. */
function der(raw: Uint8Array): Uint8Array {
  const int = (x: Uint8Array) => {
    let i = 0;
    while (i < x.length - 1 && x[i] === 0) i++;
    const v = x[i] & 0x80 ? [0, ...x.slice(i)] : [...x.slice(i)];
    return [2, v.length, ...v];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

async function authenticator() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const credId = crypto.getRandomValues(new Uint8Array(16));
  const clientData = (type: string, challenge: string, origin: string) =>
    isoUint8Array.fromUTF8String(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: b64(credId),
    async create(challenge: string, origin = ORIGIN) {
      const cose = new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, isoBase64URL.toBuffer(jwk.x!)],
        [-3, isoBase64URL.toBuffer(jwk.y!)],
      ]);
      const authData = concat(
        await sha(isoUint8Array.fromUTF8String(RP)),
        [0x45],
        u32(0),
        new Uint8Array(16),
        [0, credId.length],
        credId,
        isoCBOR.encode(cose as never),
      );
      const attestation = isoCBOR.encode(
        new Map<string, unknown>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', authData],
        ]) as never,
      );
      return {
        id: b64(credId),
        rawId: b64(credId),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientData('webauthn.create', challenge, origin)),
          attestationObject: b64(attestation),
          transports: ['internal'],
        },
      };
    },
    async get(challenge: string, counter = 0, origin = ORIGIN) {
      const authData = concat(await sha(isoUint8Array.fromUTF8String(RP)), [0x05], u32(counter));
      const client = clientData('webauthn.get', challenge, origin);
      const sig = new Uint8Array(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          concat(authData, await sha(client)),
        ),
      );
      return {
        id: b64(credId),
        rawId: b64(credId),
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON: b64(client), authenticatorData: b64(authData), signature: b64(der(sig)) },
      };
    },
  };
}

const call = (path: string, body?: unknown, sid?: string, method = body === undefined ? 'GET' : 'POST') =>
  app.fetch(
    new Request(`https://x${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(sid ? { cookie: `sid=${sid}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    {} as ExecutionContext,
  );

async function user(id: string) {
  await env.DB.prepare(`INSERT INTO users (id, email, created_at) VALUES (?, ?, '2026-01-01T00:00:00Z')`)
    .bind(id, `${id}@x.com`)
    .run();
  return createSession(env.DB, id, null);
}

async function register(sid: string, origin?: string) {
  const a = await authenticator();
  const o = await (await call('/api/passkeys/register/options', {}, sid)).json<any>();
  const res = await call(
    '/api/passkeys/register/verify',
    { challenge_id: o.challenge_id, response: await a.create(o.options.challenge, origin), name: 'Mi teléfono' },
    sid,
  );
  return { a, res };
}

async function login(a: Awaited<ReturnType<typeof authenticator>>, counter = 0, origin?: string) {
  const o = await (await call('/api/auth/passkey/options', {})).json<any>();
  const response = await a.get(o.options.challenge, counter, origin);
  return {
    res: await call('/api/auth/passkey/verify', { challenge_id: o.challenge_id, response }),
    challenge_id: o.challenge_id,
    response,
  };
}

describe('passkeys', () => {
  it('registra y entra sin correo, con cookie de sesión', async () => {
    const sid = await user('u1');
    expect((await register(sid)).res.status).toBe(201);
    const { a } = await register(sid);
    const { res, challenge_id, response } = await login(a);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: 'u1' });
    expect(res.headers.get('set-cookie')).toMatch(/sid=.+HttpOnly/i);
    // el challenge es de un solo uso
    expect((await call('/api/auth/passkey/verify', { challenge_id, response })).status).toBe(401);
  });

  it('rechaza otro origen, al registrar y al entrar', async () => {
    const sid = await user('u1');
    expect((await register(sid, 'https://evil.example')).res.status).toBe(400);
    const { a } = await register(sid);
    expect((await login(a, 0, 'https://evil.example')).res.status).toBe(401);
  });

  it('un contador que retrocede se rechaza; el 0 de las passkeys sincronizadas pasa', async () => {
    const { a } = await register(await user('u1'));
    expect((await login(a, 0)).res.status).toBe(200);
    expect((await login(a, 0)).res.status).toBe(200);
    expect((await login(a, 5)).res.status).toBe(200);
    expect((await login(a, 3)).res.status).toBe(401);
  });

  it('un challenge vencido o de registro no sirve para entrar', async () => {
    const sid = await user('u1');
    const { a } = await register(sid);
    const reg = await (await call('/api/passkeys/register/options', {}, sid)).json<any>();
    expect(
      (
        await call('/api/auth/passkey/verify', {
          challenge_id: reg.challenge_id,
          response: await a.get(reg.options.challenge),
        })
      ).status,
    ).toBe(401);
    const o = await (await call('/api/auth/passkey/options', {})).json<any>();
    await env.DB.prepare("UPDATE webauthn_challenges SET expires_at = '2000-01-01T00:00:00Z'").run();
    expect(
      (
        await call('/api/auth/passkey/verify', {
          challenge_id: o.challenge_id,
          response: await a.get(o.options.challenge),
        })
      ).status,
    ).toBe(401);
  });

  it('cada quien ve y borra solo las suyas; sin sesión 401', async () => {
    const s1 = await user('u1'),
      s2 = await user('u2');
    const { a } = await register(s1);
    expect(await (await call('/api/passkeys', undefined, s2)).json()).toEqual([]);
    expect((await call(`/api/passkeys/${a.id}`, undefined, s2, 'DELETE')).status).toBe(404);
    expect((await call('/api/passkeys')).status).toBe(401);
    expect((await call('/api/passkeys/register/options', {})).status).toBe(401);
    expect((await call(`/api/passkeys/${a.id}`, undefined, s1, 'DELETE')).status).toBe(204);
    expect((await login(a)).res.status).toBe(401);
  });

  it('publica el origen Android y assetlinks solo con huellas válidas', async () => {
    const hex = Array(32).fill('AB').join(':');
    expect(expectedOrigins({ ...env, ANDROID_CERT_SHA256: '' })).toEqual([ORIGIN]);
    expect(expectedOrigins({ ...env, ANDROID_CERT_SHA256: `${hex}, basura` })[1]).toBe(
      `android:apk-key-hash:${'q6ur'.repeat(10)}q6s`,
    );
    const links = async (cert: string) =>
      (
        await app.fetch(
          new Request('https://x/.well-known/assetlinks.json'),
          { ...env, ANDROID_CERT_SHA256: cert },
          {} as ExecutionContext,
        )
      ).json();
    expect(await links('')).toEqual([]);
    expect(await links(`${hex}, basura`)).toMatchObject([
      { target: { package_name: 'app.brazada', sha256_cert_fingerprints: [hex] } },
    ]);
  });

  it('challenges de login expirados no bloquean /api/auth/passkey/options con 429', async () => {
    const expired = '2000-01-01T00:00:00.000Z';
    const stmts = Array.from({ length: 500 }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO webauthn_challenges (id, kind, user_id, challenge, expires_at) VALUES (?, 'login', NULL, ?, ?)",
      ).bind(`exp_${i}`, `ch_${i}`, expired),
    );
    for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
    const res = await call('/api/auth/passkey/options', {});
    expect(res.status).toBe(200);
  });
});

describe('seguridad de sesión y retos', () => {
  it('una sesión vieja (de hace días) no puede registrar passkey: pide reautenticación', async () => {
    const fresh = await user('u1');
    expect((await call('/api/passkeys/register/options', {}, fresh)).status).toBe(200);
    // Misma cuenta con una sesión creada hace 10 días (vence en 20).
    const old = 'sesion_vieja_de_prueba_1234567890';
    await env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(old, 'u1', new Date(Date.now() + 20 * 86_400_000).toISOString())
      .run();
    const r = await call('/api/passkeys/register/options', {}, old);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'reautenticacion_requerida' });
  });

  it('retos de login: tope por IP (una IP no agota los de todos)', async () => {
    const hit = (ip: string) =>
      app.fetch(
        new Request('https://x/api/auth/passkey/options', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
          body: '{}',
        }),
        env,
        {} as ExecutionContext,
      );
    for (let i = 0; i < 20; i++) expect((await hit('198.51.100.1')).status).toBe(200);
    expect((await hit('198.51.100.1')).status).toBe(429);
    expect((await hit('198.51.100.2')).status).toBe(200);
  });
});
