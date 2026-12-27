import { it, expect } from 'vitest';
import {
  b64uDecode,
  b64uEncode,
  encryptWebPush,
  isSafePushEndpoint,
  sendWebPush,
  signVapidJwt,
} from '../../src/worker/push/webpush';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBuf = (u8: Uint8Array): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(new ArrayBuffer(u8.byteLength));
  out.set(u8);
  return out;
};

const utf8 = (s: string) => toBuf(encoder.encode(s));

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((s, p) => s + p.byteLength, 0)));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

async function hmac(keyBytes: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) {
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

async function decryptWebPush(
  body: Uint8Array,
  uaPriv: CryptoKey,
  uaPub: Uint8Array<ArrayBuffer>,
  authSecret: Uint8Array<ArrayBuffer>,
) {
  const salt = toBuf(body.subarray(0, 16));
  const idlen = body[20];
  const asPub = toBuf(body.subarray(21, 21 + idlen));
  const ciphertext = toBuf(body.subarray(21 + idlen));

  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaPriv, 256));

  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(utf8('WebPush: info\0'), uaPub, asPub);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));

  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(utf8('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(utf8('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plainPadded = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext));
  expect(plainPadded[plainPadded.length - 1]).toBe(2);
  return decoder.decode(plainPadded.subarray(0, plainPadded.length - 1));
}

async function generateVapidPair() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return {
    publicKey: b64uEncode(pubRaw),
    privateKey: privJwk.d!,
    verifyKey: kp.publicKey,
  };
}

it('encryptWebPush cifra con aes128gcm y el suscriptor descifra el JSON original', async () => {
  const uaKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeys.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));

  const msg = { title: '¿Ya desayunaste?', body: 'Toca para apuntar', url: '/comida/nueva?slot=desayuno' };
  const encrypted = await encryptWebPush(utf8(JSON.stringify(msg)), b64uEncode(uaPub), b64uEncode(authSecret));

  const decoded = await decryptWebPush(encrypted, uaKeys.privateKey, uaPub, authSecret);
  expect(JSON.parse(decoded)).toEqual(msg);
});

it('signVapidJwt firma ES256 verificable con la llave pública VAPID', async () => {
  const vapid = await generateVapidPair();
  const jwt = await signVapidJwt({
    audience: 'https://fcm.googleapis.com/fcm/send/abc',
    subject: 'mailto:codigos@lectal.app',
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
  });

  const [h, p, s] = jwt.split('.');
  expect(JSON.parse(decoder.decode(b64uDecode(h)))).toEqual({ typ: 'JWT', alg: 'ES256' });
  expect(JSON.parse(decoder.decode(b64uDecode(p)))).toMatchObject({
    aud: 'https://fcm.googleapis.com',
    sub: 'mailto:codigos@lectal.app',
  });

  const ok = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    vapid.verifyKey,
    b64uDecode(s),
    utf8(`${h}.${p}`),
  );
  expect(ok).toBe(true);
});

it('sendWebPush envía cabeceras VAPID/aes128gcm y detecta suscripciones expiradas (410)', async () => {
  const vapid = await generateVapidPair();
  const uaKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeys.publicKey));
  const sub = {
    endpoint: 'https://push.example/sub/1',
    p256dh: b64uEncode(uaPub),
    auth: b64uEncode(new Uint8Array(16)),
  };
  const payload = { title: 'Prueba', body: 'Cuerpo', url: '/comida/nueva' };

  let capturedInit: RequestInit | undefined;
  const okFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    capturedInit = init;
    return new Response(null, { status: 201 });
  }) as typeof fetch;

  const r1 = await sendWebPush(sub, payload, { ...vapid, subject: 'mailto:test@x.com' }, okFetch);
  expect(r1).toEqual({ ok: true, status: 201, gone: false });
  const headers = capturedInit!.headers as Record<string, string>;
  expect(headers['Content-Encoding']).toBe('aes128gcm');
  expect(headers.Authorization).toMatch(/^vapid t=.+, k=.+$/);
  expect(capturedInit!.signal).toBeInstanceOf(AbortSignal);

  const goneFetch = (async () => new Response(null, { status: 410 })) as typeof fetch;
  const r2 = await sendWebPush(sub, payload, { ...vapid, subject: 'mailto:test@x.com' }, goneFetch);
  expect(r2).toEqual({ ok: false, status: 410, gone: true });
});

it('isSafePushEndpoint exige HTTPS y rechaza hosts locales, privados y de metadata IPv4/IPv6', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://web.push.apple.com/Q1234',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://push.example/sub/1',
    'https://[2606:4700:4700::1111]/push',
  ]) {
    expect(isSafePushEndpoint(ok), ok).toBe(true);
  }

  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'ftp://push.example/sub/1',
    'https://user:pass@push.example/sub/1',
    'https://localhost/push',
    'https://localhost./push',
    'https://sub.localhost/push',
    'https://printer.local/push',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://intranet/push',
    'https://127.0.0.1/push',
    'https://127.0.0.2/push',
    'https://0.0.0.0/push',
    'https://10.0.0.1/push',
    'https://172.16.0.1/push',
    'https://172.31.255.254/push',
    'https://192.168.1.1/push',
    'https://169.254.169.254/latest/meta-data/',
    'https://100.64.0.1/push',
    'https://[::1]/push',
    'https://[::]/push',
    'https://[fe80::1]/push',
    'https://[fc00::1]/push',
    'https://[fd00:ec2::254]/push',
    'https://[::ffff:127.0.0.1]/push',
    'https://[::ffff:169.254.169.254]/push',
  ]) {
    expect(isSafePushEndpoint(bad), bad).toBe(false);
  }
});

it('sendWebPush rechaza endpoints inseguros sin invocar fetch', async () => {
  const vapid = await generateVapidPair();
  const uaKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeys.publicKey));
  let called = false;
  const neverFetch = (async () => {
    called = true;
    return new Response(null, { status: 201 });
  }) as typeof fetch;

  await expect(
    sendWebPush(
      {
        endpoint: 'https://169.254.169.254/latest/meta-data/',
        p256dh: b64uEncode(uaPub),
        auth: b64uEncode(new Uint8Array(16)),
      },
      { title: 'x', body: 'y', url: '/' },
      { ...vapid, subject: 'mailto:test@x.com' },
      neverFetch,
    ),
  ).rejects.toThrow('endpoint_invalido');
  expect(called).toBe(false);
});
