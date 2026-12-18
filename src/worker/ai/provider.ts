export type AiRequest = {
  system: string;
  user: string;
  jsonSchema?: { name: string; schema: object };
  /** URLs data:image/webp;base64,… */
  images?: string[];
  /** Opciones del caché de AI Gateway (ver buildGatewayOptions en workers-ai.ts): un pedido idéntico dentro del TTL no vuelve a cobrarse. */
  cacheTtl?: number;
  skipCache?: boolean;
  cacheKey?: string;
};
export type AiTier = 'standard' | 'strong';
export interface AiProvider {
  name: string;
  model: string;
  complete(req: AiRequest, tier: AiTier): Promise<{ text: string; inputTokens?: number; outputTokens?: number }>;
}
