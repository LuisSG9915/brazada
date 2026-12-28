import type { Env } from '../env';

/** Tope diario (USD) si falta `AI_DAILY_BUDGET_USD` o no es un número válido: ante la duda, hay tope. */
export const DEFAULT_AI_BUDGET_USD = 1;
/** Lo que se suma cuando no se sabe cuánto costó (error o sin tokens): prudente, porque el proveedor pudo cobrarlo. */
export const UNKNOWN_RUN_USD = 0.005;
/** Un dictado: unos 2 minutos de audio con Whisper. */
export const TRANSCRIBE_RUN_USD = 0.001;

const utcDay = () => new Date().toISOString().slice(0, 10);

/** Tope diario de gasto en IA de toda la app. 0 la apaga. */
export function aiBudgetUsd(env: Pick<Env, 'AI_DAILY_BUDGET_USD'>): number {
  const raw = env.AI_DAILY_BUDGET_USD?.trim();
  const n = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_AI_BUDGET_USD;
}

/**
 * ¿Ya se gastó lo de hoy (UTC) entre todas las cuentas? Es una estimación con las tarifas de la app, no la factura.
 * Llamadas simultáneas pueden pasarse un poco: se revisa antes de llamar y se suma al terminar.
 */
export async function aiBudgetExceeded(env: Env): Promise<boolean> {
  const row = await env.DB.prepare('SELECT cost_usd FROM ai_spend_daily WHERE day = ?')
    .bind(utcDay())
    .first<{ cost_usd: number }>();
  return (row?.cost_usd ?? 0) >= aiBudgetUsd(env);
}

/** Suma una llamada al total del día. Avisa en los registros la vez que se cruza el tope. */
export async function recordAiSpend(env: Env, usd: number | null): Promise<void> {
  const cost = usd ?? UNKNOWN_RUN_USD;
  const row = await env.DB.prepare(
    `INSERT INTO ai_spend_daily (day, cost_usd, runs) VALUES (?, ?, 1)
     ON CONFLICT(day) DO UPDATE SET cost_usd = cost_usd + excluded.cost_usd, runs = runs + 1
     RETURNING cost_usd, runs`,
  )
    .bind(utcDay(), cost)
    .first<{ cost_usd: number; runs: number }>();
  const budget = aiBudgetUsd(env);
  if (row && row.cost_usd >= budget && row.cost_usd - cost < budget)
    console.error('ia: tope diario alcanzado, en pausa hasta mañana (UTC)', { budget, ...row });
}
