import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';
import { newId } from '../../shared/ids';
import { DEFAULT_REMINDERS, runMealReminders, vapidConfig } from './reminders';
import { isSafePushEndpoint, sendWebPush, type PushSubscriptionRow } from './webpush';

export const MAX_PUSH_SUBSCRIPTIONS = 10;
export const PUSH_TEST_WINDOW_MS = 60_000;
export const PUSH_TEST_MAX_REQUESTS = 3;

const pushTestHits = new Map<string, number[]>();

export function resetPushTestRateLimit() {
  pushTestHits.clear();
}

function allowPushTest(userId: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - PUSH_TEST_WINDOW_MS;
  const recent = (pushTestHits.get(userId) ?? []).filter((t) => t > cutoff);
  if (recent.length >= PUSH_TEST_MAX_REQUESTS) {
    pushTestHits.set(userId, recent);
    return false;
  }
  recent.push(nowMs);
  pushTestHits.set(userId, recent);
  if (pushTestHits.size > 1000) {
    for (const [uid, times] of pushTestHits) {
      if (times.every((t) => t <= cutoff)) pushTestHits.delete(uid);
    }
  }
  return true;
}

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const subscribeInput = z.object({
  endpoint: z.url().refine(isSafePushEndpoint, 'endpoint_invalido'),
  keys: z.object({
    p256dh: z.string().min(10),
    auth: z.string().min(10),
  }),
});

const unsubscribeInput = z.object({
  endpoint: z.string().min(1).optional(),
});

const remindersInput = z.object({
  enabled: z.boolean(),
  desayuno_time: hhmm.nullable(),
  comida_time: hhmm.nullable(),
  cena_time: hhmm.nullable(),
  /** Ausente en apps anteriores: se conserva el valor guardado. */
  entreno_time: hhmm.nullable().optional(),
});

export const pushRoutes = new Hono<AppEnv>();

pushRoutes.get('/settings', async (c) => {
  const db = scoped(c.env.DB, c.var.userId);
  const vapid = vapidConfig(c.env);
  const sub = await db.first<{ n: number }>('SELECT count(*) AS n FROM push_subscriptions WHERE user_id = :uid');
  const row = await db.first<{
    enabled: number;
    desayuno_time: string | null;
    comida_time: string | null;
    cena_time: string | null;
    entreno_time: string | null;
  }>('SELECT enabled, desayuno_time, comida_time, cena_time, entreno_time FROM meal_reminders WHERE user_id = :uid');

  const count = sub?.n ?? 0;
  return c.json({
    configured: Boolean(vapid),
    vapidPublicKey: vapid?.publicKey ?? null,
    subscribed: count > 0,
    subscriptions: count,
    reminders: row
      ? {
          enabled: Boolean(row.enabled),
          desayuno_time: row.desayuno_time,
          comida_time: row.comida_time,
          cena_time: row.cena_time,
          entreno_time: row.entreno_time,
        }
      : { ...DEFAULT_REMINDERS, entreno_time: null },
  });
});

pushRoutes.post('/subscribe', async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = subscribeInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);

  const db = scoped(c.env.DB, c.var.userId);
  const now = new Date().toISOString();
  const { endpoint, keys } = input.data;

  const others = await db.first<{ n: number }>(
    'SELECT count(*) AS n FROM push_subscriptions WHERE user_id = :uid AND endpoint != ?',
    endpoint,
  );
  if ((others?.n ?? 0) >= MAX_PUSH_SUBSCRIPTIONS) {
    return c.json({ error: 'limite_suscripciones' }, 400);
  }

  await c.env.DB.batch([
    db.stmt(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
       VALUES (?, :uid, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth`,
      newId(),
      endpoint,
      keys.p256dh,
      keys.auth,
    ),
    db.stmt('INSERT OR IGNORE INTO meal_reminders (user_id, updated_at) VALUES (:uid, ?)', now),
  ]);

  return c.json({ ok: true }, 201);
});

pushRoutes.post('/unsubscribe', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const input = unsubscribeInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);

  const db = scoped(c.env.DB, c.var.userId);
  if (input.data.endpoint) {
    await db.run('DELETE FROM push_subscriptions WHERE user_id = :uid AND endpoint = ?', input.data.endpoint);
  } else {
    await db.run('DELETE FROM push_subscriptions WHERE user_id = :uid');
  }
  return c.json({ ok: true });
});

pushRoutes.post('/reminders', async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = remindersInput.safeParse(body);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);

  const db = scoped(c.env.DB, c.var.userId);
  const now = new Date().toISOString();
  const { enabled, desayuno_time, comida_time, cena_time, entreno_time } = input.data;

  await db.run(
    `INSERT INTO meal_reminders (user_id, enabled, desayuno_time, comida_time, cena_time, entreno_time, updated_at)
     VALUES (:uid, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       enabled = excluded.enabled,
       desayuno_time = excluded.desayuno_time,
       comida_time = excluded.comida_time,
       cena_time = excluded.cena_time,
${entreno_time === undefined ? '' : '       entreno_time = excluded.entreno_time,\n'}       updated_at = excluded.updated_at`,
    enabled ? 1 : 0,
    desayuno_time,
    comida_time,
    cena_time,
    entreno_time ?? null,
    now,
  );

  return c.json({
    enabled,
    desayuno_time,
    comida_time,
    cena_time,
    ...(entreno_time === undefined ? {} : { entreno_time }),
  });
});

pushRoutes.post('/test', async (c) => {
  const vapid = vapidConfig(c.env);
  if (!vapid) return c.json({ error: 'push_no_configurado' }, 503);
  if (!allowPushTest(c.var.userId)) return c.json({ error: 'demasiadas_solicitudes' }, 429);

  const db = scoped(c.env.DB, c.var.userId);
  const subs = await db.all<PushSubscriptionRow>(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = :uid',
  );
  if (subs.length === 0) return c.json({ error: 'sin_suscripcion' }, 400);

  let sent = 0;
  for (const sub of subs) {
    try {
      const res = await sendWebPush(
        sub,
        {
          title: 'Recordatorios de Tali Fitness activos',
          body: 'Así te avisaremos si olvidas apuntar una comida.',
          url: '/comida/nueva',
          tag: 'brazada-test',
        },
        vapid,
      );
      if (res.gone) {
        await db.run('DELETE FROM push_subscriptions WHERE user_id = :uid AND endpoint = ?', sub.endpoint);
      } else if (res.ok) {
        sent++;
      }
    } catch (err) {
      console.error('push test error', err);
    }
  }

  return c.json({ sent });
});

export { runMealReminders };
