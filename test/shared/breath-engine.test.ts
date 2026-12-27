import { describe, it, expect } from 'vitest';
import { createSession, cycleMs, stateAt, plannedCycles } from '../../src/shared/breath/engine';
import type { Phase } from '../../src/shared/breath/phases';

const CAJA: Phase[] = [
  { type: 'inhale', ms: 4000 },
  { type: 'hold', ms: 4000 },
  { type: 'exhale', ms: 4000 },
  { type: 'hold', ms: 4000 },
];
const SUSPIRO: Phase[] = [
  { type: 'inhale', ms: 2000 },
  { type: 'inhale_topup', ms: 1000 },
  { type: 'exhale', ms: 6000 },
];
const SUAVE: Phase[] = [
  { type: 'inhale', ms: 4000 },
  { type: 'exhale', ms: 6000 },
];

describe('stateAt: fases y nivel de pulmón', () => {
  it('cycleMs suma las fases', () => {
    expect(cycleMs(CAJA)).toBe(16000);
    expect(cycleMs(SUSPIRO)).toBe(9000);
  });

  it('cambia de fase exactamente en el límite y reporta progreso lineal 0..1', () => {
    expect(stateAt(CAJA, 0)).toMatchObject({ phaseIdx: 0, phaseProgress: 0, cycle: 0 });
    expect(stateAt(CAJA, 1000).phaseProgress).toBeCloseTo(0.25);
    expect(stateAt(CAJA, 3999).phaseIdx).toBe(0);
    expect(stateAt(CAJA, 4000)).toMatchObject({ phaseIdx: 1, phaseProgress: 0 });
    expect(stateAt(CAJA, 12000)).toMatchObject({ phaseIdx: 3 });
    expect(stateAt(CAJA, 16000)).toMatchObject({ phaseIdx: 0, cycle: 1 });
  });

  it('el nivel sigue una curva coseno: arranca suave, 0.5 a mitad, llena y vacía', () => {
    expect(stateAt(CAJA, 0).level).toBe(0);
    expect(stateAt(CAJA, 1000).level).toBeCloseTo(0.5 - 0.5 * Math.cos(Math.PI * 0.25));
    expect(stateAt(CAJA, 2000).level).toBeCloseTo(0.5);
    expect(stateAt(CAJA, 4000).level).toBeCloseTo(1);
    expect(stateAt(CAJA, 6000).level).toBe(1); // retención con pulmón lleno
    expect(stateAt(CAJA, 10000).level).toBeCloseTo(0.5); // a mitad de la exhalación
    expect(stateAt(CAJA, 12000).level).toBeCloseTo(0);
    expect(stateAt(CAJA, 14000).level).toBe(0); // retención con pulmón vacío
  });

  it('la doble inhalación es una sola subida continua: monótona, sin pausa en el empalme', () => {
    const s = (ms: number) => stateAt(SUSPIRO, ms);
    expect(s(1999)).toMatchObject({ phaseIdx: 0 });
    expect(s(2000)).toMatchObject({ phaseIdx: 1, phaseProgress: 0 });
    expect(s(3000)).toMatchObject({ phaseIdx: 2 });
    let prev = -1;
    for (let t = 0; t <= 3000; t += 25) {
      const l = s(t).level;
      expect(l).toBeGreaterThanOrEqual(prev);
      prev = l;
    }
    expect(s(3000).level).toBeCloseTo(1);
    // Sin escalón ni detención en el empalme (t=2000).
    expect(Math.abs(s(2001).level - s(1999).level)).toBeLessThan(0.01);
    expect(s(2100).level).toBeGreaterThan(s(2000).level);
    // A los 2/3 de la subida el nivel es el de la curva sobre toda la subida (no sobre la primera fase).
    expect(s(2000).level).toBeCloseTo(0.5 - 0.5 * Math.cos((Math.PI * 2) / 3));
  });

  it('la exhalación baja de forma monótona hasta 0', () => {
    let prev = 2;
    for (let t = 3000; t <= 9000; t += 50) {
      const l = stateAt(SUSPIRO, t).level;
      expect(l).toBeLessThanOrEqual(prev);
      prev = l;
    }
    expect(stateAt(SUSPIRO, 8999).level).toBeCloseTo(0, 2);
  });

  it('inhalar y exhalar sin retenciones encadenan ciclos sin saltos de nivel', () => {
    const ms = cycleMs(SUAVE);
    expect(stateAt(SUAVE, ms - 1).level).toBeCloseTo(0, 3);
    expect(stateAt(SUAVE, ms).level).toBe(0);
    expect(stateAt(SUAVE, ms).cycle).toBe(1);
  });

  it('tiempo negativo o no finito se trata como 0', () => {
    expect(stateAt(CAJA, -50)).toMatchObject({ phaseIdx: 0, level: 0 });
    expect(stateAt(CAJA, Number.NaN)).toMatchObject({ phaseIdx: 0, level: 0 });
  });
});

describe('ciclos planificados y cierre', () => {
  it('redondea la duración pedida a ciclos completos (mínimo 1)', () => {
    expect(plannedCycles(SUAVE, 60_000)).toBe(6);
    expect(plannedCycles(CAJA, 60_000)).toBe(4); // 3.75 → 4
    expect(
      plannedCycles(
        [
          { type: 'inhale', ms: 4000 },
          { type: 'hold', ms: 7000 },
          { type: 'exhale', ms: 8000 },
        ],
        60_000,
      ),
    ).toBe(3);
    expect(plannedCycles(CAJA, 1000)).toBe(1);
  });

  it('termina al completar el último ciclo, sin corte brusco: nivel 0 y progreso 1', () => {
    const s = createSession({ phases: SUAVE, totalMs: 30_000, now: () => 0 });
    expect(s.cycles).toBe(3);
    expect(s.plannedMs).toBe(30_000);
    const last = stateAt(SUAVE, 29_999, 3);
    expect(last).toMatchObject({ done: false, cycle: 2 });
    const end = stateAt(SUAVE, 30_000, 3);
    expect(end).toMatchObject({ done: true, level: 0, progress: 1, remainingMs: 0, cycle: 2 });
    expect(stateAt(SUAVE, 99_999, 3)).toMatchObject({ done: true, elapsedMs: 30_000 });
  });

  it('progress total y remainingMs avanzan con el tiempo', () => {
    const st = stateAt(SUAVE, 15_000, 3);
    expect(st.progress).toBeCloseTo(0.5);
    expect(st.remainingMs).toBe(15_000);
  });
});

describe('createSession: reloj, pausa y extensión', () => {
  const clock = () => {
    let t = 1000;
    return {
      now: () => t,
      advance: (ms: number) => {
        t += ms;
      },
    };
  };

  it('mide con el reloj inyectado y no corre antes de empezar', () => {
    const c = clock();
    const s = createSession({ phases: SUAVE, totalMs: 60_000, now: c.now });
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
    const s = createSession({ phases: SUAVE, totalMs: 60_000, now: c.now });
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
    const s = createSession({ phases: SUAVE, totalMs: 60_000, now: c.now });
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
    const s = createSession({ phases: SUAVE, totalMs: 20_000, now: c.now });
    s.start();
    c.advance(20_000);
    expect(s.state().done).toBe(true);
    s.extend(120_000); // +2 min = 12 ciclos de 10 s
    expect(s.cycles).toBe(14);
    expect(s.state().done).toBe(false);
    expect(s.plannedMs).toBe(140_000);
  });

  it('extend rechaza duraciones no válidas y no corrompe la sesión', () => {
    const s = createSession({ phases: SUAVE, totalMs: 20_000, now: () => 0 });
    for (const bad of [Number.NaN, 0, -1000, Infinity]) expect(() => s.extend(bad)).toThrow(RangeError);
    expect(s.cycles).toBe(2);
    expect(Number.isFinite(s.plannedMs)).toBe(true);
  });

  it('rechaza fases inválidas', () => {
    expect(() => createSession({ phases: [], totalMs: 60_000 })).toThrow(RangeError);
    expect(() => createSession({ phases: SUAVE, totalMs: 0 })).toThrow(RangeError);
    expect(() => createSession({ phases: SUAVE, totalMs: Number.NaN })).toThrow(RangeError);
  });
});
