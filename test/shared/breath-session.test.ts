import { describe, expect, it } from 'vitest';
import { buildArc } from '../../src/shared/breath/arc';
import { BREATH_PATTERNS } from '../../src/shared/breath/patterns';
import { createSession } from '../../src/shared/breath/session';

const SUAVE = BREATH_PATTERNS.suave.phases;
const clock = () => {
  let t = 1000;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
};

describe('createSession: reloj, pausa y extensión', () => {
  it('mide con el reloj inyectado y no corre antes de empezar', () => {
    const c = clock();
    const s = createSession({ segments: buildArc('libre', SUAVE, 60_000), now: c.now });
    c.advance(5000);
    expect(s.state().elapsedMs).toBe(0);
    expect(s.running).toBe(false);
    s.start();
    c.advance(4000);
    expect(s.state()).toMatchObject({ elapsedMs: 4000, phaseIdx: 1 });
    expect(s.running).toBe(true);
  });

  it('pausa y reanuda sin perder ni ganar milisegundos', () => {
    const c = clock();
    const s = createSession({ segments: buildArc('libre', SUAVE, 60_000), now: c.now });
    s.start();
    c.advance(1000);
    s.pause();
    c.advance(60_000); // tiempo en pausa no cuenta
    expect(s.state().elapsedMs).toBe(1000);
    expect(s.running).toBe(false);
    s.resume();
    c.advance(500);
    expect(s.state().elapsedMs).toBe(1500);
    s.pause();
    s.pause(); // idempotente
    s.resume();
    s.resume(); // idempotente
    c.advance(250);
    expect(s.state().elapsedMs).toBe(1750);
  });

  it('resume sin start no arranca la sesión; start repetido no la reinicia', () => {
    const c = clock();
    const s = createSession({ segments: buildArc('libre', SUAVE, 60_000), now: c.now });
    s.resume();
    c.advance(1000);
    expect(s.state().elapsedMs).toBe(0);
    s.start();
    c.advance(1000);
    s.start();
    c.advance(1000);
    expect(s.state().elapsedMs).toBe(2000);
  });

  it('extend añade ciclos y reabre una sesión terminada', () => {
    const c = clock();
    const s = createSession({ segments: buildArc('libre', SUAVE, 20_000), now: c.now });
    s.start();
    c.advance(20_000);
    expect(s.state().done).toBe(true);
    s.extend(120_000); // +2 min = 12 ciclos de 10 s
    expect(s.state().partCycles).toBe(14);
    expect(s.state().done).toBe(false);
    expect(s.plannedMs).toBe(140_000);
  });

  it('extend rechaza duraciones no válidas y no corrompe la sesión', () => {
    const s = createSession({ segments: buildArc('libre', SUAVE, 20_000), now: () => 0 });
    for (const bad of [Number.NaN, 0, -1000, Infinity]) expect(() => s.extend(bad)).toThrow(RangeError);
    expect(s.state().partCycles).toBe(2);
    expect(Number.isFinite(s.plannedMs)).toBe(true);
  });

  it('rechaza tramos inválidos', () => {
    const ok = { part: null, base: SUAVE, phases: SUAVE, cycles: 1 };
    expect(() => createSession({ segments: [] })).toThrow(RangeError);
    expect(() => createSession({ segments: [{ ...ok, phases: [] }] })).toThrow(RangeError);
    expect(() => createSession({ segments: [{ ...ok, cycles: 0 }] })).toThrow(RangeError);
  });
});

describe('sesión con arco', () => {
  // Suave 3 min: entrada 5 × 8 s (0-40), principal 12 × 10 s (40-160), cierre 2 × 11 s (160-182).
  const at = (ms: number) => {
    const c = clock();
    const s = createSession({ segments: buildArc('suave', SUAVE, 180_000), now: c.now });
    s.start();
    c.advance(ms);
    return { s, c };
  };
  const cycleOf = (s: ReturnType<typeof createSession>) => s.state().phases.reduce((sum, p) => sum + p.ms, 0);

  it('recorre las tres partes y cuenta los ciclos dentro de cada una', () => {
    expect(at(0).s.state()).toMatchObject({ part: 'entrada', partCycle: 0, partCycles: 5, cycle: 0 });
    expect(at(39_999).s.state()).toMatchObject({ part: 'entrada', partCycle: 4, level: expect.closeTo(0, 3) });
    expect(at(40_000).s.state()).toMatchObject({ part: 'principal', partCycle: 0, partCycles: 12, cycle: 5, level: 0 });
    expect(at(160_000).s.state()).toMatchObject({ part: 'cierre', partCycle: 0, partCycles: 2, cycle: 17 });
    expect(at(182_000).s.state()).toMatchObject({ done: true, progress: 1, remainingMs: 0, doneCycles: 19 });
    expect(at(182_000).s.state().doneMs).toBe(182_000);
  });

  it('4-7-8 cuenta juntos sus dos ritmos de entrada', () => {
    const c = clock();
    const s = createSession({ segments: buildArc('478', BREATH_PATTERNS['478'].phases, 180_000), now: c.now });
    s.start();
    c.advance(20_000);
    expect(s.state()).toMatchObject({ part: 'entrada', partCycle: 2, partCycles: 4 });
  });

  it('una pausa de 10 minutos en el cambio de tramo no mueve nada', () => {
    const { s, c } = at(40_000);
    s.pause();
    c.advance(600_000);
    expect(s.state()).toMatchObject({ part: 'principal', elapsedMs: 40_000, phaseIdx: 0 });
    s.resume();
    c.advance(4_000);
    expect(s.state()).toMatchObject({ part: 'principal', elapsedMs: 44_000, phaseIdx: 1 });
  });

  it('lo hecho cuenta solo ciclos completos', () => {
    expect(at(55_000).s.state()).toMatchObject({ doneCycles: 6, doneMs: 50_000, elapsedMs: 55_000 });
  });

  it('el ritmo nuevo entra en el siguiente ciclo, vale para lo que falta y conserva la hora de cierre', () => {
    const { s, c } = at(3_000);
    s.setTempo(500);
    expect(cycleOf(s)).toBe(8_000);
    expect(s.state()).toMatchObject({ part: 'entrada', partCycle: 0, partCycles: 5, elapsedMs: 3_000 });
    c.advance(5_000);
    expect(cycleOf(s)).toBe(9_000);
    expect(Math.abs(s.plannedMs - 182_000)).toBeLessThanOrEqual(5_500);
    c.advance(4 * 9_000);
    expect(s.state()).toMatchObject({ part: 'principal', partCycle: 0 });
    expect(cycleOf(s)).toBe(11_000);
  });

  it('en el último ciclo de un tramo, el ritmo entra en el primero del siguiente', () => {
    const { s, c } = at(33_000);
    s.setTempo(500);
    expect(s.state()).toMatchObject({ part: 'entrada', partCycle: 4, partCycles: 5 });
    c.advance(7_000);
    expect(s.state()).toMatchObject({ part: 'principal', partCycle: 0 });
    expect(cycleOf(s)).toBe(11_000);
  });

  it('subir y volver al ritmo original en el mismo ciclo deja el plan como estaba', () => {
    for (const ms of [3_000, 65_000, 165_000]) {
      const { s } = at(ms);
      const before = { ...s.state() };
      s.setTempo(500);
      s.setTempo(1000);
      s.setTempo(0);
      expect(s.plannedMs).toBe(182_000);
      expect(s.state()).toEqual(before);
    }
  });

  it('en el cierre se recalcula el cierre, sin volver a la parte principal', () => {
    const { s, c } = at(161_000);
    s.setTempo(-1000);
    expect(s.state()).toMatchObject({ part: 'cierre', partCycle: 0, partCycles: 2 });
    c.advance(10_000);
    expect(s.state()).toMatchObject({ part: 'cierre', partCycle: 1 });
    expect(cycleOf(s)).toBe(9_000);
  });

  it.each([
    [3_000, 'principal', 24],
    [65_000, 'principal', 24],
    [181_000, 'cierre', 13],
  ] as const)('+2 min a los %i ms alarga %s', (ms, part, cycles) => {
    const { s, c } = at(ms);
    const { elapsedMs, part: now } = s.state();
    s.extend(120_000);
    expect(s.state()).toMatchObject({ elapsedMs, part: now });
    const span = cycleMsOf(part);
    expect(s.plannedMs).toBe(182_000 + Math.round(120_000 / span) * span);
    c.advance(Math.max(0, 40_000 - ms));
    expect(s.state()).toMatchObject({ part, partCycles: cycles });
  });
  const cycleMsOf = (part: 'principal' | 'cierre') => (part === 'principal' ? 10_000 : 11_000);

  it('+2 min tras cambiar el ritmo en el último ciclo principal usa el ritmo nuevo', () => {
    const { s, c } = at(155_000);
    s.setTempo(500);
    s.extend(120_000);
    expect(s.state()).toMatchObject({ part: 'principal', partCycle: 11, partCycles: 23 });
    c.advance(5_000);
    expect(s.state()).toMatchObject({ part: 'principal', partCycle: 12 });
    expect(cycleOf(s)).toBe(11_000);
  });

  it('un segundo cambio de ritmo cerca del final no se come el ciclo que faltaba', () => {
    const run = (id: 'suspiro' | '478', totalMs: number, changes: [number, number][]) => {
      const c = clock();
      const s = createSession({ segments: buildArc(id, BREATH_PATTERNS[id].phases, totalMs), now: c.now });
      s.start();
      let t = 0;
      for (const [ms, tempo] of changes) {
        c.advance(ms - t);
        t = ms;
        s.setTempo(tempo);
      }
      return s;
    };
    const sos = run('suspiro', 90_000, [
      [40_000, 500],
      [78_000, 1000],
    ]);
    expect(sos.state().partCycles).toBe(10);
    expect(sos.plannedMs).toBe(96_000);
    const night = run('478', 180_000, [
      [15_000, 500],
      [172_000, 0],
    ]);
    expect(night.state()).toMatchObject({ part: 'cierre', partCycle: 0, partCycles: 2 });
  });

  it('solo ofrece ritmos seguros en todo lo que falta', () => {
    const c = clock();
    const s = createSession({ segments: buildArc('bajar', BREATH_PATTERNS.bajar.phases, 180_000), now: c.now });
    s.start();
    // La entrada 3-4 con −2 s dura 3 s: insegura, aunque 3-6 lo aguante.
    expect(s.canTempo(-1500)).toBe(true);
    expect(s.canTempo(-2000)).toBe(false);
    c.advance(35_000);
    expect(s.canTempo(-2000)).toBe(true);
    s.setTempo(-9_000);
    expect(cycleOf(s)).toBe(9_000);
    expect(s.plannedMs).toBe(181_000);
  });
});
