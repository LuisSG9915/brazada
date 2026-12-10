const b64u = (buf) => Buffer.from(buf).toString('base64url');

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);

console.log(`VAPID_PUBLIC_KEY=${b64u(pubRaw)}`);
console.log(`VAPID_PRIVATE_KEY=${privJwk.d}`);
