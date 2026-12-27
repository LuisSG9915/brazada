import { Hono } from 'hono';
import type { AppEnv } from './env';
import { addDays } from '../shared/dates';
import { mondayOf } from '../shared/tdee';
import { UX_EVENTS, UX_MIN, isUxPair, type UxEvent, type UxReport } from '../shared/ux-events';
import { onlyReviewers } from './foods/review';

export const UX_RETENTION_DAYS = 180;
/** Tope por semana, evento y rango: un cliente en bucle no crece sin límite. */
const MAX_PER_ROW = 10_000;
const REPORT_WEEKS = 12;

const thisWeek = () => mondayOf(new Date().toISOString().slice(0, 10));

export const uxRoutes = new Hono<AppEnv>();

/** Requiere sesión (no es público) pero no guarda quién fue. La semana la pone el servidor. */
uxRoutes.post('/', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { event?: unknown; bucket?: unknown } | null;
  if (!isUxPair(body?.event, body?.bucket)) return c.json({ error: 'datos_invalidos' }, 400);
  await c.env.DB.prepare(
    `INSERT INTO ux_counters (week, event, bucket, n) VALUES (?, ?, ?, 1)
     ON CONFLICT(week, event, bucket) DO UPDATE SET n = n + 1 WHERE n < ${MAX_PER_ROW}`,
  )
    .bind(thisWeek(), body!.event, body!.bucket)
    .run();
  return c.body(null, 204);
});

uxRoutes.get('/report', onlyReviewers, async (c) => {
  const since = addDays(thisWeek(), -7 * (REPORT_WEEKS - 1));
  const { results } = await c.env.DB.prepare(
    'SELECT event, bucket, SUM(n) AS n FROM ux_counters WHERE week >= ? GROUP BY event, bucket',
  )
    .bind(since)
    .all<{ event: string; bucket: string; n: number }>();
  const total = new Map(results.map((r) => [`${r.event}|${r.bucket}`, r.n]));
  const rows = (Object.keys(UX_EVENTS) as UxEvent[]).flatMap((event) =>
    UX_EVENTS[event].map((bucket) => {
      const n = total.get(`${event}|${bucket}`) ?? 0;
      // El cero también se oculta: distinguirlo de 1–4 diría que alguien sí lo hizo.
      return { event, bucket: bucket as string, n: n < UX_MIN ? null : n };
    }),
  );
  return c.json({ since, rows } satisfies UxReport);
});
