import type { Env } from '../env';
import type { AiProvider, AiRequest, AiTier } from './provider';

type RunFn = (model: string, body: unknown, opts?: unknown) => Promise<any>;

export function workersAi(env: Env): AiProvider {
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
        max_completion_tokens: 2048,
        reasoning_effort: tier === 'strong' ? 'high' : 'none',
        response_format: req.jsonSchema
          ? { type: 'json_schema', json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true } }
          : { type: 'json_object' },
      };
      const opts = env.AI_GATEWAY_ID ? { gateway: { id: env.AI_GATEWAY_ID } } : undefined;
      const res = await (env.AI as unknown as { run: RunFn }).run(env.AI_MODEL, body, opts);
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
