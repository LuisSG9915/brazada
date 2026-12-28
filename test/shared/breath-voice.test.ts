import { expect, it } from 'vitest';
import { buildArc } from '../../src/shared/breath/arc';
import { BREATH_PATTERNS, type CatalogPatternId } from '../../src/shared/breath/patterns';
import { createSession } from '../../src/shared/breath/session';
import { phaseWord, type VoiceMode } from '../../src/shared/breath/voice';

/** Lo que se diría en cada fase, de principio a fin, con el segundo en que empieza. */
function script(id: CatalogPatternId, min: number, mode: VoiceMode) {
  let t = 0;
  const s = createSession({ segments: buildArc(id, BREATH_PATTERNS[id].phases, min * 60_000), now: () => t });
  s.start();
  const out: [number, string | null][] = [];
  while (!s.state().done) {
    const st = s.state();
    out.push([t / 1000, phaseWord(mode, st)]);
    t += st.phase.ms;
  }
  return out;
}
const words = (list: [number, string | null][]) => list.map(([, w]) => w);

it('en «No» no dice nada', () => {
  expect(words(script('478', 3, 'no')).every((w) => w === null)).toBe(true);
});

it('«Al inicio» nombra la entrada, calla en la parte principal y anuncia el cierre', () => {
  const s = script('suave', 3, 'inicio');
  expect(words(s.filter(([t]) => t < 40))).toEqual(Array(5).fill(['Inhala.', 'Exhala.']).flat());
  expect(s.filter(([t]) => t >= 40 && t < 160).every(([, w]) => w === null)).toBe(true);
  expect(words(s.filter(([t]) => t >= 160))).toEqual(['Vamos cerrando.', null, null, null]);
});

it('sin arco, «Al inicio» nombra los 3 primeros ciclos', () => {
  expect(words(script('suspiro', 1.5, 'inicio'))).toEqual([
    ...Array(3).fill(['Inhala.', 'Y más.', 'Exhala.']).flat(),
    ...Array(21).fill(null),
  ]);
});

it('«Toda la sesión» nombra cada fase y el cierre sustituye a un «Inhala»', () => {
  const s = script('478', 3, 'toda');
  expect(words(s).every((w) => w !== null)).toBe(true);
  expect(words(s.filter(([t]) => t >= 48 && t < 67))).toEqual(['Inhala.', 'Sostén.', 'Exhala.']);
  expect(words(s).slice(-4)).toEqual(['Vamos cerrando.', 'Exhala.', 'Inhala.', 'Exhala.']);
});
