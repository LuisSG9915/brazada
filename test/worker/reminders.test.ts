import { SELF, env } from 'cloudflare:test';
import { it, expect, beforeEach, vi } from 'vitest';
import { resetDb } from './helpers';
import worker, { purgeExpiredAuth } from '../../src/worker/index';
import { runMealReminders } from '../../src/worker/push/reminders';
import { MAX_PUSH_SUBSCRIPTIONS, PUSH_TEST_MAX_REQUESTS, resetPushTestRateLimit } from '../../src/worker/push/routes';
import type { PushPayload, PushSubscriptionRow } from '../../src/worker/push/webpush';

const NOW = '2026-12-10T12:00:00Z';

async function login(userId: string, tz = 'America/Mexico_City') {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,tz,created_at) VALUES (?,?,?,?)').bind(
      userId,
      `${userId}@x.com`,
      tz,
      NOW,
    ),
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,'2999-01-01T00:00:00Z')").bind(
      `s_${userId}`,
      userId,
    ),
  ]);
  return { cookie: `sid=s_${userId}` };
}

async function addSub(userId: string, endpoint = `https://push.example/${userId}`) {
  await env.DB.prepare('INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth) VALUES (?,?,?,?,?)')
    .bind(
      `ps_${userId}_${endpoint.slice(-4)}`,
      userId,
      endpoint,
      'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'AAAAAAAAAAAAAAAAAAAAAA',
    )
    .run();
}

const testEnv = () => ({
  ...env,
  VAPID_PUBLIC_KEY: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  VAPID_PRIVATE_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  VAPID_SUBJECT: 'mailto:codigos@lectal.app',
});

beforeEach(async () => {
  await resetDb();
  resetPushTestRateLimit();
});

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

  const left = await env.DB.prepare('SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ?')
    .bind('u1')
    .first<any>();
  expect(left.n).toBe(0);
});

it('rutas /api/push: requiere sesión, suscribe, guarda horarios y desuscribe', async () => {
  const unauth = await SELF.fetch('https://x/api/push/settings');
  expect(unauth.status).toBe(401);

  const h1 = await login('u1');
  const h2 = await login('u2');

  const s0 = await (await SELF.fetch('https://x/api/push/settings', { headers: h1 })).json<any>();
  expect(s0.subscribed).toBe(false);
  expect(s0.reminders).toEqual({
    enabled: true,
    desayuno_time: '11:00',
    comida_time: '16:00',
    cena_time: '21:30',
    entreno_time: null,
  });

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
    body: JSON.stringify({
      enabled: true,
      desayuno_time: '10:30',
      comida_time: '15:30',
      cena_time: null,
      entreno_time: '18:00',
    }),
  });
  expect(remRes.status).toBe(200);
  // Una app anterior no manda entreno_time: se conserva.
  await SELF.fetch('https://x/api/push/reminders', {
    method: 'POST',
    headers: { ...h1, 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, desayuno_time: '10:30', comida_time: '15:30', cena_time: null }),
  });

  const s1 = await (await SELF.fetch('https://x/api/push/settings', { headers: h1 })).json<any>();
  expect(s1.subscribed).toBe(true);
  expect(s1.reminders).toEqual({
    enabled: true,
    desayuno_time: '10:30',
    comida_time: '15:30',
    cena_time: null,
    entreno_time: '18:00',
  });

  const unsubRes = await SELF.fetch('https://x/api/push/unsubscribe', {
    method: 'POST',
    headers: { ...h1, 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: 'https://push.example/device1' }),
  });
  expect(unsubRes.status).toBe(200);

  const s2 = await (await SELF.fetch('https://x/api/push/settings', { headers: h1 })).json<any>();
  expect(s2.subscribed).toBe(false);
});

it('POST /api/push/subscribe rechaza endpoints inseguros (SSRF / HTTP) y aplica tope de suscripciones', async () => {
  const h = await login('u1');
  const keys = { p256dh: 'B'.repeat(20), auth: 'A'.repeat(16) };
  const sub = (endpoint: string) =>
    SELF.fetch('https://x/api/push/subscribe', {
      method: 'POST',
      headers: { ...h, 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint, keys }),
    });

  for (const bad of [
    'http://push.example/insecure',
    'https://localhost/sub',
    'https://service.local/sub',
    'https://metadata.google.internal/sub',
    'https://127.0.0.1/sub',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/sub',
    'https://[::1]/sub',
    'https://[fd00:ec2::254]/sub',
  ]) {
    expect((await sub(bad)).status, bad).toBe(400);
  }

  for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS; i++) {
    expect((await sub(`https://push.example/dev-${i}`)).status).toBe(201);
  }
  // Renovar un endpoint existente sigue permitido aunque el usuario esté en el tope
  expect((await sub('https://push.example/dev-0')).status).toBe(201);
  // Un endpoint nuevo por encima del tope se rechaza con 400
  const over = await sub('https://push.example/dev-overflow');
  expect(over.status).toBe(400);
  expect(await over.json()).toEqual({ error: 'limite_suscripciones' });
});

it('POST /api/push/test aplica rate-limit por usuario', async () => {
  const h1 = await login('u1');
  const h2 = await login('u2');
  const tEnv = testEnv();
  const callTest = (h: { cookie: string }) =>
    worker.fetch(
      new Request('https://x/api/push/test', {
        method: 'POST',
        headers: { ...h, 'content-type': 'application/json' },
        body: '{}',
      }),
      tEnv as any,
    );

  // Sin suscripción devuelve 400 mientras no exceda el límite
  for (let i = 0; i < PUSH_TEST_MAX_REQUESTS; i++) {
    expect((await callTest(h1)).status).toBe(400);
  }
  const limited = await callTest(h1);
  expect(limited.status).toBe(429);
  expect(await limited.json()).toEqual({ error: 'demasiadas_solicitudes' });

  // Otro usuario no se ve afectado por el límite de u1
  expect((await callTest(h2)).status).toBe(400);
  vi.restoreAllMocks();
});

it('runMealReminders no re-consulta push_subscriptions fuera del JOIN inicial', async () => {
  await login('u1');
  await addSub('u1', 'https://push.example/dev1');
  await addSub('u1', 'https://push.example/dev2');

  const prepareSpy = vi.spyOn(env.DB, 'prepare');
  const sent: string[] = [];
  const fakeSend = async (sub: PushSubscriptionRow) => {
    sent.push(sub.endpoint);
    return { ok: true, status: 201, gone: false };
  };

  // 11:05 America/Mexico_City
  const r = await runMealReminders(testEnv(), new Date('2026-12-10T17:05:00Z'), fakeSend);
  expect(r).toEqual({ checkedUsers: 1, sent: 1, pruned: 0 });
  expect(sent).toHaveLength(2);
  const subOnlyQueries = prepareSpy.mock.calls.filter(([sql]) => /FROM push_subscriptions WHERE user_id/i.test(sql));
  expect(subOnlyQueries).toHaveLength(0);
  prepareSpy.mockRestore();
});

it('push contextual F5a cierre de día (~19:30 local): avisa si registró comida y faltan >= 25 g proteína', async () => {
  await login('u1');
  await addSub('u1');
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO daily_targets (user_id,local_date,kcal,protein_g,carbs_g,fat_g,water_ml,basis) VALUES ('u1','2026-12-10',2200,140,250,60,2500,'{}')",
    ),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1','2026-12-10','2026-12-10T15:00:00Z','desayuno','manual',?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES ('i1','m1','u1',100,400,80,30,10,?)",
    ).bind(NOW),
  ]);

  const sent: PushPayload[] = [];
  const fakeSend = async (_sub: PushSubscriptionRow, payload: PushPayload) => {
    sent.push(payload);
    return { ok: true, status: 201, gone: false };
  };

  // 19:35 America/Mexico_City (UTC-6) = 2026-12-11T01:35:00Z
  const r1 = await runMealReminders(testEnv(), new Date('2026-12-11T01:35:00Z'), fakeSend);
  expect(r1.sent).toBe(1);
  expect(sent).toHaveLength(1);
  expect(sent[0].tag).toBe('brazada-cierre-dia');
  expect(sent[0].body).toContain('60 g');

  // Idempotente en el siguiente tick (19:50 local)
  const r2 = await runMealReminders(testEnv(), new Date('2026-12-11T01:50:00Z'), fakeSend);
  expect(r2.sent).toBe(0);
  expect(sent).toHaveLength(1);
});

it('push contextual F5a cierre de día no avisa si faltan < 25 g proteína o no registró comidas hoy', async () => {
  await login('u1');
  await login('u2');
  await addSub('u1');
  await addSub('u2');
  await env.DB.batch([
    // u1: registró comida pero le faltan solo 20 g
    env.DB.prepare(
      "INSERT INTO daily_targets (user_id,local_date,kcal,protein_g,carbs_g,fat_g,water_ml,basis) VALUES ('u1','2026-12-10',2200,140,250,60,2500,'{}')",
    ),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1','2026-12-10','2026-12-10T15:00:00Z','comida','manual',?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO meal_items (id,meal_id,user_id,grams,kcal,protein_g,carbs_g,fat_g,updated_at) VALUES ('i1','m1','u1',100,900,120,30,10,?)",
    ).bind(NOW),
    // u2: tiene meta pero 0 comidas registradas hoy
    env.DB.prepare(
      "INSERT INTO daily_targets (user_id,local_date,kcal,protein_g,carbs_g,fat_g,water_ml,basis) VALUES ('u2','2026-12-10',2200,140,250,60,2500,'{}')",
    ),
  ]);

  const sent: PushPayload[] = [];
  const fakeSend = async (_sub: PushSubscriptionRow, payload: PushPayload) => {
    sent.push(payload);
    return { ok: true, status: 201, gone: false };
  };

  const r = await runMealReminders(testEnv(), new Date('2026-12-11T01:35:00Z'), fakeSend);
  expect(r.sent).toBe(0);
  expect(sent).toHaveLength(0);
});

it('push contextual F5a calibración TDEE viernes (~08:30 local): avisa solo con exactamente 1 pesaje esta semana', async () => {
  await login('u1');
  await login('u2');
  await login('u3');
  await addSub('u1');
  await addSub('u2');
  await addSub('u3');
  // Viernes 2026-12-11 (semana empieza lunes 2026-12-07)
  await env.DB.batch([
    // u1: exactamente 1 pesaje esta semana -> debe avisar
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('w1','u1','2026-12-08',78.5,?)",
    ).bind(NOW),
    // u2: 2 pesajes esta semana -> no avisa
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('w2a','u2','2026-12-07',75,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('w2b','u2','2026-12-09',74.8,?)",
    ).bind(NOW),
    // u3: 0 pesajes esta semana (uno la semana pasada no cuenta) -> no avisa
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('w3','u3','2026-12-06',80,?)",
    ).bind(NOW),
  ]);

  const sent: { endpoint: string; payload: PushPayload }[] = [];
  const fakeSend = async (sub: PushSubscriptionRow, payload: PushPayload) => {
    sent.push({ endpoint: sub.endpoint, payload });
    return { ok: true, status: 201, gone: false };
  };

  // Viernes 2026-12-11 08:35 America/Mexico_City (UTC-6) = 14:35 UTC
  const r1 = await runMealReminders(testEnv(), new Date('2026-12-11T14:35:00Z'), fakeSend);
  expect(r1.sent).toBe(1);
  expect(sent).toHaveLength(1);
  expect(sent[0].endpoint).toBe('https://push.example/u1');
  expect(sent[0].payload.tag).toBe('brazada-tdee-viernes');

  // Idempotente a las 08:50 local
  const r2 = await runMealReminders(testEnv(), new Date('2026-12-11T14:50:00Z'), fakeSend);
  expect(r2.sent).toBe(0);
  expect(sent).toHaveLength(1);
});

it('purgeExpiredAuth elimina sessions y auth_codes expirados y conserva los vigentes', async () => {
  await login('u1');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (id,user_id,expires_at) VALUES ('s_exp','u1','2026-12-01T00:00:00Z')"),
    env.DB.prepare(
      "INSERT INTO auth_codes (email,code_hash,expires_at,created_at) VALUES ('u1@x.com','h1','2026-12-01T00:00:00Z',?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO auth_codes (email,code_hash,expires_at,created_at) VALUES ('u1@x.com','h2','2999-01-01T00:00:00Z',?)",
    ).bind(NOW),
  ]);

  await purgeExpiredAuth(env.DB, '2026-12-10T09:00:00Z');

  const sess = (await env.DB.prepare('SELECT id FROM sessions').all<{ id: string }>()).results.map((r) => r.id);
  const codes = (await env.DB.prepare('SELECT code_hash FROM auth_codes').all<{ code_hash: string }>()).results.map(
    (r) => r.code_hash,
  );
  expect(sess).toEqual(['s_u1']);
  expect(codes).toEqual(['h2']);
});

it('worker onError devuelve JSON uniforme 500 { error: error_interno }', async () => {
  const brokenEnv = {
    ...env,
    DB: {
      prepare() {
        throw new Error('db_exploded');
      },
    },
  };
  const res = await worker.fetch(new Request('https://x/api/me', { headers: { cookie: 'sid=any' } }), brokenEnv as any);
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: 'error_interno' });
});

it('modo suave: aviso neutro en horarios de comida, sin proteína faltante ni pesaje', async () => {
  await login('u1');
  await addSub('u1');
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO profiles (user_id,protein_g_per_kg,ed_screen_positive,updated_at) VALUES ('u1',1.8,1,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO body_metrics (id,user_id,local_date,weight_kg,updated_at) VALUES ('b1','u1','2026-12-08',70,?)",
    ).bind(NOW),
    env.DB.prepare(
      "INSERT INTO meals (id,user_id,local_date,eaten_at,slot,input_mode,updated_at) VALUES ('m1','u1','2026-12-10','2026-12-10T20:00:00Z','comida','manual',?)",
    ).bind(NOW),
  ]);
  const sent: PushPayload[] = [];
  const send = async (_: PushSubscriptionRow, p: PushPayload) => {
    sent.push(p);
    return { ok: true, status: 201, gone: false };
  };
  await runMealReminders(testEnv(), new Date('2026-12-10T17:05:00Z'), send); // 11:05, desayuno
  await runMealReminders(testEnv(), new Date('2026-12-11T01:35:00Z'), send); // jueves 19:35, cierre
  await runMealReminders(testEnv(), new Date('2026-12-11T14:35:00Z'), send); // viernes 08:35, pesaje
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ title: 'Tali Fitness', url: '/' });
  expect(sent[0].body).not.toMatch(/desayun|comida|proteína|peso/i);
});

it('entreno: avisa solo el día planeado, una vez, y no si ya entrenó; el modo suave también lo recibe', async () => {
  await login('u1');
  await addSub('u1');
  const send = vi.fn(async (_s: PushSubscriptionRow, _p: PushPayload) => ({ ok: true, status: 201, gone: false }));
  const tick = async (iso: string) => {
    send.mockClear();
    await runMealReminders(testEnv(), new Date(iso), send);
    return send.mock.calls.map((c) => c[1].url);
  };
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO meal_reminders (user_id, enabled, desayuno_time, comida_time, cena_time, entreno_time, updated_at) VALUES ('u1',1,NULL,NULL,NULL,'18:00',?)",
    ).bind(NOW),
    env.DB.prepare("INSERT INTO profiles (user_id, ed_screen_positive, updated_at) VALUES ('u1',1,?)").bind(NOW),
    env.DB.prepare(
      "INSERT INTO plans (id,user_id,name,start_date,weeks,days_per_week,status,program,program_days,updated_at) VALUES ('p1','u1','x','2026-12-07',9,3,'activo','cero_a_5k','135',?)",
    ).bind(NOW),
  ]);
  // 18:05 en CDMX = 00:05 UTC del día siguiente. El 10 fue jueves; el 11, viernes.
  expect(await tick('2026-12-11T00:05:00Z')).toEqual([]);
  expect(await tick('2026-12-12T00:05:00Z')).toEqual(['/plan']);
  expect(await tick('2026-12-12T00:20:00Z')).toEqual([]);
  await env.DB.prepare(
    "INSERT INTO workouts (id,user_id,local_date,kind,duration_min,updated_at) VALUES ('w','u1','2026-12-14','other',30,?)",
  )
    .bind(NOW)
    .run();
  expect(await tick('2026-12-15T00:05:00Z')).toEqual([]);
});
