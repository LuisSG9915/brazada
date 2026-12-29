import { useEffect, useRef, useState } from 'preact/hooks';
import type { Step } from '../../shared/breath/intense';
import { createIntenseSession, type IntenseSession, type IntenseState } from '../../shared/breath/intense-session';
import type { PhaseType } from '../../shared/breath/phases';
import { stopTracks } from '../audio-engine';
import { useBackHandler } from '../back';
import { useWakeLock } from '../pool-shared';
import { createBreathSound, type BreathSound } from './audio';
import { playHaptic } from './haptics';

export type IntenseSummary = { activeMs: number; breaths: number; holds: number; completed: boolean };
export type IntenseStage = 'idle' | 'countdown' | 'running' | 'done';

const COUNTDOWN_MS = 3000;
/** Sin cuadros durante más tiempo: el teléfono se durmió. No se sigue como si nada. */
const ASLEEP_MS = 5000;
/** La toma de aire de Apnea, dentro del descanso. */
const INHALE_CUE_MS = 4000;
const MIN_SCALE = 0.7;
const SCALE_RANGE = 0.38;

const HAPTIC: Record<Step['kind'], PhaseType> = {
  respirar: 'inhale',
  retener: 'hold',
  recuperar: 'inhale',
  normal: 'exhale',
};

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** En Apnea, los últimos segundos antes de aguantar son para tomar aire. */
export const isInhaleCue = (s: IntenseState, next: Step | undefined): boolean =>
  s.step.kind === 'normal' && next?.kind === 'retener' && s.stepRemainingMs <= INHALE_CUE_MS;

/**
 * Práctica intensa en pantalla. Sin pausa a propósito: si la app pasa al fondo o el teléfono se duerme, termina,
 * porque nadie estaría mirando una retención.
 */
export function useIntenseRun(o: { bell: boolean; haptics: boolean; onFinish: (s: IntenseSummary) => void }) {
  const [stage, setStage] = useState<IntenseStage>('idle');
  const [count, setCount] = useState(3);
  const [state, setState] = useState<IntenseState | null>(null);
  const [inhaleCue, setInhaleCue] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const circleRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<BreathSound | null>(null);
  const sound = () => (soundRef.current ??= createBreathSound());
  const opts = useRef(o);
  opts.current = o;
  const e = useRef({
    stage: 'idle' as IntenseStage,
    session: null as IntenseSession | null,
    steps: [] as Step[],
    countdownEnd: 0,
    last: null as IntenseState | null,
    lastAt: 0,
    lastWallAt: 0,
    viewKey: '',
    signalKey: '',
    still: false,
  });

  /** En algunos teléfonos `performance.now` se detiene al dormir: también se mira la hora. */
  const slept = () => Math.max(performance.now() - e.current.lastAt, Date.now() - e.current.lastWallAt) > ASLEEP_MS;

  const go = (s: IntenseStage) => {
    e.current.stage = s;
    setStage(s);
  };

  const finish = (at: IntenseState | null, completed: boolean) => {
    if (opts.current.bell) {
      if (completed) sound().bell('end');
      sound().stop();
    }
    setAudioBlocked(false);
    go('done');
    opts.current.onFinish({
      activeMs: at?.elapsedMs ?? 0,
      breaths: at?.breaths ?? 0,
      holds: at?.holds ?? 0,
      completed,
    });
  };

  /** Campana y vibración: al cambiar de paso, en la toma de aire de Apnea y en cada fase de la recuperación. */
  const signal = (st: IntenseState, cue: boolean) => {
    const r = e.current;
    const inner = cue ? 'inhale' : st.step.kind === 'recuperar' ? st.phase!.type : '';
    const key = `${st.stepIdx}:${inner}`;
    if (key === r.signalKey) return;
    const newStep = !r.signalKey.startsWith(`${st.stepIdx}:`);
    r.signalKey = key;
    playHaptic(newStep || !inner ? HAPTIC[st.step.kind] : inner, opts.current.haptics);
    if (!opts.current.bell) return;
    retryAudio(); // el sistema pudo suspender el audio a mitad
    if (newStep || !inner) sound().bell('start');
    else sound().phaseChime(inner);
  };

  const draw = () => {
    const r = e.current;
    if (!r.session) return;
    const st = r.session.state();
    r.last = st;
    r.lastAt = performance.now();
    r.lastWallAt = Date.now();
    if (st.done) return finish(st, true);
    const cue = isInhaleCue(st, r.steps[st.stepIdx + 1]);
    signal(st, cue);
    if (circleRef.current && !r.still)
      circleRef.current.style.transform = `scale(${MIN_SCALE + SCALE_RANGE * st.level})`;
    const key = [st.stepIdx, st.phase?.type, st.breath, Math.ceil(st.stepRemainingMs / 1000), cue].join();
    if (key === r.viewKey) return;
    r.viewKey = key;
    setInhaleCue(cue);
    setState(st);
  };

  useEffect(() => {
    if (stage !== 'countdown' && stage !== 'running') return;
    let id = 0;
    const tick = () => {
      const r = e.current;
      const now = performance.now();
      if (r.stage === 'countdown') {
        const left = Math.ceil((r.countdownEnd - now) / 1000);
        if (left > 0) setCount(left);
        else {
          r.session!.start();
          r.lastAt = now;
          r.lastWallAt = Date.now();
          if (opts.current.bell) sound().start('campana');
          go('running');
          draw();
          return;
        }
      } else if (r.stage === 'running') {
        if (slept()) return finish(r.last, false);
        draw();
      }
      if (e.current.stage === 'countdown' || e.current.stage === 'running') id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [stage]);

  useEffect(() => {
    const onVisibility = () => {
      const r = e.current;
      if (document.visibilityState !== 'hidden') return;
      if (r.stage === 'countdown') {
        sound().stop();
        setAudioBlocked(false);
        go('idle');
      } else if (r.stage === 'running') {
        finish(slept() ? r.last : r.session!.state(), false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => () => soundRef.current?.stop(), []);

  /** Activa el audio y avisa si no se pudo. La primera vez, dentro de un toque: el navegador solo lo deja así. */
  const retryAudio = () => {
    if (!opts.current.bell) return;
    void sound()
      .prepare()
      .then((ok) => {
        const { stage: now } = e.current;
        if (now === 'countdown' || now === 'running') setAudioBlocked(!ok);
      });
  };

  const start = (steps: Step[]) => {
    void stopTracks();
    Object.assign(e.current, {
      session: createIntenseSession({ steps }),
      steps,
      countdownEnd: performance.now() + COUNTDOWN_MS,
      last: null,
      viewKey: '',
      signalKey: '',
      still: reducedMotion(),
    });
    setState(null);
    setCount(3);
    setAudioBlocked(false);
    retryAudio();
    go('countdown');
  };

  const release = () => {
    if (e.current.stage !== 'running') return;
    e.current.session!.release();
    draw();
  };

  const stop = () => {
    const r = e.current;
    if (r.stage === 'countdown') finish(null, false);
    else if (r.stage === 'running') finish(r.session!.state(), false);
  };

  const active = stage === 'countdown' || stage === 'running';
  useWakeLock(active);
  useBackHandler(active, stop);

  return {
    stage,
    count,
    state,
    inhaleCue,
    start,
    release,
    stop,
    reset: () => go('idle'),
    audioBlocked,
    retryAudio,
    circleRef,
  };
}
