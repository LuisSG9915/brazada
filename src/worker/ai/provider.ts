export type AiRequest = {
  system: string;
  user: string;
  jsonSchema?: { name: string; schema: object };
  /** URLs data:image/webp;base64,… */
  images?: string[];
};
export type AiTier = 'standard' | 'strong';
export interface AiProvider {
  name: string;
  model: string;
  complete(req: AiRequest, tier: AiTier): Promise<{ text: string; inputTokens?: number; outputTokens?: number }>;
}
