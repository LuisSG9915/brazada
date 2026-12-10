import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach } from 'vitest';
import { resetDb } from './helpers';
import { runMealReminders } from '../../src/worker/push/reminders';
import type { PushPayload, PushSubscriptionRow } from '../../src/worker/push/webpush';

const NOW = '2026-12-10T12:00:00Z';

async function login(userId: string, tz = 'America/Mexico_City') {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,tz,created_at) VALUES (?,?,?,?)').bind(userId, `${userId}@x.com`, tz, NOW),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(`s_${userId}`, userId),
  ]);
  return { cookie: `sid=s_${userId}` };
}

async function addSub(userId: string, endpoint = `https://push.example/${userId}`) {
  await env.DB.prepare(
    'INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth) VALUES (?,?,?,?,?)',
  )
    .bind(`ps_${userId}_${endpoint.slice(-4)}`, userId, endpoint, 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAA')
    .run();
}

const testEnv = () => ({
  ...env,
  VAPID_PUBLIC_KEY: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  VAPID_PRIVATE_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  VAPID_SUBJECT: 'mailto:codigos@lectal.app',
});

beforeEach(resetDb);

it('envía recordatorio de desayuno a las 11:05 local y es idempotente en el siguiente tick', async () => {
  await login('u1');
  await addSub('u1');

  const sent: { sub: PushSubscriptionRow; payload: PushPayload }[] = [];
  const fakeSend = async (sub: PushSubscriptionRow, payload: PushPayload) => {
    sent.push({ sub, payload });
    return { ok: true, status: 201, gone: false };
  };

  // 11:05 America/Mexico_City (UTC-6) = 17:05 UTC
  const r1 = await runMealReminders(testEnv(), new Date('2026-12-10T17:05:00Z'), fakeSend);
  expect(r1).toEqual({ checkedUsers: 1, sent: 1, pruned: 0 });
  expect(sent).toHaveLength(1);
  expect(sent[0].payload.url).toBe('/comida/nueva?slot=desayuno');

  // Segundo tick a las 11:20 local: no repite el aviso
  const r2 = await runMealReminders(testEnv(), new Date('2026-12-10T17:20:00Z'), fakeSend);
  expect(r2).toEqual({ checkedUsers: 1, sent: 0, pruned: 0 });
  expect(sent).toHaveLength(1);
});

it('no envía recordatorio si la comida ya fue registrada o si el horario está apagado', async () => {
  await login('u1');
  await addSub('u1');
  await env.DB.prepare(
    "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1','2026-12-10','2026-12-10T20:00:00Z','comida','manual',?)",
  )
    .bind(NOW)
    .run();
  await env.DB.prepare(
    "INSERT INTO meal_reminders (user_id,enabled,desayuno_time,comida_time,cena_time,updated_at) VALUES ('u1',1,'11:00','16:00',NULL,?)",
  )
    .bind(NOW)
    .run();

  const sent: PushPayload[] = [];
  const fakeSend = async (_sub: PushSubscriptionRow, payload: PushPayload) => {
    sent.push(payload);
    return { ok: true, status: 201, gone: false };
  };

  // 16:05 local: ya registró comida -> no envía
  const rComida = await runMealReminders(testEnv(), new Date('2026-12-10T22:05:00Z'), fakeSend);
  expect(rComida.sent).toBe(0);

  // 21:35 local: cena_time es NULL -> no envía
  const rCena = await runMealReminders(testEnv(), new Date('2026-12-11T03:35:00Z'), fakeSend);
  expect(rCena.sent).toBe(0);
  expect(sent).toHaveLength(0);
});

it('poda suscripciones expiradas (410) de push_subscriptions', async () => {
  await login('u1');
  await addSub('u1', 'https://push.example/gone');

  const fakeSend = async () => ({ ok: false, status: 410, gone: true });
  const r = await runMealReminders(testEnv(), new Date('2026-12-10T17:05:00Z'), fakeSend);
  expect(r).toEqual({ checkedUsers: 1, sent: 0, pruned: 1 });

  const left = await env.DB.prepare('SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ?').bind('u1').first<any>();
  expect(left.n).toBe(0);
});

it('rutas /api/push: requiere sesión, suscribe, guarda horarios y desuscribe', async () => {
  const unauth = await SELF.fetch('https://x/api/push/settings');
  expect(unauth.status).toBe(401);

  const h1 = await login('u1');
  const h2 = await login('u2');

  const s0 = await (await SELF.fetch('https://x/api/push/settings', { headers: h1 })).json<any>();
  expect(s0.subscribed).toBe(false);
  expect(s0.reminders).toEqual({ enabled: true, desayuno_time: '11:00', comida_time: '16:00', cena_time: '21:30' });

  const subRes = await SELF.fetch('https://x/api/push/subscribe', {
    method: 'POST',
    headers: { ...h1, 'content-type': 'application/json' },
    body: JSON.stringify({
      endpoint: 'https://push.example/device1',
      keys: { p256dh: 'B'.repeat(20), auth: 'A'.repeat(16) },
    }),
  });
  expect(subRes.status).toBe(201);

  // Aislamiento: u2 sigue sin suscripción
  const u2Settings = await (await SELF.fetch('https://x/api/push/settings', { headers: h2 })).json<any>();
  expect(u2Settings.subscribed).toBe(false);

  const remRes = await SELF.fetch('https://x/api/push/reminders', {
    method: 'POST',
    headers: { ...h1, 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, desayuno_time: '10:30', comida_time: '15:30', cena_time: null }),
  });
  expect(remRes.status).toBe(200);

  const s1 = await (await SELF.fetch('https://x/api/push/settings', { headers: h1 })).json<any>();
  expect(s1.subscribed).toBe(true);
  expect(s1.reminders).toEqual({ enabled: true, desayuno_time: '10:30', comida_time: '15:30', cena_time: null });

  const unsubRes = await SELF.fetch('https://x/api/push/unsubscribe', {
    method: 'POST',
    headers: { ...h1, 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: 'https://push.example/device1' }),
  });
  expect(unsubRes.status).toBe(200);

  const s2 = await (await SELF.fetch('https://x/api/push/settings', { headers: h1 })).json<any>();
  expect(s2.subscribed).toBe(false);
});
