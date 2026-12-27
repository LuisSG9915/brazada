import type { Env } from '../env';
import { dayEntryOf } from '../../shared/plan';
import { loadDayTraining } from '../training/day-plan';
import { loadTrainingProfile } from '../training/routes';
import { localDate, weekOf } from '../../shared/dates';
import { sendWebPush, type PushPayload, type PushSubscriptionRow, type VapidConfig } from './webpush';

export const REMINDER_SLOTS = ['desayuno', 'comida', 'cena'] as const;
export type ReminderSlot = (typeof REMINDER_SLOTS)[number];

/** Ventanas locales para push contextuales F5a (minutos desde medianoche). */
const DAY_CLOSE_FROM_MIN = 19 * 60 + 30; // 19:30
const DAY_CLOSE_TO_MIN = 20 * 60 + 30; // 20:30
const DAY_CLOSE_MIN_MISSING_PROTEIN_G = 25;

const TDEE_FRIDAY_FROM_MIN = 8 * 60 + 30; // 08:30
const TDEE_FRIDAY_TO_MIN = 9 * 60 + 30; // 09:30

export const DEFAULT_REMINDERS = {
  enabled: true,
  desayuno_time: '11:00',
  comida_time: '16:00',
  cena_time: '21:30',
} as const;

export type PushAction = {
  action: string;
  title: string;
  url?: string;
};

export type ReminderPushPayload = PushPayload & {
  actions?: PushAction[];
};

const SLOT_MESSAGES: Record<ReminderSlot, ReminderPushPayload> = {
  desayuno: {
    title: '¿Ya desayunaste?',
    body: 'No has apuntado tu desayuno de hoy. Toca para registrarlo en segundos.',
    url: '/comida/nueva?slot=desayuno',
    tag: 'brazada-meal-desayuno',
    actions: [
      { action: 'log_meal', title: 'Registrar desayuno', url: '/comida/nueva?slot=desayuno' },
      { action: 'log_water', title: '+250 ml agua', url: '/?quick=water' },
    ],
  },
  comida: {
    title: '¿Te faltó apuntar la comida?',
    body: 'Aún no registras tu comida de hoy. Toca para apuntarla.',
    url: '/comida/nueva?slot=comida',
    tag: 'brazada-meal-comida',
    actions: [
      { action: 'log_meal', title: 'Registrar comida', url: '/comida/nueva?slot=comida' },
      { action: 'log_water', title: '+250 ml agua', url: '/?quick=water' },
    ],
  },
  cena: {
    title: '¿Ya cenaste?',
    body: 'No has apuntado tu cena de hoy. Toca para cerrar tu día.',
    url: '/comida/nueva?slot=cena',
    tag: 'brazada-meal-cena',
    actions: [
      { action: 'log_meal', title: 'Registrar cena', url: '/comida/nueva?slot=cena' },
      { action: 'log_water', title: '+250 ml agua', url: '/?quick=water' },
    ],
  },
};

const TRAINING_MESSAGE: ReminderPushPayload = {
  title: 'Hoy toca entrenar',
  body: '¿Empezamos? Toca para ver tu sesión.',
  url: '/entreno/sugerido',
  tag: 'brazada-entreno',
};

/** Modo suave (tamizaje alimentario positivo): sin invitación a registrar comida, proteína ni peso. */
const GENTLE_MESSAGE: ReminderPushPayload = {
  title: 'Tali Fitness',
  body: '¿Cómo vas hoy? Toca para abrir tu espacio.',
  url: '/',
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

type UserReminderSubRow = {
  user_id: string;
  tz: string | null;
  enabled: number | null;
  desayuno_time: string | null;
  comida_time: string | null;
  cena_time: string | null;
  entreno_time: string | null;
  gentle: number | null;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type UserWithSubs = {
  user_id: string;
  tz: string | null;
  enabled: number | null;
  desayuno_time: string | null;
  comida_time: string | null;
  cena_time: string | null;
  entreno_time: string | null;
  gentle: boolean;
  subs: PushSubscriptionRow[];
};

function weekdayMon0(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export async function runMealReminders(
  env: Env,
  now = new Date(),
  sendFn: typeof sendWebPush = sendWebPush,
): Promise<{ checkedUsers: number; sent: number; pruned: number }> {
  const vapid = vapidConfig(env);
  if (!vapid) return { checkedUsers: 0, sent: 0, pruned: 0 };

  const rows = (
    await env.DB.prepare(
      `SELECT u.id AS user_id, u.tz,
              mr.enabled, mr.desayuno_time, mr.comida_time, mr.cena_time, mr.entreno_time,
              p.ed_screen_positive AS gentle,
              ps.endpoint, ps.p256dh, ps.auth
         FROM users u
         JOIN push_subscriptions ps ON ps.user_id = u.id
         LEFT JOIN meal_reminders mr ON mr.user_id = u.id
         LEFT JOIN profiles p ON p.user_id = u.id`,
    ).all<UserReminderSubRow>()
  ).results;

  const userMap = new Map<string, UserWithSubs>();
  for (const r of rows) {
    let entry = userMap.get(r.user_id);
    if (!entry) {
      entry = {
        user_id: r.user_id,
        tz: r.tz,
        enabled: r.enabled,
        desayuno_time: r.desayuno_time,
        comida_time: r.comida_time,
        cena_time: r.cena_time,
        entreno_time: r.entreno_time,
        gentle: r.gentle === 1,
        subs: [],
      };
      userMap.set(r.user_id, entry);
    }
    entry.subs.push({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth });
  }
  const users = [...userMap.values()];

  let sent = 0;
  let pruned = 0;
  const nowIso = now.toISOString();

  async function deliverAndLog(
    u: UserWithSubs,
    today: string,
    slot: string,
    payload: ReminderPushPayload,
    prunedEndpoints: Set<string>,
  ) {
    let anyOk = false;
    for (const sub of u.subs) {
      if (prunedEndpoints.has(sub.endpoint)) continue;
      try {
        const res = await sendFn(sub, payload, vapid!);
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

  for (const u of users) {
    if (u.enabled === 0 || u.subs.length === 0) continue;
    const tz = u.tz || 'America/Mexico_City';
    const today = localDate(nowIso, tz);
    const nowMin = localMinutes(now, tz);

    const hasRow = u.enabled != null;
    const prunedEndpoints = new Set<string>();

    for (const slot of REMINDER_SLOTS) {
      const col = `${slot}_time` as const;
      const targetStr = hasRow ? u[col] : DEFAULT_REMINDERS[col];
      const targetMin = hhmmToMin(targetStr);
      if (targetMin == null || nowMin < targetMin || nowMin >= targetMin + 60) continue;

      const [loggedMealRes, alreadySentRes] = await env.DB.batch([
        env.DB.prepare(
          'SELECT 1 FROM meals WHERE user_id = ? AND local_date = ? AND slot = ? AND deleted_at IS NULL LIMIT 1',
        ).bind(u.user_id, today, slot),
        env.DB.prepare('SELECT 1 FROM reminder_logs WHERE user_id = ? AND local_date = ? AND slot = ?').bind(
          u.user_id,
          today,
          slot,
        ),
      ]);
      if (loggedMealRes.results.length > 0 || alreadySentRes.results.length > 0) continue;

      await deliverAndLog(
        u,
        today,
        slot,
        u.gentle ? { ...GENTLE_MESSAGE, tag: SLOT_MESSAGES[slot].tag } : SLOT_MESSAGES[slot],
        prunedEndpoints,
      );
    }

    // Entreno: solo los días planeados y si aún no hay ninguno registrado. Apagado mientras no se elija una hora.
    const trainMin = hhmmToMin(u.entreno_time);
    if (trainMin != null && nowMin >= trainMin && nowMin < trainMin + 60) {
      const [trained, alreadySent] = await env.DB.batch([
        env.DB.prepare(
          'SELECT 1 FROM workouts WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL LIMIT 1',
        ).bind(u.user_id, today),
        env.DB.prepare("SELECT 1 FROM reminder_logs WHERE user_id = ? AND local_date = ? AND slot = 'entreno'").bind(
          u.user_id,
          today,
        ),
      ]);
      if (trained.results.length === 0 && alreadySent.results.length === 0) {
        const training = await loadDayTraining(env.DB, u.user_id, today, await loadTrainingProfile(env.DB, u.user_id));
        if (training && dayEntryOf(training)?.activity !== 'descanso') {
          await deliverAndLog(
            u,
            today,
            'entreno',
            { ...TRAINING_MESSAGE, url: training.kind === 'program' ? '/plan' : '/entreno/sugerido' },
            prunedEndpoints,
          );
        }
      }
    }

    // Modo suave: los avisos de proteína faltante y de pesaje no se envían.
    if (u.gentle) continue;

    // Push contextual F5a: cierre de día (~19:30 local) si ya registró al menos 1 comida hoy y le faltan >= 25 g de proteína.
    if (nowMin >= DAY_CLOSE_FROM_MIN && nowMin < DAY_CLOSE_TO_MIN) {
      const [alreadyRes, dayStatsRes, targetRes, profileRes, weightRes] = await env.DB.batch([
        env.DB.prepare("SELECT 1 FROM reminder_logs WHERE user_id = ? AND local_date = ? AND slot = 'cierre_dia'").bind(
          u.user_id,
          today,
        ),
        env.DB.prepare(
          `SELECT COUNT(DISTINCT m.id) AS meal_count, COALESCE(SUM(mi.protein_g), 0) AS protein_g
             FROM meals m
             LEFT JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = m.user_id AND mi.deleted_at IS NULL
            WHERE m.user_id = ? AND m.local_date = ? AND m.deleted_at IS NULL`,
        ).bind(u.user_id, today),
        env.DB.prepare('SELECT protein_g FROM daily_targets WHERE user_id = ? AND local_date = ?').bind(
          u.user_id,
          today,
        ),
        env.DB.prepare('SELECT protein_g_per_kg FROM profiles WHERE user_id = ?').bind(u.user_id),
        env.DB.prepare(
          `SELECT weight_kg FROM body_metrics
            WHERE user_id = ? AND local_date <= ? AND deleted_at IS NULL AND weight_kg IS NOT NULL
            ORDER BY local_date DESC, updated_at DESC LIMIT 1`,
        ).bind(u.user_id, today),
      ]);
      if (alreadyRes.results.length === 0) {
        const dayStats = dayStatsRes.results[0] as { meal_count: number; protein_g: number } | undefined;
        const targetRow = targetRes.results[0] as { protein_g: number | null } | undefined;
        const profileRow = profileRes.results[0] as { protein_g_per_kg: number | null } | undefined;
        const weightRow = weightRes.results[0] as { weight_kg: number | null } | undefined;
        const targetProtein =
          targetRow?.protein_g != null
            ? targetRow.protein_g
            : profileRow?.protein_g_per_kg != null && weightRow?.weight_kg != null
              ? Math.round(profileRow.protein_g_per_kg * weightRow.weight_kg)
              : null;
        const missing = targetProtein != null ? targetProtein - (dayStats?.protein_g ?? 0) : 0;
        if ((dayStats?.meal_count ?? 0) > 0 && missing >= DAY_CLOSE_MIN_MISSING_PROTEIN_G) {
          await deliverAndLog(
            u,
            today,
            'cierre_dia',
            {
              title: 'Cierre de día',
              body: `Te faltan ${Math.round(missing)} g de proteína para cerrar tu meta de hoy.`,
              url: '/comida/nueva?slot=cena',
              tag: 'brazada-cierre-dia',
              actions: [
                { action: 'close_day', title: 'Cerrar día', url: '/cerrar-dia' },
                { action: 'log_meal', title: 'Registrar cena', url: '/comida/nueva?slot=cena' },
              ],
            },
            prunedEndpoints,
          );
        }
      }
    }

    // Push contextual F5a: calibración TDEE viernes (~08:30 local) si lleva exactamente 1 pesaje esta semana.
    if (weekdayMon0(today) === 4 && nowMin >= TDEE_FRIDAY_FROM_MIN && nowMin < TDEE_FRIDAY_TO_MIN) {
      const weekStart = weekOf(today)[0];
      const [alreadyRes, weighRes] = await env.DB.batch([
        env.DB.prepare(
          "SELECT 1 FROM reminder_logs WHERE user_id = ? AND local_date = ? AND slot = 'tdee_viernes'",
        ).bind(u.user_id, today),
        env.DB.prepare(
          `SELECT COUNT(DISTINCT local_date) AS n
             FROM body_metrics
            WHERE user_id = ? AND deleted_at IS NULL AND weight_kg IS NOT NULL
              AND local_date BETWEEN ? AND ?`,
        ).bind(u.user_id, weekStart, today),
      ]);
      const weighIns = (weighRes.results[0] as { n: number } | undefined)?.n ?? 0;
      if (alreadyRes.results.length === 0 && weighIns === 1) {
        await deliverAndLog(
          u,
          today,
          'tdee_viernes',
          {
            title: 'Un pesaje más esta semana',
            body: 'Llevas 1 pesaje esta semana; registra otro para calibrar tu gasto semanal.',
            url: '/progreso',
            tag: 'brazada-tdee-viernes',
            actions: [{ action: 'log_weight', title: 'Registrar peso', url: '/progreso' }],
          },
          prunedEndpoints,
        );
      }
    }
  }

  return { checkedUsers: users.length, sent, pruned };
}
