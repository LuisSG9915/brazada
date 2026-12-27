import { SELF, env, createExecutionContext } from 'cloudflare:test';
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetDb } from './helpers';
import { checkSignup } from '../../src/worker/auth/signup';
import { MAX_PERSONAL_FOODS } from '../../src/worker/foods/routes';
import worker from '../../src/worker/index';

const NOW = '2026-12-09T12:00:00Z';
let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  await resetDb();
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => logSpy.mockRestore());

const addUser = (id: string, email = `${id}@x.com`) =>
  env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').bind(id, email, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${id}`,
      id,
    ),
  ]);
const withEnv = (extra: Record<string, string>) => ({ ...env, ...extra });
const call = (e: any, path: string, body: unknown) =>
  worker.fetch(
    new Request(`https://x${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    e,
    createExecutionContext(),
  );

it('sin variables el registro está abierto', async () => {
  expect(await checkSignup(withEnv({}) as any, 'nuevo@x.com')).toEqual({ ok: true });
});

it('lista de permitidos: solo esos correos crean cuenta, sin distinguir mayúsculas; quien ya existe siempre entra', async () => {
  await addUser('u1', 'viejo@x.com');
  const e = withEnv({ SIGNUP_ALLOWLIST: ' Amigo@X.com , otro@x.com' }) as any;
  expect(await checkSignup(e, 'amigo@x.com')).toEqual({ ok: true });
  expect(await checkSignup(e, 'intruso@x.com')).toEqual({ ok: false, error: 'registro_cerrado' });
  expect(await checkSignup(e, 'viejo@x.com')).toEqual({ ok: true });
});

it('tope de usuarios: con el cupo lleno no se crean cuentas, pero los existentes entran', async () => {
  await addUser('u1', 'a@x.com');
  await addUser('u2', 'b@x.com');
  expect(await checkSignup(withEnv({ MAX_USERS: '3' }) as any, 'c@x.com')).toEqual({ ok: true });
  const full = withEnv({ MAX_USERS: '2' }) as any;
  expect(await checkSignup(full, 'c@x.com')).toEqual({ ok: false, error: 'cupo_lleno' });
  expect(await checkSignup(full, 'a@x.com')).toEqual({ ok: true });
  expect(await checkSignup(withEnv({ MAX_USERS: 'abc' }) as any, 'c@x.com')).toEqual({ ok: true });
});

it('registro cerrado: responde 204 igual que con cuenta (no revela quién usa la app), sin enviar código ni crear usuario', async () => {
  const closed = withEnv({ SIGNUP_ALLOWLIST: 'amigo@x.com' });
  const r = await call(closed, '/api/auth/request', { email: 'intruso@x.com' });
  expect(r.status).toBe(204);
  expect(logSpy.mock.calls.some((c: any[]) => String(c[0]).startsWith('[otp]'))).toBe(false);
  expect((await call(closed, '/api/auth/verify', { email: 'intruso@x.com', code: '123456' })).status).toBe(401);
  expect((await call(closed, '/api/auth/request', { email: 'amigo@x.com' })).status).toBe(204);
  expect((await env.DB.prepare('SELECT count(*) AS n FROM users').first<any>()).n).toBe(0);
});

it('tope de alimentos propios por persona', async () => {
  await addUser('u1');
  await env.DB.batch(
    Array.from({ length: MAX_PERSONAL_FOODS }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO foods (id,owner_user_id,source,name_es,aliases,kcal,protein_g,carbs_g,fat_g,verified,updated_at) VALUES (?,?,'user',?,'',100,5,10,2,0,?)",
      ).bind(`f${i}`, 'u1', `Alimento ${i}`, NOW),
    ),
  );
  const post = () =>
    SELF.fetch('https://x/api/foods', {
      method: 'POST',
      headers: { cookie: 'sid=s_u1', 'content-type': 'application/json' },
      body: JSON.stringify({ name_es: 'Uno más', kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 2 }),
    });
  const r = await post();
  expect(r.status).toBe(409);
  expect(await r.json()).toEqual({ error: 'limite_alimentos' });
  await env.DB.prepare("DELETE FROM foods WHERE id = 'f0'").run();
  expect((await post()).status).toBe(201);
});
