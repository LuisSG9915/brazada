import type { Env } from '../env';
import { localDate } from '../../shared/dates';
import { weekdayIndex } from '../../shared/training-profile';
import { weekReview, weekPushBody } from '../../shared/weekly-review';
import { loadProgress } from '../progress/routes';
import { localMinutes, vapidConfig } from './reminders';
import { sendWebPush, type PushSubscriptionRow } from './webpush';

/** Domingo local entre estas horas (minutos desde medianoche): 20:00–21:00. */
const FROM_MIN = 20 * 60;
const TO_MIN = 21 * 60;

/** Avisa la revisión dominical una vez por semana, solo a quien registró algo esa semana. */
export async function runWeeklyReview(
  env: Env, now = new Date(), sendFn: typeof sendWebPush = sendWebPush,
): Promise<{ sent: number; pruned: number }> {
  const vapid = vapidConfig(env);
  if (!vapid) return { sent: 0, pruned: 0 };
  const users = (await env.DB.prepare(
    `SELECT DISTINCT u.id AS user_id, u.tz FROM users u JOIN push_subscriptions ps ON ps.user_id = u.id
       LEFT JOIN meal_reminders mr ON mr.user_id = u.id WHERE COALESCE(mr.enabled, 1) = 1`,
  ).all<{ user_id: string; tz: string | null }>()).results;

  let sent = 0, pruned = 0;
  const nowIso = now.toISOString();
  for (const u of users) {
    const tz = u.tz || 'America/Mexico_City';
    const today = localDate(nowIso, tz);
    const min = localMinutes(now, tz);
    if (weekdayIndex(today) !== 6 || min < FROM_MIN || min >= TO_MIN) continue;
    if (await env.DB.prepare('SELECT 1 FROM weekly_review_logs WHERE user_id = ? AND week_end = ?').bind(u.user_id, today).first()) continue;

    const review = weekReview(await loadProgress(env.DB, u.user_id, today));
    if (review.loggedDays === 0) continue;

    const subs = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
      .bind(u.user_id).all<PushSubscriptionRow>()).results;
    let anyOk = false;
    for (const sub of subs) {
      try {
        const res = await sendFn(sub, { title: 'Tu semana en Brazada', body: weekPushBody(review), url: '/revision', tag: 'brazada-week' }, vapid);
        if (res.gone) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(u.user_id, sub.endpoint).run();
          pruned++;
        } else if (res.ok) anyOk = true;
      } catch (err) { console.error('push weekly review error', u.user_id, err); }
    }
    if (anyOk) {
      await env.DB.prepare('INSERT OR IGNORE INTO weekly_review_logs (user_id, week_end, sent_at) VALUES (?, ?, ?)').bind(u.user_id, today, nowIso).run();
      sent++;
    }
  }
  return { sent, pruned };
}
