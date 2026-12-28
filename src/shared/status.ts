export type AiSpendDay = { day: string; cost_usd: number; runs: number };

export type ErrorGroup = {
  message: string;
  route: string;
  /** `servidor`: falló una ruta o una tarea programada; `app`: falló en el teléfono. */
  source: 'app' | 'servidor';
  n: number;
  last_at: string;
  stack: string | null;
};

/** Respuesta de `GET /api/status` (solo revisores). Los días son UTC. */
export type StatusReport = {
  ai: { budget_usd: number; paused: boolean; today: AiSpendDay; days: AiSpendDay[] };
  errors: { last_24h: number; groups: ErrorGroup[] };
};
