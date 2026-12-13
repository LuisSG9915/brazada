import { env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { isStoreReview, requestCode, verifyCode, OTP_MAX_FAILED_DAY } from '../../src/worker/auth/otp';
import { checkSignup } from '../../src/worker/auth/signup';

const EMAIL = 'revisor@example.com';
const CODE = '424242';
const cfg = { ...env, STORE_REVIEW_EMAIL: ' Revisor@Example.com ', STORE_REVIEW_CODE: CODE };

beforeEach(resetDb);

it('sin configurar no hay cuenta de revisión', async () => {
  expect(isStoreReview(env, EMAIL)).toBe(false);
  expect(isStoreReview({ ...env, STORE_REVIEW_EMAIL: EMAIL }, EMAIL)).toBe(false); // falta el código
  expect(isStoreReview({ ...env, STORE_REVIEW_CODE: CODE }, EMAIL)).toBe(false); // falta el correo
  expect(isStoreReview({ ...env, STORE_REVIEW_EMAIL: EMAIL, STORE_REVIEW_CODE: 'abc' }, EMAIL)).toBe(false);
  expect(await verifyCode(env, EMAIL, CODE)).toBe(false);
});

it('el código fijo solo vale para el correo de revisión', async () => {
  expect(isStoreReview(cfg, EMAIL)).toBe(true);
  expect(await verifyCode(cfg, EMAIL, CODE)).toBe(true);
  expect(await verifyCode(cfg, EMAIL, CODE)).toBe(true); // no se consume
  expect(await verifyCode(cfg, 'otro@example.com', CODE)).toBe(false);
});

it('pedir código para el revisor no envía correo y devuelve true', async () => {
  expect(await requestCode(cfg, EMAIL)).toBe(true);
  const n = await env.DB.prepare('SELECT count(*) AS n FROM auth_codes').first<{ n: number }>();
  expect(n?.n).toBe(0);
});

it('los fallos cuentan y bloquean al llegar al límite diario', async () => {
  for (let i = 0; i < OTP_MAX_FAILED_DAY; i++) expect(await verifyCode(cfg, EMAIL, '000000')).toBe(false);
  expect(await verifyCode(cfg, EMAIL, CODE)).toBe(false); // bloqueado hasta mañana
});

it('el revisor puede crear cuenta aunque el registro esté cerrado', async () => {
  const closed = { ...cfg, SIGNUP_ALLOWLIST: 'alguien@example.com' };
  expect(await checkSignup(closed, EMAIL)).toEqual({ ok: true });
  expect((await checkSignup(closed, 'otro@example.com')).ok).toBe(false);
});
