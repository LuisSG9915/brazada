import { z } from 'zod';
import type { Env } from '../env';
import { hasHealthConsent } from '../consent';
import type { AiProvider } from '../ai/provider';
import { aiQuota, runAi } from '../ai/run';
import { computeAcwr, type WorkoutHistoryRow } from '../../shared/readiness';
import { addDays, localDate } from '../../shared/dates';
import { weekdayIndex } from '../../shared/training-profile';
import { weekReview, weekPushBody, type WeekReview, type WeeklyReviewExtras } from '../../shared/weekly-review';
import { scoped } from '../db/scoped';
import { loadProgress } from '../progress/routes';
import { localMinutes, vapidConfig } from './reminders';
import { sendWebPush, type PushSubscriptionRow } from './webpush';

/** Carga métricas semanales adicionales (sueño promedio y metros nadados) desde D1. */
export async function loadWeeklyReviewExtras(db: D1Database, userId: string, end: string): Promise<WeeklyReviewExtras> {
  const q = scoped(db, userId);
  const start = addDays(end, -6);
  const [sleepRes, swimRes, waistRes] = await db.batch([
    q.stmt(
      `SELECT AVG(sleep_h) AS avg_sleep_h FROM wellness
        WHERE user_id = :uid AND deleted_at IS NULL AND sleep_h IS NOT NULL AND local_date BETWEEN ? AND ?`,
      start,
      end,
    ),
    q.stmt(
      `SELECT COALESCE(SUM(distance_m), 0) AS swim_m FROM workouts
        WHERE user_id = :uid AND deleted_at IS NULL AND kind = 'swim' AND local_date BETWEEN ? AND ?`,
      start,
      end,
    ),
    q.stmt(
      `SELECT
         (SELECT waist_cm FROM body_metrics
           WHERE user_id = :uid AND deleted_at IS NULL AND waist_cm IS NOT NULL AND local_date BETWEEN ? AND ?
           ORDER BY local_date DESC, updated_at DESC LIMIT 1) AS waist_now,
         (SELECT waist_cm FROM body_metrics
           WHERE user_id = :uid AND deleted_at IS NULL AND waist_cm IS NOT NULL AND local_date < ?
           ORDER BY local_date DESC, updated_at DESC LIMIT 1) AS waist_base`,
      start,
      end,
      start,
    ),
  ]);
  const sleepRow = sleepRes.results[0] as { avg_sleep_h: number | null } | undefined;
  const swimRow = swimRes.results[0] as { swim_m: number | null } | undefined;
  const waistRow = waistRes.results[0] as { waist_now: number | null; waist_base: number | null } | undefined;
  return {
    avg_sleep_h: sleepRow?.avg_sleep_h ?? null,
    swim_m: swimRow?.swim_m ?? 0,
    waist_delta_cm:
      waistRow?.waist_now != null && waistRow?.waist_base != null ? waistRow.waist_now - waistRow.waist_base : null,
  };
}

/** Carga la revisión semanal completa (progreso + sueño + natación + tendencia EMA). */
export async function loadWeeklyReview(db: D1Database, userId: string, end: string): Promise<WeekReview> {
  const [progress, extras] = await Promise.all([
    loadProgress(db, userId, end),
    loadWeeklyReviewExtras(db, userId, end),
  ]);
  return weekReview(progress, { ...extras, today: end });
}

/** Hay algo que contar: comidas o entrenos. */
const hasWeekData = (r: WeekReview): boolean => r.loggedDays > 0 || r.workouts > 0;

const narrativeSchema = z.object({ lines: z.array(z.string().trim().min(1).max(220)).length(3) });

const NARRATIVE_SYSTEM = `Eres el coach de una app de natación, fuerza y nutrición en México. Con los datos de la semana escribe EXACTAMENTE 3 líneas accionables en español, cálidas y concretas, sin culpar.
Responde SOLO JSON: {"lines":["…","…","…"]}
Usa solo los datos presentes; un null significa que no hay dato y no se menciona. No des consejo médico.`;

/** Datos de la semana para la narrativa: peso EMA, TDEE, sueño/VFC, ACWR y SWOLF. */
async function narrativeData(db: D1Database, userId: string, end: string) {
  const q = scoped(db, userId);
  const start = addDays(end, -6);
  const [progress, extras] = await Promise.all([
    loadProgress(db, userId, end),
    loadWeeklyReviewExtras(db, userId, end),
  ]);
  const tz = await q.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
  const today = localDate(new Date().toISOString(), tz?.tz ?? 'America/Mexico_City');
  const review = weekReview(progress, { ...extras, today });
  const hrv = await q.first<{ week: number | null; base: number | null }>(
    `SELECT AVG(CASE WHEN local_date >= ? THEN hrv_ms END) AS week, AVG(hrv_ms) AS base FROM wellness
      WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?`,
    start,
    addDays(end, -27),
    end,
  );
  const workouts = await q.all<WorkoutHistoryRow & { swolf: number | null }>(
    `SELECT local_date, kind, rpe, duration_min, load_srpe, distance_m, swolf FROM workouts
      WHERE user_id = :uid AND deleted_at IS NULL AND local_date BETWEEN ? AND ?`,
    addDays(end, -27),
    end,
  );
  const swolf = (from: string, to: string) => {
    const v = workouts
      .filter((w) => w.kind === 'swim' && w.swolf != null && w.local_date >= from && w.local_date <= to)
      .map((w) => w.swolf!);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
  };
  return {
    hasData: hasWeekData(review),
    data: {
      dias_registrados: review.loggedDays || null,
      entrenos: review.workouts,
      metros_nadados: review.swim_m,
      kcal_promedio: review.avgKcal,
      proteina_promedio_g: review.avgProtein,
      peso_tendencia_kg: review.weight_ema_kg,
      cambio_peso_kg: review.weight_delta_kg,
      gasto_estimado_kcal: review.loggedDays ? (progress.tdee_status?.tdee_kcal ?? null) : null,
      sueno_promedio_h: review.avg_sleep_h,
      vfc_semana_ms: hrv?.week != null ? Math.round(hrv.week) : null,
      vfc_base_ms: hrv?.base != null ? Math.round(hrv.base) : null,
      acwr: computeAcwr(workouts, addDays(end, 1)).acwr,
      swolf_semana: swolf(start, end),
      swolf_previo: swolf(addDays(end, -27), addDays(start, -1)),
    },
  };
}

async function edPositive(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT ed_screen_positive FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ ed_screen_positive: number | null }>();
  return row?.ed_screen_positive === 1;
}

/** Un intento sin respuesta más viejo que esto se da por muerto y se puede reclamar otra vez. */
const CLAIM_STALE_MS = 2 * 60 * 1000;

/**
 * Narrativa dominical con IA: una sola llamada a la vez por semana y usuario (el intento se anota antes de llamar).
 * Sin consentimiento de salud, o con tamizaje alimentario positivo, no se envía nada a la IA.
 * Si la IA falla se borra el intento, para reintentar en la siguiente apertura. Null = usar el texto determinista.
 */
export async function aiWeeklyReview(
  env: Env,
  userId: string,
  end: string,
  provider?: AiProvider,
): Promise<string[] | null> {
  // Entre semana se muestra la del domingo anterior; se genera el domingo, o el lunes si nadie abrió a tiempo.
  const sunday = addDays(end, weekdayIndex(end) === 6 ? 0 : -(weekdayIndex(end) + 1));
  const q = scoped(env.DB, userId);
  if (!(await hasHealthConsent(env.DB, userId)) || (await edPositive(env.DB, userId))) return null;
  const read = async () => {
    const row = await q.first<{ output: string; created_at: string }>(
      `SELECT output, created_at FROM suggestions WHERE user_id = :uid AND kind = 'weekly_review_ai' AND for_date = ?`,
      sunday,
    );
    if (!row) return undefined;
    // Intento en curso: null; intento colgado (el worker murió a medias): se puede reclamar.
    if (row.output === '') return Date.parse(row.created_at) > Date.now() - CLAIM_STALE_MS ? null : undefined;
    const parsed = narrativeSchema.safeParse(JSON.parse(row.output || 'null'));
    return parsed.success ? parsed.data.lines : null;
  };
  const cached = await read();
  if (cached !== undefined) return cached;
  if ((sunday !== end && weekdayIndex(end) !== 0) || (await aiQuota(env, userId)).exceeded) return null;

  const { hasData, data } = await narrativeData(env.DB, userId, sunday);
  if (!hasData) return null;
  // El id fijo por usuario y semana hace que dos aperturas simultáneas solo llamen una vez.
  const id = `wr_${userId}_${sunday}`;
  const nowMs = Date.now();
  const claim = await q.run(
    `INSERT INTO suggestions (id, user_id, for_date, kind, input, output, accepted, created_at)
     VALUES (?, :uid, ?, 'weekly_review_ai', ?, '', NULL, ?)
     ON CONFLICT(id) DO UPDATE SET input = excluded.input, created_at = excluded.created_at
       WHERE suggestions.output = '' AND suggestions.created_at < ?`,
    id,
    sunday,
    JSON.stringify(data),
    new Date(nowMs).toISOString(),
    new Date(nowMs - CLAIM_STALE_MS).toISOString(),
  );
  if (!claim.meta.changes) return null;

  const res = await runAi(
    { env, userId, kind: 'weekly_review', provider },
    { system: NARRATIVE_SYSTEM, user: JSON.stringify(data) },
    narrativeSchema,
    ['strong'],
  );
  if (!res.ok) {
    await q.run(`DELETE FROM suggestions WHERE id = ? AND user_id = :uid AND output = ''`, id);
    return null;
  }
  await q.run(`UPDATE suggestions SET output = ? WHERE id = ? AND user_id = :uid`, JSON.stringify(res.data), id);
  return res.data.lines;
}

/** Domingo local entre estas horas (minutos desde medianoche): 20:00–21:00. */
const FROM_MIN = 20 * 60;
const TO_MIN = 21 * 60;
const DEFAULT_TZ = 'America/Mexico_City';

/**
 * En la Tierra los husos van de UTC-12 a UTC+14: domingo 20:00–21:00 local solo puede
 * ocurrir entre domingo 06:00 UTC (UTC+14) y lunes 08:59 UTC (UTC-12).
 */
export function isSundayWindowPossibleUtc(now: Date): boolean {
  const day = now.getUTCDay(); // 0 = domingo, 1 = lunes
  const hour = now.getUTCHours();
  return (day === 0 && hour >= 6) || (day === 1 && hour < 9);
}

/** Avisa la revisión dominical una vez por semana, solo a quien registró algo esa semana. */
export async function runWeeklyReview(
  env: Env,
  now = new Date(),
  sendFn: typeof sendWebPush = sendWebPush,
): Promise<{ sent: number; pruned: number }> {
  const vapid = vapidConfig(env);
  if (!vapid) return { sent: 0, pruned: 0 };
  if (!isSundayWindowPossibleUtc(now)) return { sent: 0, pruned: 0 };

  const nowIso = now.toISOString();
  const tzRows = (
    await env.DB.prepare(
      `SELECT DISTINCT COALESCE(u.tz, ?) AS tz
       FROM users u
       JOIN push_subscriptions ps ON ps.user_id = u.id
       LEFT JOIN meal_reminders mr ON mr.user_id = u.id
      WHERE COALESCE(mr.enabled, 1) = 1`,
    )
      .bind(DEFAULT_TZ)
      .all<{ tz: string }>()
  ).results;

  const matchingTzs = tzRows
    .map((r) => r.tz)
    .filter((tz) => {
      const today = localDate(nowIso, tz);
      const min = localMinutes(now, tz);
      return weekdayIndex(today) === 6 && min >= FROM_MIN && min < TO_MIN;
    });
  if (matchingTzs.length === 0) return { sent: 0, pruned: 0 };

  const placeholders = matchingTzs.map(() => '?').join(', ');
  const subRows = (
    await env.DB.prepare(
      `SELECT u.id AS user_id, COALESCE(u.tz, ?) AS tz, ps.endpoint, ps.p256dh, ps.auth
       FROM users u
       JOIN push_subscriptions ps ON ps.user_id = u.id
       LEFT JOIN meal_reminders mr ON mr.user_id = u.id
      WHERE COALESCE(mr.enabled, 1) = 1
        AND COALESCE(u.tz, ?) IN (${placeholders})`,
    )
      .bind(DEFAULT_TZ, DEFAULT_TZ, ...matchingTzs)
      .all<{
        user_id: string;
        tz: string;
        endpoint: string;
        p256dh: string;
        auth: string;
      }>()
  ).results;

  const userSubs = new Map<string, { tz: string; subs: PushSubscriptionRow[] }>();
  for (const r of subRows) {
    let entry = userSubs.get(r.user_id);
    if (!entry) {
      entry = { tz: r.tz, subs: [] };
      userSubs.set(r.user_id, entry);
    }
    entry.subs.push({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth });
  }

  let sent = 0,
    pruned = 0;
  for (const [userId, { tz, subs }] of userSubs) {
    const today = localDate(nowIso, tz);
    if (
      await env.DB.prepare('SELECT 1 FROM weekly_review_logs WHERE user_id = ? AND week_end = ?')
        .bind(userId, today)
        .first()
    )
      continue;

    const review = await loadWeeklyReview(env.DB, userId, today);
    if (!hasWeekData(review)) continue;
    const body = (await edPositive(env.DB, userId))
      ? 'Tu resumen está listo. Ábrelo cuando quieras.'
      : weekPushBody(review);

    let anyOk = false;
    for (const sub of subs) {
      try {
        const res = await sendFn(
          sub,
          { title: 'Tu semana en Tali Fitness', body, url: '/revision', tag: 'brazada-week' },
          vapid,
        );
        if (res.gone) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
            .bind(userId, sub.endpoint)
            .run();
          pruned++;
        } else if (res.ok) anyOk = true;
      } catch (err) {
        console.error('push weekly review error', userId, err);
      }
    }
    if (anyOk) {
      await env.DB.prepare('INSERT OR IGNORE INTO weekly_review_logs (user_id, week_end, sent_at) VALUES (?, ?, ?)')
        .bind(userId, today, nowIso)
        .run();
      sent++;
    }
  }
  return { sent, pruned };
}
