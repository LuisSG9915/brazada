import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { createSession, cycleMs, type Session } from '../../shared/breath/engine';
import { applyTempo, isValidPhases, type Phase, type PhaseType } from '../../shared/breath/phases';
import { playHaptic } from './haptics';

export type RunStage = 'idle' | 'countdown' | 'running' | 'paused' | 'done';
export type RunSummary = { cycles: number; activeMs: number; plannedMs: number; completed: boolean };

export const COUNTDOWN_MS = 3000;
export const TEMPO_STEP_MS = 500;
export const EXTEND_MS = 120_000;
/** Tope de una sesión: coincide con `minutes <= 60` y `duration_sec <= 3600` del esquema. */
export const MAX_SESSION_MS = 3_600_000;

const RING_LENGTH = 2 * Math.PI * 46;
const MIN_SCALE = 0.7;
const SCALE_RANGE = 0.38;

type View = { count: number; phaseIdx: number; type: PhaseType; secondsLeft: number; cycle: number };
const EMPTY_VIEW: View = { count: 3, phaseIdx: 0, type: 'inhale', secondsLeft: 0, cycle: 0 };

type Engine = {
  session: Session | null;
  phases: Phase[];
  base: Phase[];
  doneMs: number;
  doneCycles: number;
  countdownEnd: number;
  stage: RunStage;
  tempo: number;
  pending: Phase[] | null;
  pendingAfterCycle: number;
  lastKey: number;
};

/**
 * Sesión de respiración en pantalla: cuenta 3-2-1, motor por timestamps y un solo bucle rAF.
 * El círculo y el anillo se mueven escribiendo estilos en sus refs (sin re-render por fotograma);
 * el estado de React solo cambia al pasar de fase o de segundo.
 */
export function useBreathRun(opts: { haptics: boolean; onFinish: (s: RunSummary) => void }) {
  const [stage, setStage] = useState<RunStage>('idle');
  const [view, setView] = useState<View>(EMPTY_VIEW);
  const [tempo, setTempo] = useState(0);
  const [base, setBase] = useState<Phase[]>([]);
  const circleRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const e = useRef<Engine>({
    session: null, phases: [], base: [], doneMs: 0, doneCycles: 0, countdownEnd: 0, stage: 'idle',
    tempo: 0, pending: null, pendingAfterCycle: 0, lastKey: -1,
  });
  const hapticsRef = useRef(opts.haptics);
  hapticsRef.current = opts.haptics;
  const onFinishRef = useRef(opts.onFinish);
  onFinishRef.current = opts.onFinish;

  const setStageBoth = (s: RunStage) => { e.current.stage = s; setStage(s); };

  const summarize = (completed: boolean): RunSummary => {
    const r = e.current;
    const st = r.session?.state();
    return {
      cycles: r.doneCycles + (st ? (st.done ? r.session!.cycles : st.cycle) : 0),
      activeMs: r.doneMs + (st?.elapsedMs ?? 0),
      plannedMs: r.doneMs + (r.session?.plannedMs ?? 0),
      completed,
    };
  };

  const finish = (completed: boolean) => {
    const summary = summarize(completed);
    setStageBoth('done');
    if (circleRef.current) circleRef.current.style.transform = '';
    onFinishRef.current(summary);
  };

  const showView = (next: View) =>
    setView((v) => (v.count === next.count && v.phaseIdx === next.phaseIdx && v.secondsLeft === next.secondsLeft && v.cycle === next.cycle ? v : next));

  useEffect(() => {
    if (stage !== 'countdown' && stage !== 'running') return;
    let id = 0;
    const tick = () => {
      const r = e.current;
      const now = performance.now();
      if (r.stage === 'countdown') {
        const count = Math.ceil((r.countdownEnd - now) / 1000);
        if (count <= 0) {
          r.session!.start();
          setStageBoth('running');
          return;
        }
        showView({ ...EMPTY_VIEW, count, type: r.phases[0].type, secondsLeft: Math.ceil(r.session!.plannedMs / 1000) });
        if (circleRef.current) circleRef.current.style.transform = `scale(${MIN_SCALE})`;
      } else if (r.stage === 'running' && r.session) {
        let st = r.session.state();
        // El cambio de ritmo entra al empezar el siguiente ciclo: así el círculo no da saltos.
        if (r.pending && st.cycle > r.pendingAfterCycle) {
          const len = cycleMs(r.phases);
          r.doneCycles += st.cycle;
          r.doneMs += st.cycle * len;
          const remaining = r.session.plannedMs - st.cycle * len;
          r.phases = r.pending;
          r.pending = null;
          r.session = createSession({ phases: r.phases, totalMs: remaining });
          r.session.start();
          st = r.session.state();
        }
        if (st.done) { finish(true); return; }
        const key = st.cycle * 16 + st.phaseIdx;
        if (key !== r.lastKey) {
          r.lastKey = key;
          playHaptic(st.phase.type, hapticsRef.current);
        }
        const total = r.doneMs + r.session.plannedMs;
        if (circleRef.current) circleRef.current.style.transform = `scale(${MIN_SCALE + SCALE_RANGE * st.level})`;
        if (ringRef.current) ringRef.current.style.strokeDashoffset = String(RING_LENGTH * (1 - (r.doneMs + st.elapsedMs) / total));
        showView({
          count: 0, phaseIdx: st.phaseIdx, type: st.phase.type, cycle: r.doneCycles + st.cycle,
          secondsLeft: Math.ceil((total - r.doneMs - st.elapsedMs) / 1000),
        });
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [stage]);

  const start = useCallback((phases: Phase[], totalMs: number) => {
    if (!isValidPhases(phases)) return;
    const r = e.current;
    r.session = createSession({ phases, totalMs });
    Object.assign(r, { phases, base: phases, doneMs: 0, doneCycles: 0, tempo: 0, pending: null, pendingAfterCycle: 0, lastKey: -1 });
    r.countdownEnd = performance.now() + COUNTDOWN_MS;
    setBase(phases);
    setTempo(0);
    setView({ ...EMPTY_VIEW, type: phases[0].type, secondsLeft: Math.ceil(r.session.plannedMs / 1000) });
    setStageBoth('countdown');
  }, []);

  const pause = () => {
    if (e.current.stage !== 'running') return;
    e.current.session?.pause();
    setStageBoth('paused');
  };
  const resume = () => {
    if (e.current.stage !== 'paused') return;
    e.current.session?.resume();
    setStageBoth('running');
  };
  const stop = () => {
    if (e.current.stage === 'idle' || e.current.stage === 'done') return;
    finish(false);
  };
  const reset = () => { e.current.session = null; setStageBoth('idle'); };

  const adjustTempo = (dir: 1 | -1) => {
    const r = e.current;
    const next = r.tempo + dir * TEMPO_STEP_MS;
    const phases = applyTempo(r.base, next);
    if (!phases) return;
    r.tempo = next;
    r.pending = phases;
    r.pendingAfterCycle = r.session?.state().cycle ?? 0;
    setTempo(next);
  };
  const canTempo = (dir: 1 | -1) => base.length > 0 && applyTempo(base, tempo + dir * TEMPO_STEP_MS) !== null;

  const canExtend = () => {
    const r = e.current;
    return !!r.session && r.doneMs + r.session.plannedMs + EXTEND_MS + 30_000 <= MAX_SESSION_MS; // +30 s: el redondeo a ciclos
  };
  const extend = () => {
    if (canExtend()) e.current.session!.extend(EXTEND_MS);
  };

  return { stage, view, tempo, circleRef, ringRef, start, pause, resume, stop, reset, adjustTempo, canTempo, extend, canExtend };
}
