/**
 * Fases de respiración: tipos y cotas de seguridad. Puro; lo comparten el motor, el catálogo
 * y la validación de `custom_phases` (navegador y worker).
 *
 * Un ciclo válido es: inhala → (extra opcional) → retenciones* → exhala → retenciones*.
 * `inhale_topup` es el sorbo extra de la doble inhalación (suspiro fisiológico): sigue
 * pegado a `inhale` y, juntos, forman una sola subida continua.
 */

export type PhaseType = 'inhale' | 'inhale_topup' | 'hold' | 'exhale';
export type Phase = { type: PhaseType; ms: number };

export const PHASE_TYPES: readonly PhaseType[] = ['inhale', 'inhale_topup', 'hold', 'exhale'];

export const PHASE_LIMITS = {
  maxPhases: 8,
  minMs: 500,
  maxMs: { inhale: 15_000, inhale_topup: 5_000, hold: 20_000, exhale: 20_000 } as Record<PhaseType, number>,
  /** Ciclo de menos de 4 s = más de 15 resp/min: empuja a hiperventilar. */
  minCycleMs: 4_000,
  maxCycleMs: 60_000,
  maxJsonChars: 500,
} as const;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Devuelve el motivo del rechazo, o null si las fases son seguras y bien ordenadas. */
export function phasesError(input: unknown): string | null {
  if (!Array.isArray(input)) return 'no_es_arreglo';
  if (input.length < 2) return 'muy_pocas_fases';
  if (input.length > PHASE_LIMITS.maxPhases) return 'demasiadas_fases';
  let total = 0;
  for (const p of input) {
    if (!isPlainObject(p)) return 'fase_invalida';
    const { type, ms } = p;
    if (typeof type !== 'string' || !PHASE_TYPES.includes(type as PhaseType)) return 'tipo_desconocido';
    if (typeof ms !== 'number' || !Number.isInteger(ms)) return 'ms_no_entero';
    if (ms < PHASE_LIMITS.minMs) return 'fase_muy_corta';
    if (ms > PHASE_LIMITS.maxMs[type as PhaseType]) return 'fase_muy_larga';
    total += ms;
  }
  if (total < PHASE_LIMITS.minCycleMs) return 'ciclo_muy_corto';
  if (total > PHASE_LIMITS.maxCycleMs) return 'ciclo_muy_largo';
  // Orden: inhale, [inhale_topup], hold*, exhale, hold*
  const order = (input as Phase[])
    .map((p) => ({ inhale: 'i', inhale_topup: 't', hold: 'h', exhale: 'e' })[p.type])
    .join('');
  if (!/^it?h*eh*$/.test(order)) return 'orden_invalido';
  return null;
}

export function isValidPhases(input: unknown): input is Phase[] {
  return phasesError(input) === null;
}

/** Texto compacto para `custom_phases` en la base de datos. */
export function serializePhases(phases: Phase[]): string {
  return JSON.stringify(phases.map((p) => ({ type: p.type, ms: p.ms })));
}

/** Lee `custom_phases`; devuelve null si no es JSON, supera la cota o las fases no son seguras. */
export function parseCustomPhases(json: string): Phase[] | null {
  if (typeof json !== 'string' || json.length > PHASE_LIMITS.maxJsonChars) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isValidPhases(parsed)) return null;
  return parsed.map((p) => ({ type: p.type, ms: p.ms }));
}

/**
 * Ajuste de ritmo en vivo: suma `offsetMs` a inhalar y exhalar (no a retenciones ni al sorbo extra).
 * Devuelve null si el resultado se sale de las cotas, así «más rápido» nunca lleva a hiperventilar.
 */
export function applyTempo(phases: Phase[], offsetMs: number): Phase[] | null {
  if (offsetMs === 0) return phases;
  const next = phases.map((p) =>
    p.type === 'inhale' || p.type === 'exhale' ? { type: p.type, ms: p.ms + offsetMs } : p,
  );
  return isValidPhases(next) ? next : null;
}
