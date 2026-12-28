import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ArcPart, Segment } from '../../shared/breath/arc';
import type { Phase, PhaseType } from '../../shared/breath/phases';
import { createSession, type Session, type SessionState } from '../../shared/breath/session';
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
  /** Parte de la sesión; null si es de un solo ritmo. Los ciclos se cuentan dentro de ella. */
  part: ArcPart | null;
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
  part: null,
  cycle: 0,
  totalCycles: 0,
};

type Engine = {
  session: Session | null;
  countdownEnd: number;
  stage: RunStage;
  tempo: number;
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

function viewOf(st: SessionState): RunView {
  const phase = displayPhaseProgress(st.phases, st.phaseIdx, st.phaseProgress);
  return {
    count: 0,
    phaseIdx: st.phaseIdx,
    type: st.phase.type,
    part: st.part,
    cycle: st.partCycle,
    totalCycles: st.partCycles,
    secondsLeft: Math.ceil(st.remainingMs / 1000),
    phaseSecondsLeft: Math.ceil(phase.remainingMs / 1000),
    phaseProgressPct: Math.round(phase.progress * 100),
  };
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
  const [soundscape, setSoundscapeState] = useState<SoundscapeId>(prefMode);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const circleRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);
  const phaseBarRef = useRef<HTMLDivElement | null>(null);

  const e = useRef<Engine>({
    session: null,
    countdownEnd: 0,
    stage: 'idle',
    tempo: 0,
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
    return {
      cycles: st?.doneCycles ?? 0,
      cycleMs: st?.doneMs ?? 0,
      activeMs: st?.elapsedMs ?? 0,
      plannedMs: r.session?.plannedMs ?? 0,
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
      v.part === next.part &&
      v.cycle === next.cycle &&
      v.totalCycles === next.totalCycles
        ? v
        : next,
    );

  const drawRing = (st: SessionState) => {
    if (ringRef.current) ringRef.current.style.strokeDashoffset = String(RING_LENGTH * (1 - st.progress));
  };

  /** +2 min y el ritmo se ven al instante, también en pausa, cuando no corre el bucle. */
  const syncView = () => {
    const st = e.current.session?.state();
    if (!st) return;
    showView(viewOf(st));
    drawRing(st);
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
          ...viewOf(r.session!.state()),
          count,
        });
        if (circleRef.current) circleRef.current.style.transform = `scale(${MIN_SCALE})`;
        if (haloRef.current) {
          haloRef.current.style.transform = 'scale(0.86)';
          haloRef.current.style.opacity = '0.28';
        }
        if (phaseBarRef.current) phaseBarRef.current.style.transform = 'scaleX(0)';
      } else if (r.stage === 'running' && r.session) {
        const st = r.session.state();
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
        if (
          (soundscapeRef.current === 'oleaje' || soundscapeRef.current === 'acorde') &&
          now - r.lastSoundAt >= SOUND_UPDATE_MS
        ) {
          r.lastSoundAt = now;
          sound().update(st.level, st.phase.type);
        }
        const next = viewOf(st);
        if (circleRef.current) circleRef.current.style.transform = `scale(${MIN_SCALE + SCALE_RANGE * st.level})`;
        if (haloRef.current) {
          haloRef.current.style.transform = `scale(${0.86 + 0.3 * st.level})`;
          haloRef.current.style.opacity = String(0.28 + 0.42 * st.level);
        }
        drawRing(st);
        if (phaseBarRef.current) {
          phaseBarRef.current.style.transform = `scaleX(${Math.min(1, Math.max(0, displayPhaseProgress(st.phases, st.phaseIdx, st.phaseProgress).progress))})`;
        }
        showView(next);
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

  const start = useCallback((segments: Segment[]) => {
    const r = e.current;
    const mode = soundPrefRef.current;
    r.session = createSession({ segments });
    Object.assign(r, {
      tempo: 0,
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
    setTempo(0);
    setView({ ...viewOf(r.session.state()), count: EMPTY_VIEW.count });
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
    if (!r.session?.canTempo(next)) return;
    r.session.setTempo(next);
    r.tempo = next;
    setTempo(next);
    syncView();
  };
  const canTempo = (dir: 1 | -1) => e.current.session?.canTempo(tempo + dir * TEMPO_STEP_MS) ?? false;

  const canExtend = () => {
    const r = e.current;
    return !!r.session && r.session.plannedMs + EXTEND_MS + 30_000 <= MAX_SESSION_MS; // +30 s: el redondeo a ciclos
  };
  const extend = () => {
    if (!canExtend()) return;
    e.current.session!.extend(EXTEND_MS);
    syncView();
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
