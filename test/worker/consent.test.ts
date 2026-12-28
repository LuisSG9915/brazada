import { env, SELF } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb, grantConsent } from './helpers';

beforeEach(resetDb);
const NOW = '2026-12-09T12:00:00Z';
const T1 = '2026-12-09T15:00:00.000Z';

async function mk(u: string, consent: boolean) {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,created_at,tz) VALUES (?,?,?,?)').bind(
      u,
      `${u}@x.com`,
      NOW,
      'America/Mexico_City',
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${u}`,
      u,
    ),
    ...(consent ? [grantConsent(u)] : []),
  ]);
  return { cookie: `sid=s_${u}`, 'content-type': 'application/json' };
}
const sync = (h: Record<string, string>, mutations: unknown[]) =>
  SELF.fetch('https://x/api/sync', { method: 'POST', headers: h, body: JSON.stringify({ cursor: null, mutations }) });

const wellness = {
  entity: 'wellness',
  id: '2026-12-09',
  op: 'upsert',
  updated_at: T1,
  data: { local_date: '2026-12-09', energy: 3 },
};

it('sin consentimiento: ingest responde 403 consentimiento_requerido', async () => {
  const h = await mk('u1', false);
  const r = await SELF.fetch('https://x/api/integrations/health-sync', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ days: [] }),
  });
  expect(r.status).toBe(403);
  expect(await r.json()).toEqual({ error: 'consentimiento_requerido' });
});

it('sin consentimiento: sync rechaza datos de salud (wellness)', async () => {
  const h = await mk('u1', false);
  const r = await sync(h, [wellness]);
  const body = (await r.json()) as { rejected: { id: string; reason: string }[] };
  expect(body.rejected).toEqual([{ id: '2026-12-09', reason: 'consentimiento_requerido' }]);
  expect((await env.DB.prepare("SELECT count(*) n FROM wellness WHERE user_id='u1'").first<any>()).n).toBe(0);
});

it('con consentimiento: sync guarda wellness', async () => {
  const h = await mk('u1', true);
  const body = (await (await sync(h, [wellness])).json()) as { rejected: unknown[] };
  expect(body.rejected).toEqual([]);
  expect((await env.DB.prepare("SELECT count(*) n FROM wellness WHERE user_id='u1'").first<any>()).n).toBe(1);
});

it('retirar el consentimiento lo pone en NULL y vuelve a bloquear', async () => {
  const h = await mk('u1', true);
  expect((await SELF.fetch('https://x/api/account/consent/withdraw', { method: 'POST', headers: h })).status).toBe(200);
  const row = await env.DB.prepare(
    "SELECT health_consent_at a, health_consent_version v FROM profiles WHERE user_id='u1'",
  ).first<any>();
  expect(row).toEqual({ a: null, v: null });
  const body = (await (await sync(h, [wellness])).json()) as { rejected: { reason: string }[] };
  expect(body.rejected[0].reason).toBe('consentimiento_requerido');
});

it('Coach sin consentimiento: 403; una frase de crisis sigue respondiendo (seguridad primero)', async () => {
  const h = await mk('u1', false);
  const r = await SELF.fetch('https://x/api/ai/coach', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ question: '¿Cómo voy?' }),
  });
  expect(r.status).toBe(403);
  const c = await SELF.fetch('https://x/api/ai/coach', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ question: 'quiero morir' }),
  });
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

const med = {
  entity: 'medication',
  id: 'md1',
  op: 'upsert',
  updated_at: T1,
  data: { id: 'md1', name: 'Vitamina D', kind: 'suplemento', time_hhmm: '08:00', updated_at: T1 },
};
const medLog = {
  entity: 'medication_log',
  id: 'md1_2026-12-09',
  op: 'upsert',
  updated_at: T1,
  data: { id: 'md1_2026-12-09', medication_id: 'md1', local_date: '2026-12-09', taken_at: T1, updated_at: T1 },
};

it('medicamentos: sin consentimiento se rechazan; con consentimiento y 18+ se aceptan', async () => {
  const h0 = await mk('u1', false);
  const r0 = (await (await sync(h0, [med])).json()) as { rejected: { reason: string }[] };
  expect(r0.rejected[0]!.reason).toBe('consentimiento_requerido');
  const h1 = await mk('u2', true);
  const r1 = (await (await sync(h1, [med, medLog])).json()) as { applied: string[]; rejected: unknown[] };
  expect(r1.rejected).toEqual([]);
  expect(r1.applied).toEqual(['md1', 'md1_2026-12-09']);
});

it('medicamentos: un menor con consentimiento guardado también se rechaza', async () => {
  const h = await mk('u1', true);
  await env.DB.prepare("UPDATE profiles SET birth_date = '2015-03-01' WHERE user_id = 'u1'").run();
  const r = (await (await sync(h, [med])).json()) as { rejected: { reason: string }[] };
  expect(r.rejected[0]!.reason).toBe('consentimiento_requerido');
});

it('medicamentos: hora o tipo inválidos y un log sin padre se rechazan; borrar el log deja tombstone', async () => {
  const h = await mk('u1', true);
  const bad = (data: Record<string, unknown>) => ({ ...med, data: { ...med.data, ...data } });
  const r = (await (await sync(h, [bad({ time_hhmm: '25:99' }), bad({ kind: 'droga' }), medLog])).json()) as {
    rejected: { reason: string }[];
  };
  expect(r.rejected.map((x) => x.reason)).toEqual(['datos_invalidos', 'datos_invalidos', 'padre_inexistente']);
  await sync(h, [med, medLog]);
  await sync(h, [
    { entity: 'medication_log', id: 'md1_2026-12-09', op: 'delete', updated_at: '2026-12-09T16:00:00.000Z', data: {} },
  ]);
  const row = await env.DB.prepare("SELECT deleted_at FROM medication_logs WHERE id = 'md1_2026-12-09'").first<{
    deleted_at: string | null;
  }>();
  expect(row?.deleted_at).toBeTruthy();
  // Volver a marcar tras desmarcar funciona (mismo id, LWW).
  const again = {
    ...medLog,
    updated_at: '2026-12-09T17:00:00.000Z',
    data: { ...medLog.data, updated_at: '2026-12-09T17:00:00.000Z' },
  };
  await sync(h, [again]);
  expect(
    (
      await env.DB.prepare("SELECT deleted_at FROM medication_logs WHERE id = 'md1_2026-12-09'").first<{
        deleted_at: string | null;
      }>()
    )?.deleted_at,
  ).toBeNull();
});

const profileData = {
  sex: 'F',
  birth_date: '1996-01-01',
  height_cm: 162,
  goal: 'mantener',
  protein_g_per_kg: 1.8,
  pool_length_m: 25,
};
const profileMut = (at: string, extra: Record<string, unknown>) => ({
  entity: 'profile',
  id: 'profile',
  op: 'upsert',
  updated_at: at,
  data: { ...profileData, ...extra },
});
const later = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

it('un teléfono atrasado no revive el permiso retirado; aceptarlo de nuevo sí', async () => {
  const h = await mk('u1', false);
  const old = '2026-12-01T00:00:00.000Z';
  await sync(h, [profileMut('2026-12-01T00:00:00.000Z', { health_consent_at: old, health_consent_version: 'x' })]);
  await SELF.fetch('https://x/api/account/consent/withdraw', { method: 'POST', headers: h });
  const at = () =>
    env.DB.prepare("SELECT health_consent_at a FROM profiles WHERE user_id='u1'")
      .first<{ a: string | null }>()
      .then((r) => r!.a);
  await sync(h, [profileMut(later(1), { mascot_name: 'Nube', health_consent_at: old, health_consent_version: 'x' })]);
  expect(await at()).toBeNull();
  const now = new Date().toISOString();
  await sync(h, [profileMut(later(2), { health_consent_at: now, health_consent_version: 'x' })]);
  expect(await at()).toBe(now);
});

it('un perfil viejo con null no borra el cuestionario ni el permiso', async () => {
  const h = await mk('u1', false);
  const c = '2026-12-01T00:00:00.000Z';
  await sync(h, [profileMut(c, { ed_screen_positive: 1, ed_screen_at: c, health_consent_at: c })]);
  await sync(h, [profileMut(later(1), { ed_screen_positive: null, health_consent_at: null })]);
  const row = await env.DB.prepare(
    "SELECT ed_screen_positive p, health_consent_at c FROM profiles WHERE user_id='u1'",
  ).first();
  expect(row).toEqual({ p: 1, c });
});

it('una base local de otra cuenta recibe 409 y no guarda nada', async () => {
  const h = await mk('u1', true);
  const r = await SELF.fetch('https://x/api/sync', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ user_id: 'u2', cursor: null, mutations: [wellness] }),
  });
  expect(r.status).toBe(409);
  expect((await env.DB.prepare('SELECT count(*) n FROM wellness').first<{ n: number }>())!.n).toBe(0);
});
