import { env, SELF } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb, grantConsent } from './helpers';

beforeEach(resetDb);
const NOW = '2026-12-09T12:00:00Z';
const T1 = '2026-12-09T15:00:00.000Z';

async function mk(u: string, consent: boolean) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,tz) VALUES (?,?,?,?)').bind(u, `${u}@x.com`, NOW, 'America/Mexico_City'),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${u}`, u),
    ...(consent ? [grantConsent(u)] : []),
  ]);
  return { cookie: `sid=s_${u}`, 'content-type': 'application/json' };
}
const sync = (h: Record<string, string>, mutations: unknown[]) =>
  SELF.fetch('https://x/api/sync', { method: 'POST', headers: h, body: JSON.stringify({ cursor: null, mutations }) });

const wellness = { entity: 'wellness', id: '2026-12-09', op: 'upsert', updated_at: T1, data: { local_date: '2026-12-09', energy: 3 } };

it('sin consentimiento: ingest responde 403 consentimiento_requerido', async () => {
  const h = await mk('u1', false);
  const r = await SELF.fetch('https://x/api/integrations/health-sync', { method: 'POST', headers: h, body: JSON.stringify({ days: [] }) });
  expect(r.status).toBe(403);
  expect(await r.json()).toEqual({ error: 'consentimiento_requerido' });
});

it('sin consentimiento: sync rechaza datos de salud (wellness)', async () => {
  const h = await mk('u1', false);
  const r = await sync(h, [wellness]);
  const body = await r.json() as { rejected: { id: string; reason: string }[] };
  expect(body.rejected).toEqual([{ id: '2026-12-09', reason: 'consentimiento_requerido' }]);
  expect((await env.DB.prepare("SELECT count(*) n FROM wellness WHERE user_id='u1'").first<any>()).n).toBe(0);
});

it('con consentimiento: sync guarda wellness', async () => {
  const h = await mk('u1', true);
  const body = await (await sync(h, [wellness])).json() as { rejected: unknown[] };
  expect(body.rejected).toEqual([]);
  expect((await env.DB.prepare("SELECT count(*) n FROM wellness WHERE user_id='u1'").first<any>()).n).toBe(1);
});

it('retirar el consentimiento lo pone en NULL y vuelve a bloquear', async () => {
  const h = await mk('u1', true);
  expect((await SELF.fetch('https://x/api/account/consent/withdraw', { method: 'POST', headers: h })).status).toBe(200);
  const row = await env.DB.prepare("SELECT health_consent_at a, health_consent_version v FROM profiles WHERE user_id='u1'").first<any>();
  expect(row).toEqual({ a: null, v: null });
  const body = await (await sync(h, [wellness])).json() as { rejected: { reason: string }[] };
  expect(body.rejected[0].reason).toBe('consentimiento_requerido');
});

it('Coach sin consentimiento: 403; una frase de crisis sigue respondiendo (seguridad primero)', async () => {
  const h = await mk('u1', false);
  const r = await SELF.fetch('https://x/api/ai/coach', { method: 'POST', headers: h, body: JSON.stringify({ question: '¿Cómo voy?' }) });
  expect(r.status).toBe(403);
  const c = await SELF.fetch('https://x/api/ai/coach', { method: 'POST', headers: h, body: JSON.stringify({ question: 'quiero morir' }) });
  expect(c.status).toBe(200);
  expect(((await c.json()) as any).crisis).toBe('crisis');
});

it('menor de 18 con consentimiento guardado: sync rechaza datos de salud', async () => {
  const h = await mk('u1', true);
  await env.DB.prepare("UPDATE profiles SET birth_date = '2015-03-01' WHERE user_id = 'u1'").run();
  const r = await sync(h, [wellness]);
  expect(((await r.json()) as { rejected: { reason: string }[] }).rejected[0]!.reason).toBe('consentimiento_requerido');
});

it('mayor de 18 con consentimiento: sync acepta datos de salud', async () => {
  const h = await mk('u1', true);
  await env.DB.prepare("UPDATE profiles SET birth_date = '1990-03-01' WHERE user_id = 'u1'").run();
  const r = await sync(h, [wellness]);
  expect(((await r.json()) as { applied: string[] }).applied).toEqual(['2026-12-09']);
});
