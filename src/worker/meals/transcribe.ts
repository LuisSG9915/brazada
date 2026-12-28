import { z } from 'zod';
import type { Env } from '../env';
import { newId } from '../../shared/ids';
import { aiBudgetExceeded, recordAiSpend, TRANSCRIBE_RUN_USD } from '../ai/budget';
import { aiQuota, type AiBlocked } from '../ai/run';
import { CONSENT_REQUIRED, hasHealthConsent } from '../consent';

export const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo';

export const transcribeInput = z.object({
  audio: z
    .string()
    .regex(/^data:audio\/(webm|ogg|mp4|mpeg|wav|x-m4a|aac)(;codecs=[A-Za-z0-9.,=_-]+)?;base64,[A-Za-z0-9+/=]+$/)
    .max(3_000_000),
});
export type TranscribeInput = z.infer<typeof transcribeInput>;

export type Transcriber = (audioBase64: string) => Promise<string>;
export type TranscribeResult = { text: string; ai_run_id: string } | { error: AiBlocked | 'no_entendido' };

/** Pista de vocabulario para que Whisper acierte los nombres de comida casera mexicana. */
const PROMPT =
  'Comida en español de México: tortillas, frijoles, huevo, pollo, arroz, aguacate, café, tacos, quesadillas.';

const whisper =
  (env: Env): Transcriber =>
  async (audioBase64) => {
    const run = (env.AI as unknown as { run: (m: string, b: unknown, o?: unknown) => Promise<{ text?: string }> }).run;
    const opts = env.AI_GATEWAY_ID ? { gateway: { id: env.AI_GATEWAY_ID } } : undefined;
    const res = await run.call(
      env.AI,
      WHISPER_MODEL,
      { audio: audioBase64, language: 'es', initial_prompt: PROMPT },
      opts,
    );
    return (res?.text ?? '').trim();
  };

/** Voz → texto con Whisper. El texto se interpreta luego con `parse_meal` como cualquier otra comida escrita. */
export async function transcribeMeal(
  ctx: { env: Env; userId: string; transcriber?: Transcriber },
  input: TranscribeInput,
): Promise<TranscribeResult> {
  const { env, userId } = ctx;
  if (!(await hasHealthConsent(env.DB, userId))) return { error: CONSENT_REQUIRED };
  if (await aiBudgetExceeded(env)) return { error: 'ia_pausada' };
  const q = await aiQuota(env, userId);
  if (q.exceeded) return { error: 'cuota_ia' };
  const base64 = input.audio.slice(input.audio.indexOf('base64,') + 7);
  const t0 = Date.now();
  let text = '';
  let status: 'ok' | 'invalid' | 'error';
  let error: string | null = null;
  try {
    text = (await (ctx.transcriber ?? whisper(env))(base64)).trim().slice(0, 500);
    status = text ? 'ok' : 'invalid';
    if (!text) error = 'transcripcion_vacia';
  } catch (e) {
    status = 'error';
    error = e instanceof Error ? e.message : String(e);
  }
  await recordAiSpend(env, TRANSCRIBE_RUN_USD);
  const id = newId();
  await env.DB.prepare(
    `INSERT INTO ai_runs (id,user_id,kind,provider,model,input_tokens,output_tokens,cost_usd,latency_ms,status,error,local_date,created_at)
     VALUES (?,?,?,?,?,NULL,NULL,NULL,?,?,?,?,?)`,
  )
    .bind(
      id,
      userId,
      'transcribe_meal',
      'workers-ai',
      WHISPER_MODEL,
      Date.now() - t0,
      status,
      error ? error.slice(0, 500) : null,
      q.today,
      new Date().toISOString(),
    )
    .run();
  return status === 'ok' ? { text, ai_run_id: id } : { error: 'no_entendido' };
}
