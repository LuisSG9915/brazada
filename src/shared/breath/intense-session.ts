/**
 * Reloj de una práctica intensa. El estado sale siempre de `now - inicio`; soltar una retención acorta ese paso
 * a lo que ya duró y adelanta los demás. No hay pausa: la práctica sigue o termina.
 */
import { cycleMs, stateAt } from './engine';
import { stepsMs, type Step } from './intense';
import type { Phase } from './phases';

export type IntenseState = {
  stepIdx: number;
  step: Step;
  stepRemainingMs: number;
  /** null en los pasos sin ritmo guiado. */
  phase: Phase | null;
  phaseRemainingMs: number;
  /** Llenado del pulmón, 0..1. */
  level: number;
  /** Respiración en curso del paso, desde 1; 0 sin ritmo guiado. */
  breath: number;
  /** Hay una retención que se puede cortar. */
  canRelease: boolean;
  elapsedMs: number;
  remainingMs: number;
  done: boolean;
  /** Es el paso de cierre. */
  last: boolean;
  /** Respiraciones completas en los pasos `respirar`. */
  breaths: number;
  /** Retenciones iniciadas, sin contar la de recuperación. */
  holds: number;
};

export type IntenseSession = { start(): void; release(): void; state(): IntenseState };

const cyclesIn = (s: Step, ms: number): number => (s.phases ? Math.floor(ms / cycleMs(s.phases)) : 0);

export function createIntenseSession(o: { steps: Step[]; now?: () => number }): IntenseSession {
  if (!o.steps.length) throw new RangeError('sin_pasos');
  const now = o.now ?? (() => performance.now());
  let steps = o.steps;
  let since: number | null = null;

  const state = (): IntenseState => {
    const total = stepsMs(steps);
    const elapsedMs = since === null ? 0 : Math.min(total, Math.max(0, now() - since));
    const done = elapsedMs >= total;
    let stepIdx = 0;
    let startMs = 0;
    while (stepIdx < steps.length - 1 && elapsedMs >= startMs + steps[stepIdx].ms) startMs += steps[stepIdx++].ms;
    const step = steps[stepIdx];
    const inStep = elapsedMs - startMs;
    const guided = step.phases && stateAt(step.phases, inStep, step.ms / cycleMs(step.phases));
    const past = steps.slice(0, stepIdx);
    const breathing = [...past.map((s) => [s, s.ms] as const), [step, inStep] as const].filter(
      ([s]) => s.kind === 'respirar',
    );
    return {
      stepIdx,
      step,
      stepRemainingMs: step.ms - inStep,
      phase: guided ? guided.phase : null,
      phaseRemainingMs: guided ? guided.phase.ms * (1 - guided.phaseProgress) : 0,
      level: guided ? guided.level : step.lungs === 'lleno' ? 1 : 0,
      breath: guided ? guided.cycle + 1 : 0,
      canRelease: !done && (step.kind === 'retener' || guided?.phase.type === 'hold'),
      elapsedMs,
      remainingMs: total - elapsedMs,
      done,
      last: stepIdx === steps.length - 1,
      breaths: breathing.reduce((sum, [s, ms]) => sum + cyclesIn(s, ms), 0),
      holds: steps.slice(0, stepIdx + 1).filter((s) => s.kind === 'retener').length,
    };
  };

  return {
    start() {
      since ??= now();
    },
    release() {
      const st = state();
      if (!st.canRelease) return;
      const spent = st.step.ms - st.stepRemainingMs;
      steps = steps.map((s, i) => (i === st.stepIdx ? { ...s, ms: spent } : s));
    },
    state,
  };
}
