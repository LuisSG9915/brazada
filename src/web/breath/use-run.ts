import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { createSession, cycleMs, type Session } from '../../shared/breath/engine';
import { applyTempo, isValidPhases, type Phase, type PhaseType } from '../../shared/breath/phases';
import type { SoundscapeId } from '../../shared/breath/sound';
import { createBreathSound, type BreathSound } from './audio';
import { playHaptic } from './haptics';

export type RunStage = 'idle' | 'countdown' | 'running' | 'paused' | 'done';
/** `cycleMs`: tiempo repartido en ciclos completos (base del ritmo guiado, sin diluirlo con el ciclo a medias). */
export type RunSummary = { cycles: number; cycleMs: number; activeMs: number; plannedMs: number; completed: boolean };

export const COUNTDOWN_MS = 3000;
export const TEMPO_STEP_MS = 500;
export const EXTEND_MS = 120_000;
/** Tope de una sesión: coincide con `minutes <= 60` y `duration_sec <= 3600` del esquema. */
export const MAX_SESSION_MS = 3_600_000;

const RING_LENGTH = 2 * Math.PI * 46;
const MIN_SCALE = 0.7;
const SCALE_RANGE = 0.38;

export type RunView = {
  count: number;
  phaseIdx: number;
  type: PhaseType;
  secondsLeft: number;
  phaseSecondsLeft: number;
  phaseProgressPct: number;
  cycle: number;
  totalCycles: number;
};

const EMPTY_VIEW: RunView = {
  count: 3,
  phaseIdx: 0,
  type: 'inhale',
  secondsLeft: 0,
  phaseSecondsLeft: 0,
  phaseProgressPct: 0,
  cycle: 0,
  totalCycles: 0,
};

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
  lastSoundAt: number;
  /** La app se ocultó durante la cuenta 3-2-1: se reinicia al volver. */
  hiddenInCountdown: boolean;
  /** Evita colisionar `bell('start')` y `phaseChime('inhale')` en el primer fotograma. */
  suppressInitialChime: boolean;
};

/** Cada cuánto se actualiza el sonido (ms): con rampas suaves no hace falta cada fotograma. */
const SOUND_UPDATE_MS = 50;

/**
 * Unifica el progreso visual de `inhale` + `inhale_topup` (suspiro fisiológico) para que la barra
 * lineal avance de forma continua de 0% a 100% sin saltar a 0% en medio de la misma subida.
 */
export function displayPhaseProgress(
  phases: readonly Phase[],
  phaseIdx: number,
  phaseProgress: number,
): { progress: number; remainingMs: number } {
  const cur = phases[phaseIdx];
  if (!cur) return { progress: 0, remainingMs: 0 };
  const clamped = Math.min(1, Math.max(0, phaseProgress));
  const remainingMs = cur.ms * (1 - clamped);
  const next = phases[phaseIdx + 1];
  const prev = phases[phaseIdx - 1];
  if (cur.type === 'inhale' && next?.type === 'inhale_topup') {
    const total = cur.ms + next.ms;
    return { progress: (cur.ms * clamped) / total, remainingMs };
  }
  if (cur.type === 'inhale_topup' && prev?.type === 'inhale') {
    const total = prev.ms + cur.ms;
    return { progress: (prev.ms + cur.ms * clamped) / total, remainingMs };
  }
  return { progress: clamped, remainingMs };
}

/**
 * Sesión de respiración en pantalla: cuenta 3-2-1, motor por timestamps y un solo bucle rAF.
 * El círculo, halo, anillo y barra de fase se mueven escribiendo estilos en sus refs (sin re-render
 * por fotograma); el estado de Preact solo cambia al pasar de fase o de segundo.
 */
export function useBreathRun(opts: {
  haptics: boolean;
  sound?: boolean;
  soundscape?: SoundscapeId;
  onFinish: (s: RunSummary) => void;
  onAutoPause?: () => void;
}) {
  const prefMode: SoundscapeId = opts.soundscape ?? (opts.sound ? 'oleaje' : 'silencio');
  const [stage, setStage] = useState<RunStage>('idle');
  const [view, setView] = useState<RunView>(EMPTY_VIEW);
  const [tempo, setTempo] = useState(0);
  const [base, setBase] = useState<Phase[]>([]);
  const [soundscape, setSoundscapeState] = useState<SoundscapeId>(prefMode);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const circleRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);
  const phaseBarRef = useRef<HTMLDivElement | null>(null);

  const e = useRef<Engine>({
    session: null,
    phases: [],
    base: [],
    doneMs: 0,
    doneCycles: 0,
    countdownEnd: 0,
    stage: 'idle',
    tempo: 0,
    pending: null,
    pendingAfterCycle: 0,
    lastKey: -1,
    lastSoundAt: 0,
    hiddenInCountdown: false,
    suppressInitialChime: false,
  });
  const hapticsRef = useRef(opts.haptics);
  hapticsRef.current = opts.haptics;
  const soundPrefRef = useRef<SoundscapeId>(prefMode);
  soundPrefRef.current = prefMode;
  const soundscapeRef = useRef<SoundscapeId>(prefMode);
  const lastActiveSoundscapeRef = useRef<SoundscapeId>(prefMode === 'silencio' ? 'oleaje' : prefMode);
  const soundRef = useRef<BreathSound | null>(null);
  const sound = () => (soundRef.current ??= createBreathSound());
  const onFinishRef = useRef(opts.onFinish);
  onFinishRef.current = opts.onFinish;
  const onAutoPauseRef = useRef(opts.onAutoPause);
  onAutoPauseRef.current = opts.onAutoPause;

  const setStageBoth = (s: RunStage) => {
    e.current.stage = s;
    setStage(s);
  };

  const summarize = (completed: boolean): RunSummary => {
    const r = e.current;
    const st = r.session?.state();
    const inSession = st ? (st.done ? r.session!.cycles : st.cycle) : 0;
    return {
      cycles: r.doneCycles + inSession,
      cycleMs: r.doneMs + inSession * cycleMs(r.phases),
      activeMs: r.doneMs + (st?.elapsedMs ?? 0),
      plannedMs: r.doneMs + (r.session?.plannedMs ?? 0),
      completed,
    };
  };

  const clearRefs = () => {
    if (circleRef.current) circleRef.current.style.transform = '';
    if (haloRef.current) {
      haloRef.current.style.transform = '';
      haloRef.current.style.opacity = '';
    }
    if (phaseBarRef.current) phaseBarRef.current.style.transform = '';
  };

  const finish = (completed: boolean) => {
    const summary = summarize(completed);
    if (soundscapeRef.current !== 'silencio') {
      if (completed) sound().bell('end');
      sound().stop();
    }
    setStageBoth('done');
    setAudioBlocked(false);
    clearRefs();
    onFinishRef.current(summary);
  };

  const showView = (next: RunView) =>
    setView((v) =>
      v.count === next.count &&
      v.phaseIdx === next.phaseIdx &&
      v.type === next.type &&
      v.secondsLeft === next.secondsLeft &&
      v.phaseSecondsLeft === next.phaseSecondsLeft &&
      v.cycle === next.cycle &&
      v.totalCycles === next.totalCycles
        ? v
        : next,
    );

  const syncPausedView = () => {
    const r = e.current;
    if (!r.session) return;
    const st = r.session.state();
    const total = r.doneMs + r.session.plannedMs;
    const disp = displayPhaseProgress(r.phases, st.phaseIdx, st.phaseProgress);
    setView((v) => ({
      ...v,
      secondsLeft: Math.ceil((total - r.doneMs - st.elapsedMs) / 1000),
      phaseSecondsLeft: Math.ceil(disp.remainingMs / 1000),
      phaseProgressPct: Math.round(disp.progress * 100),
      cycle: r.doneCycles + st.cycle,
      totalCycles: r.doneCycles + r.session!.cycles,
    }));
    if (ringRef.current && total > 0) {
      ringRef.current.style.strokeDashoffset = String(RING_LENGTH * (1 - (r.doneMs + st.elapsedMs) / total));
    }
  };

  useEffect(() => {
    if (stage !== 'countdown' && stage !== 'running') return;
    let id = 0;
    const tick = () => {
      const r = e.current;
      const now = performance.now();
      if (r.stage === 'countdown') {
        if (document.visibilityState === 'hidden') r.countdownEnd = now + COUNTDOWN_MS; // oculta: no avanza
        const count = Math.ceil((r.countdownEnd - now) / 1000);
        if (count <= 0) {
          r.session!.start();
          if (soundscapeRef.current !== 'silencio') {
            sound().start(soundscapeRef.current);
            sound().bell('start');
            if (soundscapeRef.current === 'campana') r.suppressInitialChime = true;
          }
          setStageBoth('running');
          return;
        }
        showView({
          ...EMPTY_VIEW,
          count,
          type: r.phases[0].type,
          secondsLeft: Math.ceil(r.session!.plannedMs / 1000),
          totalCycles: r.session!.cycles,
        });
        if (circleRef.current) circleRef.current.style.transform = `scale(${MIN_SCALE})`;
        if (haloRef.current) {
          haloRef.current.style.transform = 'scale(0.86)';
          haloRef.current.style.opacity = '0.28';
        }
        if (phaseBarRef.current) phaseBarRef.current.style.transform = 'scaleX(0)';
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
        if (st.done) {
          finish(true);
          return;
        }
        const key = st.cycle * 16 + st.phaseIdx;
        if (key !== r.lastKey) {
          r.lastKey = key;
          playHaptic(st.phase.type, hapticsRef.current);
          if (r.suppressInitialChime) {
            r.suppressInitialChime = false;
          } else if (soundscapeRef.current === 'campana') {
            sound().phaseChime(st.phase.type);
          }
        }
        const total = r.doneMs + r.session.plannedMs;
        if (
          (soundscapeRef.current === 'oleaje' || soundscapeRef.current === 'acorde') &&
          now - r.lastSoundAt >= SOUND_UPDATE_MS
        ) {
          r.lastSoundAt = now;
          sound().update(st.level, st.phase.type);
        }
        const disp = displayPhaseProgress(r.phases, st.phaseIdx, st.phaseProgress);
        if (circleRef.current) circleRef.current.style.transform = `scale(${MIN_SCALE + SCALE_RANGE * st.level})`;
        if (haloRef.current) {
          haloRef.current.style.transform = `scale(${0.86 + 0.3 * st.level})`;
          haloRef.current.style.opacity = String(0.28 + 0.42 * st.level);
        }
        if (ringRef.current && total > 0) {
          ringRef.current.style.strokeDashoffset = String(RING_LENGTH * (1 - (r.doneMs + st.elapsedMs) / total));
        }
        if (phaseBarRef.current) {
          phaseBarRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, disp.progress))})`;
        }
        showView({
          count: 0,
          phaseIdx: st.phaseIdx,
          type: st.phase.type,
          cycle: r.doneCycles + st.cycle,
          totalCycles: r.doneCycles + r.session.cycles,
          secondsLeft: Math.ceil((total - r.doneMs - st.elapsedMs) / 1000),
          phaseSecondsLeft: Math.ceil(disp.remainingMs / 1000),
          phaseProgressPct: Math.round(disp.progress * 100),
        });
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [stage]);

  // En segundo plano la sesión no corre: se pausa y muestra los controles para no dejar la pantalla atascada.
  useEffect(() => {
    const onVisibility = () => {
      const r = e.current;
      if (document.visibilityState === 'hidden') {
        if (r.stage === 'running') {
          pause();
          onAutoPauseRef.current?.();
        } else if (r.stage === 'countdown') {
          r.hiddenInCountdown = true;
        }
      } else if (r.hiddenInCountdown) {
        r.hiddenInCountdown = false;
        if (r.stage === 'countdown') r.countdownEnd = performance.now() + COUNTDOWN_MS;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const start = useCallback((phases: Phase[], totalMs: number) => {
    if (!isValidPhases(phases)) return;
    const r = e.current;
    const mode = soundPrefRef.current;
    r.session = createSession({ phases, totalMs });
    Object.assign(r, {
      phases,
      base: phases,
      doneMs: 0,
      doneCycles: 0,
      tempo: 0,
      pending: null,
      pendingAfterCycle: 0,
      lastKey: -1,
      lastSoundAt: 0,
      hiddenInCountdown: false,
      suppressInitialChime: false,
    });
    soundscapeRef.current = mode;
    setSoundscapeState(mode);
    setAudioBlocked(false);
    if (mode !== 'silencio') {
      lastActiveSoundscapeRef.current = mode;
      // Llamado dentro del toque de arranque: permite desbloquear Web Audio en iOS/WebView.
      void sound()
        .prepare()
        .then((ok) => {
          if (e.current.stage !== 'idle' && e.current.stage !== 'done' && soundscapeRef.current !== 'silencio') {
            setAudioBlocked(!ok);
          }
        });
    }
    r.countdownEnd = performance.now() + COUNTDOWN_MS;
    setBase(phases);
    setTempo(0);
    setView({
      ...EMPTY_VIEW,
      type: phases[0].type,
      secondsLeft: Math.ceil(r.session.plannedMs / 1000),
      totalCycles: r.session.cycles,
    });
    setStageBoth('countdown');
  }, []);

  const pause = () => {
    if (e.current.stage !== 'running') return;
    e.current.session?.pause();
    if (soundscapeRef.current !== 'silencio') sound().setMuted(true);
    setStageBoth('paused');
  };

  const resume = () => {
    if (e.current.stage !== 'paused') return;
    e.current.session?.resume();
    if (soundscapeRef.current !== 'silencio') {
      sound().setMuted(false);
      sound().start(soundscapeRef.current);
    }
    setStageBoth('running');
  };

  const stop = () => {
    if (e.current.stage === 'idle' || e.current.stage === 'done') return;
    finish(false);
  };

  /** Cambia el paisaje sonoro en esta sesión (no sobreescribe `localStorage`). */
  const setSoundscape = (mode: SoundscapeId) => {
    soundscapeRef.current = mode;
    setSoundscapeState(mode);
    if (mode === 'silencio') {
      setAudioBlocked(false);
      sound().stop();
      return;
    }
    lastActiveSoundscapeRef.current = mode;
    void sound()
      .prepare()
      .then((ok) => {
        if (soundscapeRef.current === mode) setAudioBlocked(!ok);
      });
    if (e.current.stage === 'running') {
      sound().setMuted(false);
      sound().setMode(mode);
    }
  };

  /** Silencia o reactiva el sonido (recordando el último paisaje activo) sin reiniciar la sesión. */
  const toggleSound = () => {
    if (soundscapeRef.current !== 'silencio') {
      setSoundscape('silencio');
    } else {
      setSoundscape(lastActiveSoundscapeRef.current);
    }
  };

  // Al salir de la pantalla no queda sonando nada.
  useEffect(
    () => () => {
      soundRef.current?.stop();
    },
    [],
  );

  const reset = () => {
    e.current.session = null;
    setAudioBlocked(false);
    clearRefs();
    setStageBoth('idle');
  };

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
    if (!canExtend()) return;
    e.current.session!.extend(EXTEND_MS);
    if (e.current.stage === 'paused') syncPausedView();
  };

  const soundOn = soundscape !== 'silencio';

  return {
    stage,
    view,
    tempo,
    soundscape,
    soundOn,
    audioBlocked,
    setSoundscape,
    toggleSound,
    circleRef,
    haloRef,
    ringRef,
    phaseBarRef,
    start,
    pause,
    resume,
    stop,
    reset,
    adjustTempo,
    canTempo,
    extend,
    canExtend,
  };
}
