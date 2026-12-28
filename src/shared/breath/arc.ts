/**
 * Arco de la sesión: entrada suave, parte principal y cierre, como lista de tramos calculada antes de empezar.
 * Solo desde 3 minutos y en los ritmos de `ARCS`; lo demás es un único tramo.
 */
import { cycleMs, plannedCycles } from './engine';
import type { PatternId } from './patterns';
import type { Phase } from './phases';

export type ArcPart = 'entrada' | 'principal' | 'cierre';
export type Segment = {
  /** null: sesión de un solo ritmo, sin partes. */
  part: ArcPart | null;
  /** Ritmo original; `phases` lleva además el ajuste «más lento / más rápido». */
  base: Phase[];
  phases: Phase[];
  cycles: number;
};

export const ARC_MIN_MS = 180_000;
const ENTRY = { share: 0.2, maxMs: 60_000 };
const CLOSE = { share: 0.12, maxMs: 45_000 };
const MIN_CYCLES = 2;

/** Inhala, exhala y, si hace falta, sostén entre los dos (segundos). */
const rhythm = (inhale: number, exhale: number, hold = 0): Phase[] => [
  { type: 'inhale', ms: inhale * 1000 },
  ...(hold ? [{ type: 'hold' as const, ms: hold * 1000 }] : []),
  { type: 'exhale', ms: exhale * 1000 },
];

type Arc = { entry: (main: Phase[]) => Phase[][]; close: Phase[] };
const ARCS: Partial<Record<PatternId, Arc>> = {
  '478': { entry: () => [rhythm(4, 6), rhythm(3, 6, 5)], close: rhythm(4, 6) },
  // La misma duración por lado que se eligió, todavía sin retener.
  caja: { entry: (main) => [main.filter((p) => p.type !== 'hold')], close: rhythm(4, 6) },
  coherente: { entry: () => [rhythm(4, 5)], close: rhythm(4, 6) },
  suave: { entry: () => [rhythm(4, 4)], close: rhythm(4, 7) },
  bajar: { entry: () => [rhythm(3, 4)], close: rhythm(4, 6) },
};

const segment = (part: ArcPart | null, base: Phase[], cycles: number): Segment => ({
  part,
  base,
  phases: base,
  cycles,
});
export const segmentMs = (s: Segment): number => s.cycles * cycleMs(s.phases);
const sumMs = (list: Segment[]): number => list.reduce((sum, s) => sum + segmentMs(s), 0);
const fit = (ms: number, phases: Phase[]) => Math.max(MIN_CYCLES, Math.round(ms / cycleMs(phases)));

export function buildArc(id: PatternId, phases: Phase[], totalMs: number): Segment[] {
  const arc = totalMs >= ARC_MIN_MS ? ARCS[id] : undefined;
  if (!arc) return [segment(null, phases, plannedCycles(phases, totalMs))];
  const rhythms = arc.entry(phases);
  const entryMs = Math.min(ENTRY.maxMs, totalMs * ENTRY.share) / rhythms.length;
  const entry = rhythms.map((r) => segment('entrada', r, fit(entryMs, r)));
  const close = segment('cierre', arc.close, fit(Math.min(CLOSE.maxMs, totalMs * CLOSE.share), arc.close));
  const main = segment('principal', phases, plannedCycles(phases, totalMs - sumMs([...entry, close])));
  return [...entry, main, close];
}
