import { Hono } from 'hono';
import type { AppEnv } from './env';
import { addDays } from '../shared/dates';
import type { AiSpendDay, ErrorGroup, StatusReport } from '../shared/status';
import { aiBudgetUsd } from './ai/budget';
import { CLIENT_ERRORS_RETENTION_DAYS, SERVER_APP } from './client-errors';
import { photoStatus } from './photo-copy';
import { onlyReviewers } from './foods/review';

const SPEND_DAYS = 14;
const MAX_GROUPS = 50;

export const statusRoutes = new Hono<AppEnv>();

/** Gasto de IA y errores recientes de toda la app. Ninguna de las dos tablas guarda de quién son. */
statusRoutes.get('/', onlyReviewers, async (c) => {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const [spend, groups, recent] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT day, cost_usd, runs FROM ai_spend_daily WHERE day > ? ORDER BY day DESC').bind(
      addDays(day, -SPEND_DAYS),
    ),
    // Con MAX(at), SQLite toma `stack` de la fila más reciente del grupo.
    c.env.DB.prepare(
      `SELECT message, route, CASE WHEN app = ?1 THEN 'servidor' ELSE 'app' END AS source,
              COUNT(*) AS n, MAX(at) AS last_at, stack
         FROM client_errors WHERE at > ?2 GROUP BY message, route, source ORDER BY last_at DESC LIMIT ${MAX_GROUPS}`,
    ).bind(SERVER_APP, ago(CLIENT_ERRORS_RETENTION_DAYS * 86_400_000)),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM client_errors WHERE at > ?').bind(ago(86_400_000)),
  ]);
  const days = spend!.results as AiSpendDay[];
  const today = days.find((d) => d.day === day) ?? { day, cost_usd: 0, runs: 0 };
  const budget_usd = aiBudgetUsd(c.env);
  return c.json({
    ai: { budget_usd, paused: today.cost_usd >= budget_usd, today, days },
    errors: { last_24h: (recent!.results[0] as { n: number }).n, groups: groups!.results as ErrorGroup[] },
    photos: await photoStatus(c.env),
  } satisfies StatusReport);
});
