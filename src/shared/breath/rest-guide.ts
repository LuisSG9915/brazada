/**
 * Respiración guiada dentro del descanso entre series. Puro: el estado sale del tiempo transcurrido del descanso, así que pausar o
 * volver a la app no lo desfasa. Solo usa ritmos sin retener el aire.
 */
import { cycleMs, stateAt } from './engine';
import { airwayHint, BREATH_PATTERNS } from './patterns';
import type { PhaseType } from './phases';

export const REST_RHYTHMS = ['bajar', 'suave', 'suspiro', 'off'] as const;
export type RestRhythm = (typeof REST_RHYTHMS)[number];

/** Recién terminada la serie no se fuerza el ritmo. */
const SETTLE_MS = 5_000;
/** Lo que queda libre antes de volver a empezar. */
const READY_MS = 5_000;
/** Con un solo ciclo no da tiempo de seguirla. */
const MIN_CYCLES = 2;

export type RestPlan = { rhythm: RestRhythm; totalMs: number; startMs: number; minCycles: number };
export type Guide =
  | { kind: 'settle' }
  | { kind: 'ready' }
  | {
      kind: 'breathe';
      phase: PhaseType;
      hint: string | null;
      /** Segundos que faltan de la fase. */
      left: number;
      /** 0 vacío, 1 lleno. */
      level: number;
      /** Cuándo empezó la fase, en ms del descanso: sirve para no repetir su aviso. */
      since: number;
    };

export const planRest = (rhythm: RestRhythm, totalMs: number): RestPlan => ({
  rhythm,
  totalMs,
  startMs: SETTLE_MS,
  minCycles: MIN_CYCLES,
});

export function guideAt(p: RestPlan, elapsedMs: number): Guide | null {
  if (p.rhythm === 'off') return null;
  const { phases } = BREATH_PATTERNS[p.rhythm];
  const length = cycleMs(phases);
  const cycles = Math.floor((p.totalMs - READY_MS - p.startMs) / length);
  if (cycles < p.minCycles) return null;
  if (elapsedMs < p.startMs) return { kind: 'settle' };
  const s = stateAt(phases, elapsedMs - p.startMs, cycles);
  if (s.done) return { kind: 'ready' };
  const before = phases.slice(0, s.phaseIdx).reduce((sum, x) => sum + x.ms, 0);
  return {
    kind: 'breathe',
    phase: s.phase.type,
    hint: airwayHint(p.rhythm, s.phase.type),
    left: Math.max(1, Math.ceil((s.phase.ms * (1 - s.phaseProgress)) / 1000 - 1e-6)),
    level: s.level,
    since: p.startMs + s.cycle * length + before,
  };
}

/** Cambió la duración («+15 s») o el ritmo. Si la guía sigue en marcha no salta; si ya había acabado, empieza un ciclo nuevo. */
export function replan(p: RestPlan, next: { rhythm: RestRhythm; totalMs: number }, elapsedMs: number): RestPlan {
  if (p.rhythm === next.rhythm && p.totalMs === next.totalMs) return p;
  const now = guideAt(p, elapsedMs);
  if (p.rhythm === next.rhythm && (now?.kind === 'settle' || now?.kind === 'breathe')) return { ...p, ...next };
  const late = elapsedMs > SETTLE_MS;
  return { ...next, startMs: late ? elapsedMs : SETTLE_MS, minCycles: late && now ? 1 : MIN_CYCLES };
}

/** ¿Cabe la guía en este descanso con algún ritmo? */
export const restFitsGuide = (totalMs: number): boolean => guideAt(planRest('bajar', totalMs), 0) != null;
