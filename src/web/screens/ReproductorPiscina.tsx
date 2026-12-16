import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { fmtMmSs } from '../../shared/css';
import type { SuggestedSwimBlock, SuggestedWorkout } from '../../shared/workout-templates';
import { EffortPicker } from '../components/EffortPicker';
import { useBackHandler } from '../back';
import { useDialogFocus } from '../a11y';
import { getUserTz, queryDate, todayLocal } from '../today';
import { scheduleWatchMerge } from '../health-connect';
import {
  clearWorkoutMediaSession,
  loadAudioProfile,
  loadMediaKeys,
  loadSoundMode,
  playDone,
  playGo,
  playTick,
  saveAudioProfile,
  saveMediaKeys,
  saveSoundMode,
  setupWorkoutMediaSession,
  startMediaKeepAlive,
  stopMediaKeepAlive,
  updateWorkoutMediaSession,
  type AudioProfile,
  type SoundMode,
} from '../workout-audio';

export type SwimDraft = { date?: string; suggestionId?: string | null; workout: SuggestedWorkout };

export const SPLASH_HOLD_MS = 600;
export const CSS_TEST_META_KEY = 'brazada.pool.css_test';
export const CSS_REST_OPTIONS_MIN = [5, 6, 7, 8, 9, 10] as const;

type State = {
  block: number;
  /** Repeticiones ya terminadas de cada bloque. */
  done: number[];
  /** `ready`: en la pared; `swim`: nadando; `rest`: descanso hasta la salida. */
  phase: 'ready' | 'swim' | 'rest' | 'summary';
  /** Instante en que termina la cuenta atrás (salida o descanso), o empezó la repetición. */
  clockAtMs: number | null;
  startedAtMs: number | null;
};

type PoolPersisted = State & {
  splashLock?: boolean;
  paceClock?: boolean;
};

const BLOCK_LABEL: Record<string, string> = { calentamiento: 'Calentamiento', tecnica: 'Técnica', principal: 'Principal', afloje: 'Afloje' };
const POOL_SOUND_LABEL: Record<SoundMode, string> = { voice: 'Voz', beeps: 'Pitidos', mute: 'Silencio' };
const POOL_SOUND_ORDER: SoundMode[] = ['voice', 'beeps', 'mute'];
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const olympicSec = (nowMs: number) => String(Math.floor(nowMs / 1000) % 60).padStart(2, '0');

export const poolMetaKey = (d: SwimDraft) => `brazada.pool:${d.date ?? ''}:${d.workout.template_id ?? d.workout.title}`;

function freshState(d: SwimDraft): State {
  return {
    block: 0,
    done: d.workout.swim_blocks!.map(() => 0),
    phase: 'ready',
    clockAtMs: null,
    startedAtMs: null,
  };
}

function vibrateShort(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(40);
    }
  } catch {
    // vibración no disponible
  }
}

function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let sentinel: { release(): Promise<void> } | null = null;
    let mounted = true;
    const acquire = async () => {
      try {
        const lock = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen');
        if (mounted) sentinel = lock ?? null;
        else await lock?.release();
      } catch { /* sin wake lock */ }
    };
    const onVis = () => { if (document.visibilityState === 'visible') void acquire(); };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}

/**
 * Botón anti-gotas: con `locked=false` dispara al tocar; con `locked=true`
 * ignora toques sueltos y exige mantener pulsado ~600 ms.
 */
export function HoldButton({
  locked,
  holdMs = SPLASH_HOLD_MS,
  onAction,
  class: className = '',
  'aria-label': ariaLabel,
  'aria-pressed': ariaPressed,
  children,
}: {
  locked: boolean;
  holdMs?: number;
  onAction: () => void;
  class?: string;
  'aria-label'?: string;
  'aria-pressed'?: boolean;
  children: ComponentChildren;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const cancel = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => cancel, [locked]);

  const startHold = () => {
    if (!locked) return;
    cancel();
    setHolding(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      vibrateShort();
      onActionRef.current();
    }, holdMs);
  };

  return (
    <button
      type="button"
      class={`${className}${locked ? ' is-locked' : ''}${holding ? ' is-holding' : ''}`.trim()}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      onClick={(e) => {
        if (locked) {
          e.preventDefault();
          return;
        }
        onAction();
      }}
      onPointerDown={startHold}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => { if (locked) e.preventDefault(); }}
    >
      {locked && <span class="pool-hold-bar" style={{ transitionDuration: `${holdMs}ms` }} aria-hidden="true" />}
      <span class="pool-btn-label">{children}</span>
    </button>
  );
}

/** Modo piscina: alto contraste y cifras gigantes para leer desde el agua, con reloj de salida. */
export function ReproductorPiscina({ draft, onDone }: { draft: SwimDraft; onDone: () => void }) {
  const blocks = draft.workout.swim_blocks as SuggestedSwimBlock[];
  const metaKey = poolMetaKey(draft);
  const [s, setS] = useState<State>(() => freshState(draft));
  const [splashLock, setSplashLock] = useState(false);
  const [paceClock, setPaceClock] = useState(false);
  const [soundMode, setSoundMode] = useState<SoundMode>(loadSoundMode);
  const [audioProfile, setAudioProfile] = useState<AudioProfile>(loadAudioProfile);
  const [mediaKeys, setMediaKeys] = useState<boolean>(loadMediaKeys);
  const [confirmExit, setConfirmExit] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [durationMin, setDurationMin] = useState('');
  const [rpe, setRpe] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dirtyRef = useRef(false);
  const finished = useRef(false);
  const lastTickRef = useRef<string | null>(null);
  const mediaHandlersRef = useRef({
    onPlay: () => {},
    onPause: () => {},
    onNext: () => {},
  });

  const b = blocks[s.block];
  const done = s.done[s.block];

  const updateState = (next: State) => {
    dirtyRef.current = true;
    setS(next);
  };

  // Hidrata el estado persistido en IndexedDB (Dexie localDb.meta) para sobrevivir reinicios de WebView.
  useEffect(() => {
    let cancelled = false;
    void localDb.meta.get(metaKey)
      .then((row) => {
        if (cancelled || dirtyRef.current) return;
        const saved = row?.value as PoolPersisted | undefined;
        if (saved && Array.isArray(saved.done) && saved.done.length === blocks.length) {
          setS({
            block: Math.min(Math.max(0, saved.block ?? 0), blocks.length - 1),
            done: saved.done,
            phase: saved.phase ?? 'ready',
            clockAtMs: saved.clockAtMs ?? null,
            startedAtMs: saved.startedAtMs ?? null,
          });
          if (typeof saved.splashLock === 'boolean') setSplashLock(saved.splashLock);
          if (typeof saved.paceClock === 'boolean') setPaceClock(saved.paceClock);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });
    return () => { cancelled = true; };
  }, [metaKey, blocks.length]);

  // Persiste cambios activos en localDb.meta.
  useEffect(() => {
    if (finished.current) return;
    if (!hydrated && !dirtyRef.current) return;
    const payload: PoolPersisted = { ...s, splashLock, paceClock };
    void localDb.meta.put({ key: metaKey, value: payload }).catch(() => undefined);
  }, [metaKey, s, splashLock, paceClock, hydrated]);

  // Protege contra gestos/botón atrás accidentales en piscina.
  const isActive = s.phase !== 'summary';
  useBackHandler(isActive && !confirmExit, () => setConfirmExit(true));
  useBackHandler(isActive && confirmExit, () => setConfirmExit(false));
  const exitDialogRef = useDialogFocus<HTMLDivElement>(confirmExit, () => setConfirmExit(false));

  useEffect(() => {
    if (s.phase === 'summary') return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [s.phase]);

  useWakeLock(s.phase !== 'summary');

  function toSummary(state: State) {
    if (state.startedAtMs != null) setDurationMin(String(Math.max(1, Math.round((Date.now() - state.startedAtMs) / 60_000))));
    setConfirmExit(false);
    updateState({ ...state, phase: 'summary', clockAtMs: null });
    playDone(soundMode, audioProfile);
  }

  /** Cierra el bloque con `reps` hechas y pasa al siguiente (o al resumen). */
  function closeBlock(reps: number, state: State = s) {
    const counts = state.done.map((v, i) => (i === state.block ? reps : v));
    if (state.block >= blocks.length - 1) return toSummary({ ...state, done: counts });
    updateState({ ...state, done: counts, block: state.block + 1, phase: 'ready', clockAtMs: null });
  }

  /** Sale de la pared: con reloj de salida cuenta atrás hasta la siguiente; sin él, cronometra la repetición. */
  function go(state: State = s, at = Date.now()) {
    const sendOff = blocks[state.block].send_off_s;
    setNow(Date.now());
    updateState({ ...state, phase: 'swim', clockAtMs: sendOff ? at + sendOff * 1000 : at, startedAtMs: state.startedAtMs ?? at });
    playGo(soundMode, audioProfile);
  }

  function arrive() {
    const reps = done + 1;
    if (reps >= b.reps) return closeBlock(reps);
    const counts = s.done.map((v, i) => (i === s.block ? reps : v));
    if (b.rest_s) updateState({ ...s, done: counts, phase: 'rest', clockAtMs: Date.now() + b.rest_s * 1000 });
    else updateState({ ...s, done: counts, phase: 'ready', clockAtMs: null });
  }

  function cycleSoundMode() {
    const idx = POOL_SOUND_ORDER.indexOf(soundMode);
    const next = POOL_SOUND_ORDER[(idx + 1) % POOL_SOUND_ORDER.length];
    setSoundMode(next);
    saveSoundMode(next);
    if (next !== 'mute') playTick(next, audioProfile);
  }

  /** Controles de audífonos/pantalla bloqueada: arranca el audio ancla dentro del toque. */
  function toggleMediaKeys() {
    const next = !mediaKeys;
    setMediaKeys(next);
    saveMediaKeys(next);
    if (next) startMediaKeepAlive();
    else stopMediaKeepAlive();
  }

  function toggleAudioProfile() {
    const next: AudioProfile = audioProfile === 'pool' ? 'standard' : 'pool';
    setAudioProfile(next);
    saveAudioProfile(next);
    if (soundMode !== 'mute') playTick(soundMode, next);
  }

  mediaHandlersRef.current = {
    onPlay: () => {
      if (s.phase === 'ready' || s.phase === 'rest') go();
    },
    onPause: () => {
      if (s.phase === 'swim') {
        if (!b.send_off_s) arrive();
        else updateState({ ...s, phase: 'ready', clockAtMs: null });
      }
    },
    onNext: () => {
      if (s.phase === 'ready' || s.phase === 'rest') go();
      else if (s.phase === 'swim') {
        if (!b.send_off_s) arrive();
        else closeBlock(b.reps);
      }
    },
  };

  useEffect(() => {
    if (s.phase === 'summary') {
      clearWorkoutMediaSession();
      return;
    }
    return setupWorkoutMediaSession({
      title: `${b.reps} × ${b.distance_m} ${b.stroke} · Rep ${Math.min(done + 1, b.reps)}/${b.reps}`,
      artist: `Bloque ${s.block + 1}/${blocks.length} · ${BLOCK_LABEL[b.block] ?? b.block}`,
      album: draft.workout.title || 'Modo piscina',
      playbackState: s.phase === 'ready' ? 'paused' : 'playing',
      onPlay: () => mediaHandlersRef.current.onPlay(),
      onPause: () => mediaHandlersRef.current.onPause(),
      onNext: () => mediaHandlersRef.current.onNext(),
    });
  }, [s.phase === 'summary', draft.workout.title]);

  useEffect(() => {
    if (s.phase === 'summary') return;
    updateWorkoutMediaSession({
      title: `${b.reps} × ${b.distance_m} ${b.stroke} · Rep ${Math.min(done + 1, b.reps)}/${b.reps}`,
      artist: `Bloque ${s.block + 1}/${blocks.length} · ${BLOCK_LABEL[b.block] ?? b.block}`,
      album: draft.workout.title || 'Modo piscina',
      playbackState: s.phase === 'ready' ? 'paused' : 'playing',
    });
  }, [s.block, s.phase, done, b, blocks.length, draft.workout.title]);

  // Al llegar a cero: siguiente salida (se encadena desde la anterior para no acumular retraso).
  useEffect(() => {
    if (s.clockAtMs == null || now < s.clockAtMs) return;
    if (s.phase === 'rest') go();
    else if (s.phase === 'swim' && b.send_off_s) {
      // Si la pantalla durmió varios ciclos, se cuentan las salidas perdidas de una vez (un solo pitido, no una ráfaga).
      const period = b.send_off_s * 1000;
      const missed = Math.floor((now - s.clockAtMs) / period);
      const reps = Math.min(b.reps, done + 1 + missed);
      if (reps >= b.reps) closeBlock(reps);
      else go({ ...s, done: s.done.map((v, i) => (i === s.block ? reps : v)) }, s.clockAtMs + missed * period);
    }
  }, [now]);

  // Pulso visual 3-2-1 antes de cada salida (fin de descanso o reloj de salida).
  const sendOffRem =
    s.phase !== 'summary' &&
    s.clockAtMs != null &&
    (s.phase === 'rest' || (s.phase === 'swim' && Boolean(b.send_off_s) && done + 1 < b.reps))
      ? Math.ceil((s.clockAtMs - now) / 1000)
      : null;
  const countdownNum = sendOffRem != null && sendOffRem >= 1 && sendOffRem <= 3 ? sendOffRem : null;

  useEffect(() => {
    if (countdownNum == null) return;
    const key = `${s.block}:${done}:${s.phase}:${countdownNum}`;
    if (lastTickRef.current === key) return;
    lastTickRef.current = key;
    playTick(soundMode, audioProfile);
  }, [countdownNum, s.block, done, s.phase, soundMode, audioProfile]);

  async function submit() {
    setError('');
    const dur = Number(durationMin);
    if (!Number.isFinite(dur) || dur <= 0) return setError('Escribe cuántos minutos nadaste.');
    if (rpe == null) return setError('Elige qué tan duro fue.');
    setBusy(true);
    try {
      const id = newId();
      const swum = blocks.map((block, i) => ({ block, reps: s.done[i] })).filter((x) => x.reps > 0);
      const total = swum.reduce((m, x) => m + x.reps * x.block.distance_m, 0);
      const main = swum.find((x) => x.block.block === 'principal') ?? swum[0];
      const swimDate = draft.date ?? queryDate() ?? todayLocal();
      // Hora real solo si la sesión es de hoy: permite fusionarla con el entreno del reloj.
      const swimStartedAt = swimDate === todayLocal() && s.startedAtMs != null ? new Date(s.startedAtMs).toISOString() : null;
      await save('workout', {
        id, local_date: swimDate, started_at: swimStartedAt, kind: 'swim', activity: 'natacion',
        stroke: main?.block.stroke ?? null, duration_min: dur, moving_min: null, distance_m: total || null,
        avg_hr: null, swolf: null, kcal_device: null, rpe, notes: null, source: 'manual',
      });
      if (swimStartedAt && s.startedAtMs != null) scheduleWatchMerge(getUserTz(), s.startedAtMs);
      let ord = 0;
      for (const { block, reps } of swum) {
        await save('swim_set', {
          id: newId(), workout_id: id, ord: ++ord, block: block.block, reps, distance_m: block.distance_m,
          stroke: block.stroke, rest_s: block.rest_s, send_off_s: block.send_off_s,
          equipment: block.equipment.length ? JSON.stringify(block.equipment) : null,
        });
      }
      finished.current = true;
      await localDb.meta.delete(metaKey).catch(() => undefined);
      await localDb.meta.delete('workout_draft');
      await syncNow().catch(() => undefined);
      onDone();
    } catch {
      setError('No se pudo guardar el entreno. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (s.phase === 'summary') {
    const meters = blocks.reduce((m, block, i) => m + s.done[i] * block.distance_m, 0);
    return (
      <main>
        <header class="top"><h1>Entreno terminado</h1></header>
        <section class="card">
          <p><strong class="num">{meters} m</strong> nadados</p>
          <label>Minutos totales
            <input type="number" inputMode="numeric" min="1" value={durationMin} onInput={(e) => setDurationMin((e.target as HTMLInputElement).value)} />
          </label>
          <EffortPicker value={rpe} onChange={setRpe} />
          {error && <p class="error" role="alert">{error}</p>}
          <button type="button" class="btn primary full" disabled={busy} onClick={() => void submit()}>Guardar entreno</button>
        </section>
      </main>
    );
  }

  const elapsed = s.clockAtMs == null ? null
    : s.phase === 'swim' && !b.send_off_s ? (now - s.clockAtMs) / 1000 : Math.max(0, Math.ceil((s.clockAtMs - now) / 1000));
  const caption = s.phase === 'rest' ? 'Descanso' : s.phase === 'ready' ? 'En la pared' : b.send_off_s ? 'Próxima salida' : 'Nadando';
  const mainTimerText = elapsed == null ? mmss(b.send_off_s ?? 0) : mmss(elapsed);

  return (
    <main class={`pool${splashLock ? ' pool-locked' : ''}${countdownNum != null ? ' pool-pulse' : ''}`}>
      <header class="pool-head">
        <HoldButton locked={splashLock} class="pool-link" onAction={() => setConfirmExit(true)}>Salir</HoldButton>
        <span>Bloque {s.block + 1}/{blocks.length} · {BLOCK_LABEL[b.block] ?? b.block}</span>
        <HoldButton locked={splashLock} class="pool-link" onAction={() => toSummary(s)}>Terminar</HoldButton>
      </header>

      <div class="pool-toggles">
        <HoldButton
          locked={splashLock}
          class={`pool-toggle${splashLock ? ' is-on' : ''}`}
          aria-pressed={splashLock}
          onAction={() => { dirtyRef.current = true; setSplashLock((v) => !v); }}
        >
          {splashLock ? 'Modo gotas: ON (mantén)' : 'Modo gotas'}
        </HoldButton>
        <button
          type="button"
          class={`pool-toggle${paceClock ? ' is-on' : ''}`}
          aria-pressed={paceClock}
          onClick={() => { dirtyRef.current = true; setPaceClock((v) => !v); }}
        >
          {paceClock ? 'Reloj 60s: ON' : 'Reloj 60s'}
        </button>
        <button
          type="button"
          class={`pool-toggle${soundMode !== 'mute' ? ' is-on' : ''}`}
          aria-label={`Audio: ${POOL_SOUND_LABEL[soundMode]}`}
          onClick={cycleSoundMode}
        >
          {`Audio: ${POOL_SOUND_LABEL[soundMode]}`}
        </button>
        <button
          type="button"
          class={`pool-toggle${audioProfile === 'pool' ? ' is-on' : ''}`}
          aria-pressed={audioProfile === 'pool'}
          aria-label={`Perfil acústico: ${audioProfile === 'pool' ? 'Silbato alberca' : 'Estándar'}`}
          onClick={toggleAudioProfile}
        >
          {audioProfile === 'pool' ? 'Silbato: ON' : 'Silbato'}
        </button>
        <button
          type="button"
          class={`pool-toggle${mediaKeys ? ' is-on' : ''}`}
          aria-pressed={mediaKeys}
          aria-label="Controlar con audífonos y pantalla bloqueada (pausa la música de otras apps)"
          title="Pausa la música de otras apps"
          onClick={toggleMediaKeys}
        >
          {mediaKeys ? 'Audífonos: ON' : 'Audífonos'}
        </button>
      </div>

      {splashLock && (
        <p class="pool-lock-hint" role="status">Anti-gotas activo: mantén pulsado para avanzar o salir.</p>
      )}

      <p class="pool-set">{b.reps} × {b.distance_m} {b.stroke}</p>
      {b.notes && <p class="pool-note">{b.notes}</p>}

      {paceClock ? (
        <>
          <p class="pool-clock pool-pace-clock" role="timer" aria-label="Reloj olímpico (00–59 s)">{olympicSec(now)}</p>
          <p class="pool-subclock">{caption} · {mainTimerText}</p>
        </>
      ) : (
        <p class="pool-clock" role="timer" aria-label={caption}>{mainTimerText}</p>
      )}

      <p class="pool-note">{caption} · Rep {Math.min(done + 1, b.reps)}/{b.reps}</p>
      {s.phase === 'ready' && <HoldButton locked={splashLock} class="pool-btn" onAction={() => go()}>Salir a nadar</HoldButton>}
      {s.phase === 'swim' && !b.send_off_s && <HoldButton locked={splashLock} class="pool-btn" onAction={arrive}>Llegué</HoldButton>}
      {s.phase === 'rest' && <HoldButton locked={splashLock} class="pool-btn" onAction={() => go()}>Saltar descanso</HoldButton>}
      <HoldButton locked={splashLock} class="pool-btn ghost" onAction={() => closeBlock(b.reps)}>Bloque listo ✓</HoldButton>

      {countdownNum != null && (
        <div class="pool-countdown" role="status" aria-live="assertive" data-count={countdownNum}>
          <span class="pool-countdown-num">{countdownNum}</span>
          <span class="pool-countdown-label">¡Salida!</span>
        </div>
      )}

      {confirmExit && (
        <div ref={exitDialogRef} class="pool-modal" role="dialog" aria-modal="true" aria-label="Confirmar salida de piscina" tabIndex={-1}>
          <div class="pool-modal-box">
            <h2>¿Salir del modo piscina?</h2>
            <p>Tu progreso queda guardado para continuar después.</p>
            <div class="pool-modal-actions">
              <button type="button" class="pool-btn" onClick={() => setConfirmExit(false)}>Seguir nadando</button>
              <button type="button" class="pool-btn ghost" onClick={() => { setConfirmExit(false); onDone(); }}>Salir</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

/* ---------------- Test CSS guiado en pared (400 m -> 5–10 min descanso -> 200 m) ---------------- */

export type CssWallState = {
  phase: 'ready_400' | 'swim_400' | 'rest' | 'swim_200';
  restMin: number;
  startedAtMs: number | null;
  restEndMs: number | null;
  t400_s: number | null;
  splashLock?: boolean;
  paceClock?: boolean;
};

const FRESH_CSS_WALL: CssWallState = {
  phase: 'ready_400',
  restMin: 8,
  startedAtMs: null,
  restEndMs: null,
  t400_s: null,
};

/**
 * Cronómetro guiado en pared para el test CSS (400 m -> descanso 5–10 min -> 200 m).
 * Reutiliza modo piscina de alto contraste, anti-gotas, reloj olímpico 00–59 s, pulso 3-2-1 y persistencia en Dexie.
 */
export function CronoPruebaCSS({
  onComplete,
  onCancel,
}: {
  onComplete: (result: { t400_s: number; t200_s: number }) => void;
  onCancel: () => void;
}) {
  const [st, setSt] = useState<CssWallState>(FRESH_CSS_WALL);
  const [splashLock, setSplashLock] = useState(false);
  const [paceClock, setPaceClock] = useState(false);
  const [soundMode, setSoundMode] = useState<SoundMode>(loadSoundMode);
  const [audioProfile, setAudioProfile] = useState<AudioProfile>(loadAudioProfile);
  const [confirmExit, setConfirmExit] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const dirtyRef = useRef(false);
  const finishedRef = useRef(false);
  const lastTickRef = useRef<string | null>(null);

  const updateSt = (next: CssWallState) => {
    dirtyRef.current = true;
    setSt(next);
  };

  useEffect(() => {
    let cancelled = false;
    void localDb.meta.get(CSS_TEST_META_KEY)
      .then((row) => {
        if (cancelled || dirtyRef.current) return;
        const saved = row?.value as CssWallState | undefined;
        if (saved && saved.phase) {
          setSt({
            phase: saved.phase,
            restMin: Math.min(10, Math.max(5, saved.restMin ?? 8)),
            startedAtMs: saved.startedAtMs ?? null,
            restEndMs: saved.restEndMs ?? null,
            t400_s: saved.t400_s ?? null,
          });
          if (typeof saved.splashLock === 'boolean') setSplashLock(saved.splashLock);
          if (typeof saved.paceClock === 'boolean') setPaceClock(saved.paceClock);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (finishedRef.current) return;
    if (!hydrated && !dirtyRef.current) return;
    void localDb.meta.put({ key: CSS_TEST_META_KEY, value: { ...st, splashLock, paceClock } }).catch(() => undefined);
  }, [st, splashLock, paceClock, hydrated]);

  const inProgress = st.phase !== 'ready_400';
  useBackHandler(!confirmExit, () => {
    if (inProgress) setConfirmExit(true);
    else onCancel();
  });
  useBackHandler(confirmExit, () => setConfirmExit(false));
  const exitDialogRef = useDialogFocus<HTMLDivElement>(confirmExit, () => setConfirmExit(false));

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useWakeLock(true);

  function start400() {
    const at = Date.now();
    setNow(at);
    updateSt({ ...st, phase: 'swim_400', startedAtMs: at, restEndMs: null, t400_s: null });
    playGo(soundMode, audioProfile);
  }

  function finish400() {
    const at = Date.now();
    const t400_s = Math.max(1, Math.round((at - (st.startedAtMs ?? at)) / 1000));
    setNow(at);
    updateSt({ ...st, phase: 'rest', t400_s, startedAtMs: null, restEndMs: at + st.restMin * 60_000 });
    playDone(soundMode, audioProfile);
  }

  function start200(at = Date.now()) {
    setNow(at);
    updateSt({ ...st, phase: 'swim_200', startedAtMs: at, restEndMs: null });
    playGo(soundMode, audioProfile);
  }

  async function finish200() {
    const at = Date.now();
    const t200_s = Math.max(1, Math.round((at - (st.startedAtMs ?? at)) / 1000));
    const t400_s = st.t400_s ?? 0;
    finishedRef.current = true;
    playDone(soundMode, audioProfile);
    await localDb.meta.delete(CSS_TEST_META_KEY).catch(() => undefined);
    onComplete({ t400_s, t200_s });
  }

  function cycleSoundMode() {
    const idx = POOL_SOUND_ORDER.indexOf(soundMode);
    const next = POOL_SOUND_ORDER[(idx + 1) % POOL_SOUND_ORDER.length];
    setSoundMode(next);
    saveSoundMode(next);
    if (next !== 'mute') playTick(next, audioProfile);
  }

  function toggleAudioProfile() {
    const next: AudioProfile = audioProfile === 'pool' ? 'standard' : 'pool';
    setAudioProfile(next);
    saveAudioProfile(next);
    if (soundMode !== 'mute') playTick(soundMode, next);
  }

  async function discardAndExit() {
    finishedRef.current = true;
    setConfirmExit(false);
    await localDb.meta.delete(CSS_TEST_META_KEY).catch(() => undefined);
    onCancel();
  }

  // Al terminar el descanso, inicia automáticamente los 200 m.
  useEffect(() => {
    if (st.phase !== 'rest' || st.restEndMs == null || now < st.restEndMs) return;
    start200(st.restEndMs);
  }, [now, st.phase, st.restEndMs]);

  const restRem = st.phase === 'rest' && st.restEndMs != null ? Math.ceil((st.restEndMs - now) / 1000) : null;
  const countdownNum = restRem != null && restRem >= 1 && restRem <= 3 ? restRem : null;

  useEffect(() => {
    if (countdownNum == null) return;
    const key = `css:${countdownNum}`;
    if (lastTickRef.current === key) return;
    lastTickRef.current = key;
    playTick(soundMode, audioProfile);
  }, [countdownNum, soundMode, audioProfile]);

  const timerSeconds =
    st.phase === 'ready_400' ? 0
      : st.phase === 'rest' ? Math.max(0, restRem ?? 0)
        : Math.max(0, Math.floor((now - (st.startedAtMs ?? now)) / 1000));

  const title =
    st.phase === 'ready_400' ? '400 m a tope'
      : st.phase === 'swim_400' ? 'Nadando 400 m'
        : st.phase === 'rest' ? `Descanso (${st.restMin} min)`
          : 'Nadando 200 m';

  const stepLabel =
    st.phase === 'ready_400' || st.phase === 'swim_400' ? 'Paso 1/3 · 400 m'
      : st.phase === 'rest' ? 'Paso 2/3 · Descanso'
        : 'Paso 3/3 · 200 m';

  return (
    <main class={`pool${splashLock ? ' pool-locked' : ''}${countdownNum != null ? ' pool-pulse' : ''}`}>
      <header class="pool-head">
        <HoldButton locked={splashLock} class="pool-link" onAction={() => (inProgress ? setConfirmExit(true) : onCancel())}>
          Salir
        </HoldButton>
        <span>Test CSS · {stepLabel}</span>
        <span />
      </header>

      <div class="pool-toggles">
        <HoldButton
          locked={splashLock}
          class={`pool-toggle${splashLock ? ' is-on' : ''}`}
          aria-pressed={splashLock}
          onAction={() => { dirtyRef.current = true; setSplashLock((v) => !v); }}
        >
          {splashLock ? 'Modo gotas: ON (mantén)' : 'Modo gotas'}
        </HoldButton>
        <button
          type="button"
          class={`pool-toggle${paceClock ? ' is-on' : ''}`}
          aria-pressed={paceClock}
          onClick={() => { dirtyRef.current = true; setPaceClock((v) => !v); }}
        >
          {paceClock ? 'Reloj 60s: ON' : 'Reloj 60s'}
        </button>
        <button
          type="button"
          class={`pool-toggle${soundMode !== 'mute' ? ' is-on' : ''}`}
          aria-label={`Audio: ${POOL_SOUND_LABEL[soundMode]}`}
          onClick={cycleSoundMode}
        >
          {`Audio: ${POOL_SOUND_LABEL[soundMode]}`}
        </button>
        <button
          type="button"
          class={`pool-toggle${audioProfile === 'pool' ? ' is-on' : ''}`}
          aria-pressed={audioProfile === 'pool'}
          aria-label={`Perfil acústico: ${audioProfile === 'pool' ? 'Silbato alberca' : 'Estándar'}`}
          onClick={toggleAudioProfile}
        >
          {audioProfile === 'pool' ? 'Silbato: ON' : 'Silbato'}
        </button>
      </div>

      {splashLock && (
        <p class="pool-lock-hint" role="status">Anti-gotas activo: mantén pulsado para avanzar o salir.</p>
      )}

      <p class="pool-set">{title}</p>
      {st.t400_s != null && <p class="pool-note">400 m registrado: <strong>{fmtMmSs(st.t400_s)}</strong></p>}

      {paceClock ? (
        <>
          <p class="pool-clock pool-pace-clock" role="timer" aria-label="Reloj olímpico (00–59 s)">{olympicSec(now)}</p>
          <p class="pool-subclock">{title} · {mmss(timerSeconds)}</p>
        </>
      ) : (
        <p class="pool-clock" role="timer" aria-label={title}>{mmss(timerSeconds)}</p>
      )}

      {st.phase === 'ready_400' && (
        <div class="pool-rest-picker" role="group" aria-label="Duración del descanso entre 400 m y 200 m">
          <p class="pool-note">Descanso tras 400 m:</p>
          <div class="pool-rest-pills">
            {CSS_REST_OPTIONS_MIN.map((m) => (
              <button
                key={m}
                type="button"
                class={`pool-pill${st.restMin === m ? ' is-on' : ''}`}
                aria-pressed={st.restMin === m}
                onClick={() => updateSt({ ...st, restMin: m })}
              >
                {m} min
              </button>
            ))}
          </div>
        </div>
      )}

      {st.phase === 'ready_400' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={start400}>Salir 400 m</HoldButton>
      )}
      {st.phase === 'swim_400' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={finish400}>Terminé 400 m</HoldButton>
      )}
      {st.phase === 'rest' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={() => start200()}>Salir 200 m ahora</HoldButton>
      )}
      {st.phase === 'swim_200' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={() => void finish200()}>Terminé 200 m</HoldButton>
      )}

      {countdownNum != null && (
        <div class="pool-countdown" role="status" aria-live="assertive" data-count={countdownNum}>
          <span class="pool-countdown-num">{countdownNum}</span>
          <span class="pool-countdown-label">¡Sal a 200 m!</span>
        </div>
      )}

      {confirmExit && (
        <div ref={exitDialogRef} class="pool-modal" role="dialog" aria-modal="true" aria-label="Confirmar salida del test CSS" tabIndex={-1}>
          <div class="pool-modal-box">
            <h2>¿Salir del test CSS?</h2>
            <p>Puedes volver después o descartar el cronómetro actual.</p>
            <div class="pool-modal-actions">
              <button type="button" class="pool-btn" onClick={() => setConfirmExit(false)}>Seguir test</button>
              <button type="button" class="pool-btn ghost" onClick={() => { setConfirmExit(false); onCancel(); }}>Salir (guardar progreso)</button>
              <button type="button" class="pool-link" onClick={() => void discardAndExit()}>Reiniciar test</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
