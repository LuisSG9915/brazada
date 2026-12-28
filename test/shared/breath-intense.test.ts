import { expect, it } from 'vitest';
import { buildSteps, HOLD_OPTIONS, INTENSE_IDS, stepsMs, type HoldSec } from '../../src/shared/breath/intense';
import { createIntenseSession } from '../../src/shared/breath/intense-session';

it.each([
  ['rondas', 30, 516],
  ['rondas', 90, 696],
  ['apnea', 30, 660],
  ['apnea', 90, 1020],
  ['kapalabhati', 30, 240],
  ['conectada', 30, 360],
] as const)('%s con %i s dura %i s', (id, hold, total) => {
  expect(stepsMs(buildSteps(id, hold))).toBe(total * 1000);
});

it('los descansos de Apnea son cada vez más cortos', () => {
  const normal = buildSteps('apnea', 30)
    .filter((s) => s.kind === 'normal')
    .map((s) => s.ms / 1000);
  expect(normal).toEqual([120, 90, 75, 60, 45, 30, 60]);
});

it('ninguna retención pasa de 90 s y todas terminan con 60 s normales', () => {
  for (const id of INTENSE_IDS)
    for (const h of HOLD_OPTIONS) {
      const steps = buildSteps(id, h);
      expect(Math.max(0, ...steps.filter((s) => s.kind === 'retener').map((s) => s.ms))).toBeLessThanOrEqual(90_000);
      expect(steps.at(-1)).toMatchObject({ kind: 'normal', ms: 60_000, phases: null });
    }
  expect(() => buildSteps('apnea', 120 as HoldSec)).toThrow(RangeError);
});

it('cada paso sabe su ronda; preparación y cierre no tienen', () => {
  const holds = buildSteps('apnea', 30).filter((s) => s.kind === 'retener');
  expect(holds.map((s) => [s.round, s.rounds, s.lungs])).toEqual([1, 2, 3, 4, 5, 6].map((r) => [r, 6, 'lleno']));
  expect(buildSteps('apnea', 30)[0].round).toBe(0);
  expect(buildSteps('rondas', 30).at(-1)?.round).toBe(0);
  expect(buildSteps('rondas', 30).filter((s) => s.lungs === 'vacio')).toHaveLength(3);
});

const at = (id: (typeof INTENSE_IDS)[number], hold: HoldSec = 30) => {
  let t = 1000;
  const s = createIntenseSession({ steps: buildSteps(id, hold), now: () => t });
  s.start();
  return { s, to: (sec: number) => ((t = 1000 + sec * 1000), s.state()) };
};

it('Rondas pasa de respirar a retener en su momento', () => {
  const { to } = at('rondas');
  expect(to(89.9)).toMatchObject({ step: { kind: 'respirar' }, breath: 30, canRelease: false, holds: 0 });
  expect(to(90)).toMatchObject({
    step: { kind: 'retener', lungs: 'vacio' },
    breath: 0,
    phase: null,
    level: 0,
    canRelease: true,
    breaths: 30,
    holds: 1,
    stepRemainingMs: 30_000,
  });
  expect(to(119.9).step.kind).toBe('retener');
  expect(to(120)).toMatchObject({ step: { kind: 'recuperar' }, phase: { type: 'inhale' } });
});

it('«Respirar ya» cierra la retención y adelanta lo demás; un doble toque no salta otro paso', () => {
  const { s, to } = at('rondas');
  const before = to(100);
  s.release();
  const after = s.state();
  expect(after).toMatchObject({ step: { kind: 'recuperar' }, phase: { type: 'inhale' }, canRelease: false });
  expect(after.elapsedMs).toBe(100_000);
  expect(before.remainingMs - after.remainingMs).toBe(20_000);
  s.release();
  expect(s.state()).toEqual(after);
});

it('la retención con aire de la recuperación también se puede cortar', () => {
  const { s, to } = at('rondas');
  expect(to(123)).toMatchObject({ step: { kind: 'recuperar' }, phase: { type: 'hold' }, level: 1, canRelease: true });
  s.release();
  expect(s.state()).toMatchObject({ step: { kind: 'normal', ms: 15_000 }, stepRemainingMs: 15_000 });
});

it('fuera de una retención «Respirar ya» no hace nada', () => {
  const { s, to } = at('rondas');
  for (const sec of [10, 145, 515, 600]) {
    const st = to(sec);
    expect(st.canRelease).toBe(false);
    s.release();
    expect(s.state()).toEqual(st);
  }
});

it('un salto de reloj cae en el paso correcto y nunca pasa del total', () => {
  const { to } = at('rondas');
  // Ronda 1: 142 s; descanso: 15 s; quedan 43 s de la ronda 2.
  expect(to(200)).toMatchObject({ step: { kind: 'respirar', round: 2 }, breath: 15, breaths: 44, holds: 1 });
  expect(to(9999)).toMatchObject({ done: true, elapsedMs: 516_000, remainingMs: 0, breaths: 90, holds: 3 });
});

it('cuenta respiraciones y retenciones de cada práctica', () => {
  expect(at('conectada').to(9999)).toMatchObject({ breaths: 75, holds: 0 });
  expect(at('kapalabhati').to(9999)).toMatchObject({ breaths: 90, holds: 0 });
  expect(at('apnea').to(9999)).toMatchObject({ breaths: 0, holds: 6 });
});

it('Apnea retiene con aire', () => {
  expect(at('apnea').to(121)).toMatchObject({ step: { kind: 'retener' }, level: 1, canRelease: true });
});

it('reconoce el cierre aunque el reloj dé fracciones', () => {
  for (let k = 0; k < 200; k++) {
    let t = 0.1 + k * 0.037;
    const s = createIntenseSession({ steps: buildSteps('apnea', 30), now: () => t });
    s.start();
    for (let i = 0; i < 30 && !s.state().last; i++) {
      t += s.state().step.kind === 'retener' ? 7.3331 + k / 7 : s.state().stepRemainingMs + 0.0137;
      s.release();
    }
    t += 1234.567;
    expect(s.state()).toMatchObject({ last: true, step: { kind: 'normal', ms: 60_000 } });
  }
  const { to } = at('apnea');
  expect(to(1).last).toBe(false);
});
