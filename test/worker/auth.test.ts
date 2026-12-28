import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetDb } from './helpers';

const EMAIL = 'nadador@example.com';
let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await resetDb();
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => logSpy.mockRestore());

const post = (path: string, body: unknown, cookie?: string) =>
  SELF.fetch(`https://x${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

/** Pide un código y lo recupera del log de desarrollo (DEV_LOG_OTP=1). */
async function requestCode(email = EMAIL): Promise<string> {
  const res = await post('/api/auth/request', { email });
  expect(res.status).toBe(204);
  const line = logSpy.mock.calls
    .map((c: any[]) => String(c[0]))
    .reverse()
    .find((l: string) => l.startsWith(`[otp] ${email}`));
  return line!.split(' ').pop()!;
}

it('flujo completo crea usuario y sesión', async () => {
  const code = await requestCode();
  expect(code).toMatch(/^\d{6}$/);
  const res = await post('/api/auth/verify', { email: EMAIL, code });
  expect(res.status).toBe(200);
  const { userId } = await res.json<{ userId: string }>();
  const cookie = res.headers.get('set-cookie')!;
  expect(cookie).toMatch(/sid=/);
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  const me = await SELF.fetch('https://x/api/me', { headers: { cookie: cookie.split(';')[0] } });
  expect(me.status).toBe(200);
  expect(await me.json()).toEqual({
    userId,
    email: EMAIL,
    tz: 'America/Mexico_City',
    tz_updated_at: null,
    is_reviewer: false,
  });
  const profile = await env.DB.prepare('SELECT user_id FROM profiles WHERE user_id = ?').bind(userId).first();
  expect(profile).not.toBeNull();
});

it('el email se normaliza: mayúsculas y espacios llegan a la misma cuenta', async () => {
  const code = await requestCode();
  const res = await post('/api/auth/verify', { email: '  Nadador@Example.com ', code });
  expect(res.status).toBe(200);
});

it('segundo login reutiliza el mismo usuario', async () => {
  const a = await (await post('/api/auth/verify', { email: EMAIL, code: await requestCode() })).json<any>();
  const b = await (await post('/api/auth/verify', { email: EMAIL, code: await requestCode() })).json<any>();
  expect(b.userId).toBe(a.userId);
});

it('código incorrecto 5 veces invalida el código', async () => {
  const code = await requestCode();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) expect((await post('/api/auth/verify', { email: EMAIL, code: wrong })).status).toBe(401);
  expect((await post('/api/auth/verify', { email: EMAIL, code })).status).toBe(401);
});

it('código expirado → 401', async () => {
  const code = await requestCode();
  await env.DB.prepare("UPDATE auth_codes SET expires_at = '2000-01-01T00:00:00.000Z'").run();
  expect((await post('/api/auth/verify', { email: EMAIL, code })).status).toBe(401);
});

it('código usado no sirve dos veces', async () => {
  const code = await requestCode();
  expect((await post('/api/auth/verify', { email: EMAIL, code })).status).toBe(200);
  expect((await post('/api/auth/verify', { email: EMAIL, code })).status).toBe(401);
});

it('4ª solicitud en 15 min → 429', async () => {
  for (let i = 0; i < 3; i++) await requestCode();
  expect((await post('/api/auth/request', { email: EMAIL })).status).toBe(429);
});

it('email inválido → 400', async () => {
  expect((await post('/api/auth/request', { email: 'no-es-email' })).status).toBe(400);
});

it('sin cookie /api/me → 401', async () => {
  expect((await SELF.fetch('https://x/api/me')).status).toBe(401);
});

it('logout invalida la sesión', async () => {
  const res = await post('/api/auth/verify', { email: EMAIL, code: await requestCode() });
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  expect((await post('/api/auth/logout', {}, cookie)).status).toBe(204);
  expect((await SELF.fetch('https://x/api/me', { headers: { cookie } })).status).toBe(401);
});

it('sesión expirada → 401', async () => {
  const res = await post('/api/auth/verify', { email: EMAIL, code: await requestCode() });
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  await env.DB.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
  expect((await SELF.fetch('https://x/api/me', { headers: { cookie } })).status).toBe(401);
});

it('tope diario: con 10 códigos en 24 h la solicitud da 429 aunque pasen los 15 min', async () => {
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  for (let i = 0; i < 10; i++) {
    await env.DB.prepare(
      "INSERT INTO auth_codes (email, code_hash, expires_at, attempts, created_at) VALUES (?, 'x', ?, 0, ?)",
    )
      .bind(EMAIL, old, old)
      .run();
  }
  expect((await post('/api/auth/request', { email: EMAIL })).status).toBe(429);
});

it('tope diario de intentos fallidos: con 20 fallos en 24 h desde una IP ni el código correcto entra', async () => {
  const { verifyCode: vc, OTP_MAX_FAILED_DAY } = await import('../../src/worker/auth/otp');
  for (let i = 0; i < OTP_MAX_FAILED_DAY / 5; i++) {
    const at = new Date(Date.now() - (OTP_MAX_FAILED_DAY / 5 - i) * 60 * 60 * 1000);
    await env.DB.prepare(
      'INSERT INTO auth_codes (email, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)',
    )
      .bind(EMAIL, `x${i}`, new Date(at.getTime() + 600_000).toISOString(), at.toISOString())
      .run();
    for (let n = 0; n < 5; n++) expect(await vc(env, EMAIL, '000000', at, 'ip-a')).toBe(false);
  }
  const code = await requestCode();
  expect(await vc(env, EMAIL, code, new Date(), 'ip-a')).toBe(false);
  expect(await vc(env, EMAIL, code, new Date(), 'ip-b')).toBe(true);
});

it('quien prueba códigos ajenos no le quita sus intentos a la persona', async () => {
  const { verifyCode: vc } = await import('../../src/worker/auth/otp');
  const code = await requestCode();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 30; i++) expect(await vc(env, EMAIL, wrong, new Date(), 'atacante')).toBe(false);
  expect(await vc(env, EMAIL, code, new Date(), 'persona')).toBe(true);
});

it('una IP no puede comprobar códigos sin límite', async () => {
  const last = [];
  for (let i = 0; i < 61; i++) {
    const r = await SELF.fetch('https://x/api/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.50' },
      body: JSON.stringify({ email: `v${i}@x.com`, code: '000000' }),
    });
    last.push(r.status);
  }
  expect(last[59]).toBe(401);
  expect(last[60]).toBe(429);
});

it('si el envío del correo falla no queda código guardado, pasa signal de timeout y responde 503', async () => {
  let capturedInit: RequestInit | undefined;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
    capturedInit = init;
    return new Response('fail', { status: 500 });
  });
  const { requestCode: rc } = await import('../../src/worker/auth/otp');
  await expect(rc({ ...env, DEV_LOG_OTP: undefined } as any, EMAIL)).rejects.toThrow(/resend/);
  fetchSpy.mockRestore();
  expect(capturedInit?.signal).toBeInstanceOf(AbortSignal);
  const n = await env.DB.prepare('SELECT count(*) n FROM auth_codes WHERE email = ?')
    .bind(EMAIL)
    .first<{ n: number }>();
  expect(n!.n).toBe(0);
});

it('OTP atómico: requestCode concurrente respeta el tope de 3 e inserta antes de enviar', async () => {
  const { requestCode: rc, OTP_MAX_REQUESTS } = await import('../../src/worker/auth/otp');
  let rowsDuringSend = 0;
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    const row = await env.DB.prepare('SELECT count(*) n FROM auth_codes WHERE email = ?')
      .bind(EMAIL)
      .first<{ n: number }>();
    rowsDuringSend = Math.max(rowsDuringSend, row?.n ?? 0);
    return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
  });
  const results = await Promise.all(
    Array.from({ length: 6 }, () => rc({ ...env, DEV_LOG_OTP: undefined } as any, EMAIL)),
  );
  fetchSpy.mockRestore();
  expect(results.filter(Boolean)).toHaveLength(OTP_MAX_REQUESTS);
  expect(rowsDuringSend).toBeGreaterThanOrEqual(1);
  const stored = await env.DB.prepare('SELECT count(*) n FROM auth_codes WHERE email = ?')
    .bind(EMAIL)
    .first<{ n: number }>();
  expect(stored!.n).toBe(OTP_MAX_REQUESTS);
});

it('OTP atómico: verifyCode concurrente consume el código solo una vez y no supera 5 intentos', async () => {
  const { verifyCode: vc, OTP_MAX_ATTEMPTS } = await import('../../src/worker/auth/otp');
  const code = await requestCode();
  const wins = await Promise.all(Array.from({ length: 5 }, () => vc(env, EMAIL, code)));
  expect(wins.filter(Boolean)).toHaveLength(1);

  const code2 = await requestCode();
  const wrong = code2 === '000000' ? '111111' : '000000';
  const fails = await Promise.all(Array.from({ length: 8 }, () => vc(env, EMAIL, wrong)));
  expect(fails.every((x) => x === false)).toBe(true);
  const row = await env.DB.prepare('SELECT attempts FROM auth_codes WHERE email = ? ORDER BY rowid DESC LIMIT 1')
    .bind(EMAIL)
    .first<{ attempts: number }>();
  expect(row!.attempts).toBe(OTP_MAX_ATTEMPTS);
  expect(await vc(env, EMAIL, code2)).toBe(false);
});

it('POST a la API sin content-type JSON → 415 (protección CSRF)', async () => {
  const res = await SELF.fetch('https://x/api/auth/request', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ email: EMAIL }),
  });
  expect(res.status).toBe(415);
});

it('el perfil creado al entrar se puede sincronizar y no le gana a la primera edición del teléfono', async () => {
  const res = await post('/api/auth/verify', { email: EMAIL, code: await requestCode() });
  const { userId } = await res.json<{ userId: string }>();
  const p = await env.DB.prepare('SELECT updated_at, synced_at FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<any>();
  expect(p.updated_at).toBe('1970-01-01T00:00:00.000Z');
  expect(p.synced_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

it('seguridad: /api responde con cabeceras anti-clickjacking y sin caché', async () => {
  const r = await SELF.fetch('https://x/api/health');
  expect(r.headers.get('x-frame-options')).toBe('DENY');
  expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  expect(r.headers.get('cache-control')).toBe('no-store');
});

it('seguridad: una IP no puede pedir más de 10 códigos por hora (aunque cambie de correo)', async () => {
  const codes = async (n: number) => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const r = await SELF.fetch('https://x/api/auth/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
        body: JSON.stringify({ email: `u${i}@x.com` }),
      });
      out.push(r.status);
    }
    return out;
  };
  const st = await codes(11);
  expect(st.slice(0, 10).every((s) => s === 204 || s === 503)).toBe(true);
  expect(st[10]).toBe(429);
});

const DAY = 86_400_000;
const loginCookie = async () =>
  (await post('/api/auth/verify', { email: EMAIL, code: await requestCode() })).headers
    .get('set-cookie')!
    .split(';')[0];
const me = (cookie: string) => SELF.fetch('https://x/api/me', { headers: { cookie } });
const session = () =>
  env.DB.prepare('SELECT expires_at, created_at FROM sessions').first<{ expires_at: string; created_at: string }>();

it('la sesión se renueva con el uso: fila y cookie, como máximo una vez al día', async () => {
  const cookie = await loginCookie();
  expect((await me(cookie)).headers.get('set-cookie')).toBeNull();
  await env.DB.prepare('UPDATE sessions SET expires_at = ?')
    .bind(new Date(Date.now() + 5 * DAY).toISOString())
    .run();
  const res = await me(cookie);
  expect(res.headers.get('set-cookie')).toContain(cookie);
  expect(res.headers.get('set-cookie')).toMatch(/Max-Age=2592000.*HttpOnly/i);
  expect(Date.parse((await session())!.expires_at)).toBeGreaterThan(Date.now() + 29 * DAY);
  expect((await me(cookie)).headers.get('set-cookie')).toBeNull();
});

it('renovar no rejuvenece una sesión sin created_at (la reautenticación reciente sigue exigiéndose)', async () => {
  const cookie = await loginCookie();
  await env.DB.prepare('UPDATE sessions SET created_at = NULL, expires_at = ?')
    .bind(new Date(Date.now() + 5 * DAY).toISOString())
    .run();
  await me(cookie);
  expect(Date.parse((await session())!.created_at)).toBeLessThan(Date.now() - 24 * DAY);
});

it('el sync en segundo plano no gasta la renovación que necesita el WebView', async () => {
  const cookie = await loginCookie();
  const exp = new Date(Date.now() + 5 * DAY).toISOString();
  await env.DB.prepare('UPDATE sessions SET expires_at = ?').bind(exp).run();
  await post('/api/integrations/health-sync', {}, cookie);
  expect((await session())!.expires_at).toBe(exp);
});

it('zona horaria: el primer dispositivo la confirma, otro no la pisa y un cambio explícito sí', async () => {
  const cookie = await loginCookie();
  const setTz = async (tz: unknown, claim: boolean) => {
    const r = await post('/api/me/tz', { tz, claim }, cookie);
    return r.ok ? ((await r.json()) as any).tz : r.status;
  };
  expect(((await (await me(cookie)).json()) as any).tz_updated_at).toBeNull();
  expect(await setTz('America/Tijuana', true)).toBe('America/Tijuana');
  expect(await setTz('Europe/Madrid', true)).toBe('America/Tijuana');
  expect(await setTz('Europe/Madrid', false)).toBe('Europe/Madrid');
  for (const bad of ['UTC', 'Etc/GMT+6', '+06:00', 'America/Nada', 5]) expect(await setTz(bad, false)).toBe(400);
  expect((await post('/api/me/tz', { tz: 'Europe/Madrid' })).status).toBe(401);
});
