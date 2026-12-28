import type { z } from 'zod';
import type { Env } from '../env';
import { recordServerError } from '../client-errors';
import { newId } from '../../shared/ids';
import { localDate } from '../../shared/dates';
import type { AiProvider, AiRequest, AiTier } from './provider';
import { workersAi } from './workers-ai';
import { hasHealthConsent } from '../consent';
import { aiBudgetExceeded, recordAiSpend } from './budget';
import { CONSENT_REQUIRED } from '../../shared/consent';

export type AiCtx = { env: Env; userId: string; kind: string; provider?: AiProvider };
export type AiResult<T> =
  { ok: true; data: T; runId: string } | { ok: false; error: 'no_entendido' | AiBlocked; runId?: string };

/** Motivos por los que no se llega a llamar a la IA. */
export type AiBlocked = 'cuota_ia' | 'ia_pausada' | typeof CONSENT_REQUIRED;

/** Código HTTP cuando no se llamó a la IA: falta permiso (403), cuota personal (429) o tope de toda la app (503). */
export function aiBlockedStatus(r: object): 403 | 429 | 503 | null {
  const error = 'error' in r ? r.error : null;
  if (error === CONSENT_REQUIRED) return 403;
  if (error === 'cuota_ia') return 429;
  return error === 'ia_pausada' ? 503 : null;
}

/** Usos que solo describen un producto, no a la persona. Todo lo demás exige permiso de datos de salud, también lo que se agregue. */
const NO_CONSENT_KINDS = new Set(['food_label', 'portion_estimate']);

/** Cuota diaria de usos de IA del usuario (texto, visión y voz comparten el mismo contador `ai_runs`). */
export async function aiQuota(env: Env, userId: string): Promise<{ exceeded: boolean; today: string }> {
  const user = await env.DB.prepare('SELECT tz, ai_daily_quota FROM users WHERE id = ?')
    .bind(userId)
    .first<{ tz: string; ai_daily_quota: number }>();
  const tz = user?.tz ?? 'America/Mexico_City';
  const quota = user?.ai_daily_quota ?? 60;
  const today = localDate(new Date().toISOString(), tz);
  const used = await env.DB.prepare(
    "SELECT count(*) n FROM ai_runs WHERE user_id = ? AND local_date = ? AND status != 'error'",
  )
    .bind(userId, today)
    .first<{ n: number }>();
  return { exceeded: (used?.n ?? 0) >= quota, today };
}

/** Fallos del proveedor por día y persona: no gastan su cuota, pero tampoco pueden reintentarse sin fin. */
export const AI_MAX_ERRORS_DAY = 40;

/**
 * Aparta un uso antes de llamar a la IA, en una sola sentencia: varias peticiones a la vez no pasan de la cuota.
 * Queda como `pending` hasta `finishAiRun`. null si ya no hay cuota.
 */
export async function reserveAiRun(
  env: Env,
  r: { userId: string; kind: string; provider: string; model: string },
): Promise<string | null> {
  const user = await env.DB.prepare('SELECT tz, ai_daily_quota FROM users WHERE id = ?')
    .bind(r.userId)
    .first<{ tz: string; ai_daily_quota: number }>();
  const now = new Date().toISOString();
  const today = localDate(now, user?.tz ?? 'America/Mexico_City');
  const row = await env.DB.prepare(
    `INSERT INTO ai_runs (id, user_id, kind, provider, model, status, local_date, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7
      WHERE (SELECT count(*) FROM ai_runs WHERE user_id = ?2 AND local_date = ?6 AND status != 'error') < ?8
        AND (SELECT count(*) FROM ai_runs WHERE user_id = ?2 AND local_date = ?6 AND status = 'error') < ?9
     RETURNING id`,
  )
    .bind(newId(), r.userId, r.kind, r.provider, r.model, today, now, user?.ai_daily_quota ?? 60, AI_MAX_ERRORS_DAY)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export async function finishAiRun(
  env: Env,
  id: string,
  r: {
    status: 'ok' | 'invalid' | 'error';
    error: string | null;
    latencyMs: number;
    inputTokens?: number;
    outputTokens?: number;
    cost?: number | null;
  },
): Promise<void> {
  await env.DB.prepare(
    'UPDATE ai_runs SET input_tokens = ?, output_tokens = ?, cost_usd = ?, latency_ms = ?, status = ?, error = ? WHERE id = ?',
  )
    .bind(
      r.inputTokens ?? null,
      r.outputTokens ?? null,
      r.cost ?? null,
      r.latencyMs,
      r.status,
      r.error ? r.error.slice(0, 500) : null,
      id,
    )
    .run();
}

export async function runAi<T>(
  ctx: AiCtx,
  req: AiRequest,
  schema: z.ZodType<T>,
  tiers: AiTier[] = ['standard', 'strong'],
): Promise<AiResult<T>> {
  const { env, userId, kind } = ctx;
  if (!NO_CONSENT_KINDS.has(kind) && !(await hasHealthConsent(env.DB, userId)))
    return { ok: false, error: CONSENT_REQUIRED };
  if (await aiBudgetExceeded(env)) return { ok: false, error: 'ia_pausada' };
  const provider = ctx.provider ?? workersAi(env);
  let lastRunId: string | undefined;

  for (const tier of tiers) {
    const id = await reserveAiRun(env, { userId, kind, provider: provider.name, model: provider.model });
    if (!id) {
      if (lastRunId) break;
      return { ok: false, error: 'cuota_ia' };
    }
    const t0 = Date.now();
    let status: 'ok' | 'invalid' | 'error' = 'invalid';
    let error: string | null = null;
    let inTok: number | undefined;
    let outTok: number | undefined;
    let data: T | undefined;
    try {
      const out = await provider.complete(req, tier);
      inTok = out.inputTokens;
      outTok = out.outputTokens;
      try {
        const parsed = schema.safeParse(JSON.parse(extractJson(out.text)));
        if (parsed.success) {
          status = 'ok';
          data = parsed.data;
        } else error = parsed.error.message;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    } catch (e) {
      status = 'error';
      error = e instanceof Error ? e.message : String(e);
      // Solo caídas del proveedor: el motivo de una respuesta inválida puede citar lo que escribió la persona.
      await recordServerError(env.DB, `ia ${kind}`, e);
    }
    const cost = inTok != null || outTok != null ? ((inTok ?? 0) * 0.3 + (outTok ?? 0) * 1.2) / 1e6 : null;
    await recordAiSpend(env, cost);
    await finishAiRun(env, id, {
      status,
      error,
      latencyMs: Date.now() - t0,
      inputTokens: inTok,
      outputTokens: outTok,
      cost,
    });
    lastRunId = id;
    if (status === 'ok') return { ok: true, data: data as T, runId: id };
    // Solo escala a 'strong' si la respuesta fue inválida; en errores de red/proveedor no reintenta con reasoning alto.
    if (status === 'error') break;
  }
  return { ok: false, error: 'no_entendido', runId: lastRunId };
}

function extractBalancedJson(src: string): string | null {
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch !== '{' && ch !== '[') continue;
    const stack: string[] = [ch === '{' ? '}' : ']'];
    let inString = false;
    let escaped = false;
    let valid = true;

    for (let j = i + 1; j < src.length; j++) {
      const c = src[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          inString = false;
        }
        continue;
      }
      if (c === '"') {
        inString = true;
      } else if (c === '{') {
        stack.push('}');
      } else if (c === '[') {
        stack.push(']');
      } else if (c === '}' || c === ']') {
        if (stack[stack.length - 1] !== c) {
          valid = false;
          break;
        }
        stack.pop();
        if (stack.length === 0) {
          return src.slice(i, j + 1);
        }
      }
    }
    if (!valid) continue;
  }
  return null;
}

/** Extrae el primer JSON válido: primero bloque cercado ```json ... ```, luego extracción balanceada respetando strings/escapes. */
export function extractJson(text: string): string {
  const jsonFence = /```json\s*([\s\S]*?)```/i.exec(text);
  if (jsonFence) {
    return extractBalancedJson(jsonFence[1]) ?? jsonFence[1].trim();
  }
  const anyFence = /```\s*([\s\S]*?)```/.exec(text);
  if (anyFence) {
    const balanced = extractBalancedJson(anyFence[1]);
    if (balanced !== null) return balanced;
  }
  return extractBalancedJson(text) ?? text.trim();
}
