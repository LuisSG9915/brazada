import { expect, it } from 'vitest';
import { buildArc } from '../../src/shared/breath/arc';
import { cycleMs } from '../../src/shared/breath/engine';
import { BREATH_PATTERNS, boxPhases, type CatalogPatternId } from '../../src/shared/breath/patterns';
import { isValidPhases, type Phase } from '../../src/shared/breath/phases';

const arc = (id: CatalogPatternId, min: number, phases = BREATH_PATTERNS[id].phases) =>
  buildArc(id, phases, min * 60_000);
const seconds = (phases: Phase[]) => phases.map((p) => p.ms / 1000);

it.each([
  ['478', 3, [2, 2, 6, 2], 182],
  ['478', 5, [3, 2, 11, 4], 307],
  ['478', 10, [3, 2, 26, 5], 602],
  ['caja', 3, [5, 8, 2], 188],
  ['caja', 5, [8, 12, 4], 296],
  ['caja', 10, [8, 30, 5], 594],
  ['coherente', 3, [4, 11, 2], 177],
  ['coherente', 5, [7, 18, 4], 301],
  ['coherente', 10, [7, 44, 5], 597],
  ['suave', 3, [5, 12, 2], 182],
  ['suave', 5, [8, 20, 3], 297],
  ['suave', 10, [8, 49, 4], 598],
  ['bajar', 3, [5, 14, 2], 181],
  ['bajar', 5, [9, 22, 4], 301],
  ['bajar', 10, [9, 54, 5], 599],
] as const)('%s de %i min', (id, min, cycles, total) => {
  const segments = arc(id, min);
  expect(segments.map((s) => s.cycles)).toEqual([...cycles]);
  expect(segments.reduce((sum, s) => sum + s.cycles * cycleMs(s.phases), 0)).toBe(total * 1000);
  expect(segments.at(-2)?.part).toBe('principal');
  expect(segments.at(-2)?.phases).toEqual(BREATH_PATTERNS[id].phases);
  expect(segments.at(-1)?.part).toBe('cierre');
  for (const s of segments) expect(isValidPhases(s.phases)).toBe(true);
});

it('ritmos de entrada y cierre', () => {
  const rhythm = (id: CatalogPatternId, phases?: Phase[]) =>
    arc(id, 5, phases)
      .filter((s) => s.part !== 'principal')
      .map((s) => seconds(s.phases));
  expect(rhythm('478')).toEqual([
    [4, 6],
    [3, 5, 6],
    [4, 6],
  ]);
  expect(rhythm('coherente')).toEqual([
    [4, 5],
    [4, 6],
  ]);
  expect(rhythm('suave')).toEqual([
    [4, 4],
    [4, 7],
  ]);
  expect(rhythm('bajar')).toEqual([
    [3, 4],
    [4, 6],
  ]);
  for (const n of [3, 4, 5, 6])
    expect(rhythm('caja', boxPhases(n))).toEqual([
      [n, n],
      [4, 6],
    ]);
});

it('sin arco: menos de 3 minutos, Suspiro, Activación y modo libre', () => {
  expect(arc('suave', 1.5)).toEqual([
    { part: null, base: BREATH_PATTERNS.suave.phases, phases: BREATH_PATTERNS.suave.phases, cycles: 9 },
  ]);
  expect(arc('suspiro', 5)).toHaveLength(1);
  expect(arc('activacion', 3)).toHaveLength(1);
  expect(buildArc('libre', BREATH_PATTERNS.suave.phases, 600_000)).toHaveLength(1);
});
