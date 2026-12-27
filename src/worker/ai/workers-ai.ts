import type { Env } from '../env';
import type { AiProvider, AiRequest, AiTier } from './provider';

/** Lo que se lee de la respuesta; cambia según el modelo, así que nada se da por seguro. */
type RunResult = {
  choices?: Array<{ message?: { content?: unknown } }>;
  response?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
} | null;
type RunFn = (model: string, body: unknown, opts?: unknown) => Promise<RunResult>;

export const WORKERS_AI_MAX_TOKENS: Record<AiTier, number> = {
  standard: 2048,
  strong: 4096,
};

export const WORKERS_AI_TIMEOUT_MS: Record<AiTier, number> = {
  standard: 25_000,
  strong: 45_000,
};

export type GatewayCacheOptions = {
  /** TTL de caché en segundos en Cloudflare AI Gateway (`cf-aig-cache-ttl`) para llamadas deterministas/cacheables. */
  cacheTtl?: number;
  /** Omite caché en AI Gateway (`cf-aig-skip-cache`). */
  skipCache?: boolean;
  /** Clave de caché explícita en AI Gateway (`cf-aig-cache-key`). */
  cacheKey?: string;
};

type CacheableAiRequest = AiRequest & GatewayCacheOptions;

/**
 * Construye las opciones de AI Gateway para `env.AI.run` solo cuando `AI_GATEWAY_ID` está configurado.
 *
 * Producción usa `default`: Cloudflare crea ese gateway solo en la primera petición del binding.
 * Vacío = sin gateway. Los llamadores cacheables pueden pasar `cacheTtl` para enviar
 * `cf-aig-cache-ttl` (y `gateway.cacheTtl`) al AI Gateway.
 */
export function buildGatewayOptions(
  gatewayId: string | undefined,
  cache?: GatewayCacheOptions,
):
  | {
      gateway: { id: string; cacheTtl?: number; skipCache?: boolean; cacheKey?: string };
      extraHeaders?: Record<string, string>;
    }
  | undefined {
  const id = gatewayId?.trim();
  if (!id) return undefined;
  const gateway: { id: string; cacheTtl?: number; skipCache?: boolean; cacheKey?: string } = { id };
  // Los prompts llevan fotos de comida y datos de salud: el gateway registra métricas (tokens, costo, latencia)
  // pero no el contenido, para no dejar una copia fuera de la cuenta del usuario.
  const extraHeaders: Record<string, string> = { 'cf-aig-collect-log-payload': 'false' };
  if (cache?.cacheTtl != null && cache.cacheTtl > 0) {
    const ttl = Math.floor(cache.cacheTtl);
    gateway.cacheTtl = ttl;
    extraHeaders['cf-aig-cache-ttl'] = String(ttl);
  }
  if (cache?.skipCache) {
    gateway.skipCache = true;
    extraHeaders['cf-aig-skip-cache'] = 'true';
  }
  if (cache?.cacheKey) {
    gateway.cacheKey = cache.cacheKey;
    extraHeaders['cf-aig-cache-key'] = cache.cacheKey;
  }
  return { gateway, extraHeaders };
}

export function workersAi(
  env: Env,
  timeoutMs?: Partial<Record<AiTier, number>>,
  defaultCache?: GatewayCacheOptions,
): AiProvider {
  return {
    name: 'workers-ai',
    model: env.AI_MODEL,
    async complete(req: CacheableAiRequest, tier: AiTier) {
      const content = req.images?.length
        ? [
            { type: 'text', text: req.user },
            ...req.images.map((url) => ({ type: 'image_url', image_url: { url, detail: 'auto' } })),
          ]
        : req.user;
      const body = {
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content },
        ],
        max_completion_tokens: WORKERS_AI_MAX_TOKENS[tier],
        reasoning_effort: tier === 'strong' ? 'high' : 'none',
        response_format: req.jsonSchema
          ? {
              type: 'json_schema',
              json_schema: { name: req.jsonSchema.name, schema: req.jsonSchema.schema, strict: true },
            }
          : { type: 'json_object' },
      };
      const cacheOpts: GatewayCacheOptions | undefined =
        req.cacheTtl != null || req.skipCache != null || req.cacheKey != null || defaultCache
          ? {
              cacheTtl: req.cacheTtl ?? defaultCache?.cacheTtl,
              skipCache: req.skipCache ?? defaultCache?.skipCache,
              cacheKey: req.cacheKey ?? defaultCache?.cacheKey,
            }
          : undefined;
      const opts = buildGatewayOptions(env.AI_GATEWAY_ID, cacheOpts);
      const limitMs = timeoutMs?.[tier] ?? WORKERS_AI_TIMEOUT_MS[tier];
      const runPromise = (env.AI as unknown as { run: RunFn }).run(env.AI_MODEL, body, opts);
      // Evita unhandledRejection si env.AI.run rechaza después de vencer el timeout.
      runPromise.catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      let res: RunResult;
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
