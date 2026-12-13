import type { Env } from '../env';
import type { AiProvider, AiRequest, AiTier } from './provider';

type RunFn = (model: string, body: unknown, opts?: unknown) => Promise<any>;

export const WORKERS_AI_MAX_TOKENS: Record<AiTier, number> = {
  standard: 2048,
  strong: 4096,
};

export const WORKERS_AI_TIMEOUT_MS: Record<AiTier, number> = {
  standard: 25_000,
  strong: 45_000,
};

export function workersAi(env: Env, timeoutMs?: Partial<Record<AiTier, number>>): AiProvider {
  return {
    name: 'workers-ai',
    model: env.AI_MODEL,
    async complete(req: AiRequest, tier: AiTier) {
      const content = req.images?.length
        ? [
            { type: 'text', text: req.user },
            ...req.images.map((url) => ({ type: 'image_url', image_url: { url, detail: 'auto' } })),
          ]
        : req.user;
      const body = {
        messages: [{ role: 'system', content: req.system }, { role: 'user', content }],
        max_completion_tokens: WORKERS_AI_MAX_TOKENS[tier],
        reasoning_effort: tier === 'strong' ? 'high' : 'none',
        response_format: req.jsonSchema
          ? { type: 'json_schema', json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } }
          : { type: 'json_object' },
      };
      const opts = env.AI_GATEWAY_ID ? { gateway: { id: env.AI_GATEWAY_ID } } : undefined;
      const limitMs = timeoutMs?.[tier] ?? WORKERS_AI_TIMEOUT_MS[tier];
      const runPromise = (env.AI as unknown as { run: RunFn }).run(env.AI_MODEL, body, opts);
      // Evita unhandledRejection si env.AI.run rechaza después de vencer el timeout.
      runPromise.catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      let res: any;
      try {
        res = await Promise.race([
          runPromise,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`workers_ai_timeout_${tier}`)), limitMs);
          }),
        ]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      let text = res?.choices?.[0]?.message?.content ?? res?.response;
      if (text !== null && typeof text === 'object') text = JSON.stringify(text);
      return {
        text: typeof text === 'string' ? text : '',
        inputTokens: res?.usage?.prompt_tokens,
        outputTokens: res?.usage?.completion_tokens,
      };
    },
  };
}
