import type { Env } from '../env';
import { localDate } from '../../shared/dates';
import { sendWebPush, type PushPayload, type PushSubscriptionRow, type VapidConfig } from './webpush';

export const REMINDER_SLOTS = ['desayuno', 'comida', 'cena'] as const;
export type ReminderSlot = (typeof REMINDER_SLOTS)[number];

export const DEFAULT_REMINDERS = {
  enabled: true,
  desayuno_time: '11:00',
  comida_time: '16:00',
  cena_time: '21:30',
} as const;

const SLOT_MESSAGES: Record<ReminderSlot, PushPayload> = {
  desayuno: {
    title: '¿Ya desayunaste?',
    body: 'No has apuntado tu desayuno de hoy. Toca para registrarlo en segundos.',
    url: '/comida/nueva?slot=desayuno',
    tag: 'brazada-meal-desayuno',
  },
  comida: {
    title: '¿Te faltó apuntar la comida?',
    body: 'Aún no registras tu comida de hoy. Toca para apuntarla.',
    url: '/comida/nueva?slot=comida',
    tag: 'brazada-meal-comida',
  },
  cena: {
    title: '¿Ya cenaste?',
    body: 'No has apuntado tu cena de hoy. Toca para cerrar tu día.',
    url: '/comida/nueva?slot=cena',
    tag: 'brazada-meal-cena',
  },
};

export function vapidConfig(env: Env): VapidConfig | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT || 'mailto:codigos@lectal.app',
  };
}

export function localMinutes(now: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return hh * 60 + mm;
}

export function hhmmToMin(t: string | null | undefined): number | null {
  if (!t) return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

type UserReminderRow = {
  user_id: string;
  tz: string | null;
  enabled: number | null;
  desayuno_time: string | null;
  comida_time: string | null;
  cena_time: string | null;
};

export async function runMealReminders(
  env: Env,
  now = new Date(),
  sendFn: typeof sendWebPush = sendWebPush,
): Promise<{ checkedUsers: number; sent: number; pruned: number }> {
  const vapid = vapidConfig(env);
  if (!vapid) return { checkedUsers: 0, sent: 0, pruned: 0 };

  const users = (
    await env.DB.prepare(
      `SELECT DISTINCT u.id AS user_id, u.tz,
              mr.enabled, mr.desayuno_time, mr.comida_time, mr.cena_time
         FROM users u
         JOIN push_subscriptions ps ON ps.user_id = u.id
         LEFT JOIN meal_reminders mr ON mr.user_id = u.id`,
    ).all<UserReminderRow>()
  ).results;

  let sent = 0;
  let pruned = 0;
  const nowIso = now.toISOString();

  for (const u of users) {
    if (u.enabled === 0) continue;
    const tz = u.tz || 'America/Mexico_City';
    const today = localDate(nowIso, tz);
    const nowMin = localMinutes(now, tz);

    const subs = (
      await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
        .bind(u.user_id)
        .all<PushSubscriptionRow>()
    ).results;
    if (subs.length === 0) continue;

    const hasRow = u.enabled != null;
    const prunedEndpoints = new Set<string>();

    for (const slot of REMINDER_SLOTS) {
      const col = `${slot}_time` as const;
      const targetStr = hasRow ? u[col] : DEFAULT_REMINDERS[col];
      const targetMin = hhmmToMin(targetStr);
      if (targetMin == null || nowMin < targetMin || nowMin >= targetMin + 60) continue;

      const loggedMeal = await env.DB.prepare(
        'SELECT 1 FROM meals WHERE user_id = ? AND local_date = ? AND slot = ? AND deleted_at IS NULL LIMIT 1',
      )
        .bind(u.user_id, today, slot)
        .first();
      if (loggedMeal) continue;

      const alreadySent = await env.DB.prepare(
        'SELECT 1 FROM reminder_logs WHERE user_id = ? AND local_date = ? AND slot = ?',
      )
        .bind(u.user_id, today, slot)
        .first();
      if (alreadySent) continue;

      let anyOk = false;
      for (const sub of subs) {
        if (prunedEndpoints.has(sub.endpoint)) continue;
        try {
          const res = await sendFn(sub, SLOT_MESSAGES[slot], vapid);
          if (res.gone) {
            await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
              .bind(u.user_id, sub.endpoint)
              .run();
            prunedEndpoints.add(sub.endpoint);
            pruned++;
          } else if (res.ok) {
            anyOk = true;
          }
        } catch (err) {
          console.error('push reminder error', u.user_id, slot, err);
        }
      }

      if (anyOk) {
        await env.DB.prepare(
          'INSERT OR IGNORE INTO reminder_logs (user_id, local_date, slot, sent_at) VALUES (?, ?, ?, ?)',
        )
          .bind(u.user_id, today, slot, nowIso)
          .run();
        sent++;
      }
    }
  }

  return { checkedUsers: users.length, sent, pruned };
}
