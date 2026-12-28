import { hasHealthConsent, CONSENT_REQUIRED } from '../consent';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { isLocalDate, localDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import { SQL_NOW } from '../sync/apply';
import { createIngestToken, hasIngestToken, requireIngestToken, revokeIngestToken } from './token';
import type { LinkRow } from '../../shared/watch-link';
import { absorbLinked, mergeWatchWorkouts, unitedWatches } from '../workouts/merge';
import { requireRecentAuth } from '../auth/session';

const DEFAULT_TZ = 'America/Mexico_City';
const MAX_BODY_BYTES = 200_000;
/** Lo que el reloj puede cambiar de un entreno ya recibido. */
const WATCH_COLS = [
  'started_at',
  'duration_min',
  'moving_min',
  'distance_m',
  'avg_hr',
  'max_hr',
  'swolf',
  'kcal_device',
];

const iso = z.iso.datetime({ offset: true });
const workoutIn = z.object({
  external_id: z.string().min(1).max(100),
  type: z.string().min(1).max(30),
  start: iso,
  duration_s: z.number().positive().max(86_400),
  moving_s: z.number().positive().max(86_400).optional(),
  distance_m: z.number().min(0).max(500_000).optional(),
  avg_hr: z.number().int().min(30).max(250).optional(),
  max_hr: z.number().int().min(30).max(250).optional(),
  swolf: z.number().positive().max(200).optional(),
  kcal: z.number().min(0).max(10_000).optional(),
});
export const ingestInput = z.object({
  date: z.string().refine(isLocalDate),
  source: z
    .string()
    .regex(/^[a-z0-9_-]{1,30}$/)
    .default('bridge'),
  sleep: z
    .object({
      start: iso,
      end: iso,
      deep_min: z.number().min(0).max(1440).optional(),
      rem_min: z.number().min(0).max(1440).optional(),
      light_min: z.number().min(0).max(1440).optional(),
      awake_min: z.number().min(0).max(1440).optional(),
      awakenings: z.number().int().min(0).max(200).optional(),
      stages: z
        .array(z.tuple([z.enum(['awake', 'rem', 'light', 'deep']), iso, iso]))
        .max(400)
        .optional(),
    })
    .optional(),
  resting_hr: z.number().int().min(25).max(140).optional(),
  hrv_ms: z.number().min(1).max(300).optional(),
  spo2_pct: z.number().min(70).max(100).optional(),
  steps: z.number().int().min(0).max(200_000).optional(),
  active_kcal: z.number().min(0).max(15_000).optional(),
  weight_kg: z.number().min(20).max(400).optional(),
  workouts: z.array(workoutIn).max(50).default([]),
});
export type IngestInput = z.infer<typeof ingestInput>;

/** Tipo del puente → (kind, activity) de Tali Fitness. */
export function mapWorkoutType(type: string): { kind: 'swim' | 'gym' | 'other'; activity: string } {
  const t = type.toLowerCase();
  if (t.startsWith('swim')) return { kind: 'swim', activity: 'natacion' };
  if (t === 'strength' || t === 'gym') return { kind: 'gym', activity: 'fuerza' };
  if (t === 'run' || t === 'running') return { kind: 'other', activity: 'carrera' };
  if (t === 'walk' || t === 'walking') return { kind: 'other', activity: 'caminata' };
  if (t === 'bike' || t === 'cycling') return { kind: 'other', activity: 'bici' };
  // Exacto: 'americanFootball' y 'australianFootball' son otros deportes.
  if (t === 'soccer') return { kind: 'other', activity: 'futbol' };
  return { kind: 'other', activity: 'otro' };
}

const hhmmIn = (instant: string, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(instant),
  );
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export const ingestRoutes = new Hono<AppEnv>();
ingestRoutes.use('*', requireIngestToken);

/** Ingesta del puente del teléfono (spec §8). Idempotente por (user_id, source, external_id) en entrenos y por día en bienestar. */
export const handleIngest = async (c: Context<AppEnv>) => {
  if (!(await hasHealthConsent(c.env.DB, c.var.userId))) return c.json({ error: CONSENT_REQUIRED }, 403);
  const raw = await c.req.text();
  if (raw.length > MAX_BODY_BYTES) return c.json({ error: 'demasiado_grande' }, 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return c.json({ error: 'datos_invalidos' }, 400);
  }
  const input = ingestInput.safeParse(json);
  if (!input.success) return c.json({ error: 'datos_invalidos' }, 400);
  const d = input.data;
  const userId = c.var.userId;
  const db = c.env.DB;
  const tz =
    (await db.prepare('SELECT tz FROM users WHERE id = ?').bind(userId).first<{ tz: string }>())?.tz ?? DEFAULT_TZ;
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];

  const sleepH = d.sleep ? round((Date.parse(d.sleep.end) - Date.parse(d.sleep.start)) / 3_600_000) : null;
  if (d.sleep && !(sleepH! > 0 && sleepH! <= 16)) return c.json({ error: 'datos_invalidos' }, 400);
  const hasWellness = Boolean(d.sleep) || d.resting_hr != null || d.hrv_ms != null || d.spo2_pct != null;
  if (hasWellness) {
    // Un día de bienestar que la persona borró no resucita (misma regla que los entrenos). Lo capturado a mano no se pisa: el puente solo llena huecos, y actualiza lo que él mismo escribió antes. Sin cambios no escribe nada, y `updated_at` no se toca: un check-in hecho sin conexión antes de esta ingesta debe ganar.
    const fill = (col: string) =>
      `${col} = CASE WHEN instr(',' || wellness.manual_cols || ',', ',${col},') > 0 THEN wellness.${col} WHEN wellness.manual_cols IS NULL AND wellness.source = 'manual' THEN COALESCE(wellness.${col}, excluded.${col}) ELSE COALESCE(excluded.${col}, wellness.${col}) END`;
    const filled = (col: string) => fill(col).slice(col.length + 3);
    const cols = [
      'sleep_h',
      'bed_time',
      'wake_time',
      'resting_hr',
      'hrv_ms',
      'spo2_pct',
      'deep_min',
      'rem_min',
      'light_min',
      'awake_min',
      'awakenings',
      'sleep_stages',
    ];
    const sl = d.sleep;
    // Horas dormidas, no horas en la cama: se resta lo que el reloj marcó despierto.
    const asleepH = sleepH != null ? round(sleepH - (sl?.awake_min ?? 0) / 60) : null;
    const vals = [
      asleepH != null && asleepH > 0 ? asleepH : sleepH,
      sl ? hhmmIn(sl.start, tz) : null,
      sl ? hhmmIn(sl.end, tz) : null,
      d.resting_hr ?? null,
      d.hrv_ms ?? null,
      d.spo2_pct ?? null,
      sl?.deep_min ?? null,
      sl?.rem_min ?? null,
      sl?.light_min ?? null,
      sl?.awake_min ?? null,
      sl?.awakenings ?? null,
      sl?.stages?.length ? JSON.stringify(sl.stages) : null,
    ];
    stmts.push(
      db
        .prepare(
          `INSERT INTO wellness (user_id, local_date, ${cols.join(', ')}, source, updated_at, synced_at)
       VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?, ?, ${SQL_NOW})
       ON CONFLICT (user_id, local_date) DO UPDATE SET ${cols.map(fill).join(', ')},
         synced_at = ${SQL_NOW}
       WHERE wellness.deleted_at IS NULL AND (${cols.map((c) => `wellness.${c} IS NOT (${filled(c)})`).join(' OR ')})`,
        )
        .bind(userId, d.date, ...vals, d.source, now),
    );
  }

  for (const w of d.workouts) {
    const { kind, activity } = mapWorkoutType(w.type);
    // Un entreno que la persona borró no se resucita; uno vigente, o unido a uno de la app, se actualiza con los datos del reloj. `updated_at` no se toca:
    // si la persona lo corrigió sin conexión antes de esta ingesta, su corrección debe ganar.
    stmts.push(
      db
        .prepare(
          `INSERT INTO workouts (id, user_id, local_date, started_at, kind, activity, duration_min, moving_min, distance_m, avg_hr, max_hr, swolf,
                             kcal_device, source, external_id, updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${SQL_NOW})
       ON CONFLICT (user_id, source, external_id) DO UPDATE SET started_at = excluded.started_at, duration_min = excluded.duration_min,
         moving_min = excluded.moving_min, distance_m = excluded.distance_m, avg_hr = excluded.avg_hr, max_hr = excluded.max_hr,
         swolf = excluded.swolf, kcal_device = excluded.kcal_device, synced_at = ${SQL_NOW}
       WHERE (workouts.deleted_at IS NULL OR EXISTS (SELECT 1 FROM workouts o WHERE o.user_id = workouts.user_id AND o.watch_id = workouts.id AND o.deleted_at IS NULL))
         AND (${WATCH_COLS.map((c) => `workouts.${c} IS NOT excluded.${c}`).join(' OR ')})`,
        )
        .bind(
          newId(),
          userId,
          localDate(w.start, tz),
          w.start,
          kind,
          activity,
          round(w.duration_s / 60, 1),
          w.moving_s ? round(w.moving_s / 60, 1) : null,
          w.distance_m ?? null,
          w.avg_hr ?? null,
          w.max_hr ?? null,
          w.swolf ?? null,
          w.kcal ?? null,
          d.source,
          w.external_id,
          now,
        ),
    );
  }

  if (d.steps != null) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO daily_steps (user_id, local_date, steps, source, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, local_date) DO UPDATE SET steps = excluded.steps, source = excluded.source, updated_at = excluded.updated_at`,
        )
        .bind(userId, d.date, d.steps, d.source, now),
    );
  }

  if (d.active_kcal != null) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO daily_energy (user_id, local_date, active_kcal, source, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, local_date) DO UPDATE SET active_kcal = excluded.active_kcal, source = excluded.source, updated_at = excluded.updated_at`,
        )
        .bind(userId, d.date, d.active_kcal, d.source, now),
    );
  }

  if (d.weight_kg != null) {
    // Un pesaje a mano ese día manda; el id fijo por día hace la ingesta idempotente y respeta lo borrado.
    stmts.push(
      db
        .prepare(
          `INSERT INTO body_metrics (id, user_id, local_date, weight_kg, source, updated_at, synced_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ${SQL_NOW}
        WHERE NOT EXISTS (SELECT 1 FROM body_metrics WHERE user_id = ?2 AND local_date = ?3 AND source = 'manual'
                            AND weight_kg IS NOT NULL AND deleted_at IS NULL)
       ON CONFLICT (id) DO UPDATE SET weight_kg = excluded.weight_kg, updated_at = excluded.updated_at, synced_at = ${SQL_NOW}
       WHERE body_metrics.deleted_at IS NULL AND body_metrics.weight_kg IS NOT excluded.weight_kg`,
        )
        .bind(`hw_${userId}_${d.date}`, userId, d.date, round(d.weight_kg, 2), d.source, now),
    );
  }

  // Cómo estaban los ya unidos: así se sabe qué copió la app del reloj y qué corrigió la persona.
  const united: Map<string, LinkRow> = await unitedWatches(
    db,
    userId,
    d.source,
    d.workouts.map((w) => w.external_id),
  );
  if (stmts.length) await db.batch(stmts);
  if (united.size) await absorbLinked(db, userId, 'watch', [...united.keys()], { prev: united });
  // Entrenos del reloj: fusionarlos con la sesión guiada de la misma hora (síncrono, idempotente).
  const withStart = d.workouts.filter((w) => w.start).map((w) => localDate(w.start, tz));
  if (withStart.length) await mergeWatchWorkouts(db, userId, withStart);
  return c.json({ ok: true, wellness: hasWellness ? 1 : 0, workouts: d.workouts.length });
};
ingestRoutes.post('/health', handleIngest);

/** Misma ingesta con la sesión de la app (la envoltura Android/Health Connect no guarda el token). */
export const healthSyncRoutes = new Hono<AppEnv>();
healthSyncRoutes.post('/', handleIngest);

/** Gestión del token personal (con sesión, no con el token). */
export const ingestTokenRoutes = new Hono<AppEnv>();
ingestTokenRoutes.get('/', async (c) => c.json({ configured: await hasIngestToken(c.env.DB, c.var.userId) }));
ingestTokenRoutes.post('/', async (c) => {
  const denied = await requireRecentAuth(c);
  if (denied) return denied;
  return c.json({ token: await createIngestToken(c.env.DB, c.var.userId) }, 201);
});
ingestTokenRoutes.delete('/', async (c) => {
  await revokeIngestToken(c.env.DB, c.var.userId);
  return c.json({ ok: true });
});
