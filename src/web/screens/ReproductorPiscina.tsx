import { useEffect, useRef, useState } from 'preact/hooks';
import { swimToM, swimUnit } from '../units';
import { setCelebration } from '../celebrate';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import type { SuggestedSwimBlock, SuggestedWorkout } from '../../shared/workout-templates';
import { EffortPicker } from '../components/EffortPicker';
import { HoldButton } from '../components/HoldButton';
import { POOL_SOUND_LABEL, POOL_SOUND_ORDER, mmss, olympicSec, useWakeLock } from '../pool-shared';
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

type State = {
  block: number;
  /** Repeticiones ya terminadas de cada bloque. */
  done: number[];
  /** `ready`: en la pared; `swim`: nadando; `rest`: descanso hasta la salida. */
  phase: 'ready' | 'swim' | 'rest' | 'summary';
  /** Instante en que termina la cuenta atrás (salida o descanso), o empezó la repetición. */
  clockAtMs: number | null;
  startedAtMs: number | null;
  /** Salió de la pantalla con la sesión a medias: ese rato no cuenta como nado. */
  pausedAtMs?: number | null;
  awayMs?: number;
  /** La app se cerró con el reloj de salida en marcha: hasta cuántas repeticiones pudo hacer. Se pregunta, no se suman. */
  askMax?: number | null;
};

/** Estado al reabrir: nada arranca ni se da por hecho solo porque pasó el tiempo. */
function resumed(s: State, blocks: SuggestedSwimBlock[], now: number): State {
  const awayMs = (s.awayMs ?? 0) + (s.pausedAtMs != null && s.startedAtMs != null ? Math.max(0, now - s.pausedAtMs) : 0);
  const base: State = { ...s, awayMs, pausedAtMs: null };
  const b = blocks[s.block]!;
  if (s.clockAtMs == null || s.clockAtMs > now) return base;
  if (s.phase === 'rest') return { ...base, phase: 'ready', clockAtMs: null };
  if (s.phase === 'swim' && b.send_off_s) {
    const missed = Math.floor((now - s.clockAtMs) / (b.send_off_s * 1000));
    return { ...base, phase: 'ready', clockAtMs: null, askMax: Math.min(b.reps, (s.done[s.block] ?? 0) + 1 + missed) };
  }
  return base;
}

type PoolPersisted = State & {
  splashLock?: boolean;
  paceClock?: boolean;
};

const BLOCK_LABEL: Record<string, string> = { calentamiento: 'Calentamiento', tecnica: 'Técnica', principal: 'Principal', afloje: 'Afloje' };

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
  /** Dos toques seguidos llegan antes de que el botón se vea apagado. */
  const saving = useRef(false);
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
          setS(resumed({
            block: Math.min(Math.max(0, saved.block ?? 0), blocks.length - 1),
            done: saved.done,
            phase: saved.phase ?? 'ready',
            clockAtMs: saved.clockAtMs ?? null,
            startedAtMs: saved.startedAtMs ?? null,
            pausedAtMs: saved.pausedAtMs ?? null,
            awayMs: saved.awayMs ?? 0,
            askMax: saved.askMax ?? null,
          }, blocks, Date.now()));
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
    if (state.startedAtMs != null) setDurationMin(String(Math.max(1, Math.round((Date.now() - state.startedAtMs - (state.awayMs ?? 0)) / 60_000))));
    setConfirmExit(false);
    updateState({ ...state, phase: 'summary', clockAtMs: null, askMax: null });
    playDone(soundMode, audioProfile);
  }

  /** Sale y deja la sesión detenida: el reloj de salida no sigue sumando repeticiones. */
  function exitPool() {
    setConfirmExit(false);
    // Sin haber leído lo guardado ni tocado nada, escribir aquí borraría el avance.
    if (hydrated || dirtyRef.current) {
      const value: PoolPersisted = { ...s, phase: 'ready', clockAtMs: null, pausedAtMs: Date.now(), splashLock, paceClock };
      finished.current = true;
      void localDb.meta.put({ key: metaKey, value }).catch(() => undefined);
    }
    onDone();
  }

  /** Respuesta a «¿Cuántas repeticiones hiciste?». */
  function confirmReps(reps: number) {
    if (reps >= b.reps) return closeBlock(reps);
    updateState({ ...s, done: s.done.map((v, i) => (i === s.block ? reps : v)), askMax: null });
  }

  /** Cierra el bloque con `reps` hechas y pasa al siguiente (o al resumen). */
  function closeBlock(reps: number, state: State = s) {
    const counts = state.done.map((v, i) => (i === state.block ? reps : v));
    if (state.block >= blocks.length - 1) return toSummary({ ...state, done: counts });
    updateState({ ...state, done: counts, block: state.block + 1, phase: 'ready', clockAtMs: null, askMax: null });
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
      if (s.askMax != null) return;
      if (s.phase === 'ready' || s.phase === 'rest') go();
    },
    onPause: () => {
      if (s.phase === 'swim') {
        if (!b.send_off_s) arrive();
        else updateState({ ...s, phase: 'ready', clockAtMs: null });
      }
    },
    onNext: () => {
      if (s.askMax != null) return;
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
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      const id = newId();
      const swum = blocks.map((block, i) => ({ block, reps: s.done[i] })).filter((x) => x.reps > 0);
      const total = swimToM(swum.reduce((m, x) => m + x.reps * x.block.distance_m, 0));
      const main = swum.find((x) => x.block.block === 'principal') ?? swum[0];
      const swimDate = draft.date ?? queryDate() ?? todayLocal();
      // Hora real solo si la sesión es de hoy: permite fusionarla con el entreno del reloj.
      const swimStartedAt = swimDate === todayLocal() && s.startedAtMs != null ? new Date(s.startedAtMs).toISOString() : null;
      // Una sola transacción, como en pesas: ni entreno a medias ni duplicado al reintentar.
      await localDb.transaction('rw', [localDb.table('workout'), localDb.table('swim_set'), localDb.outbox, localDb.meta], async () => {
        await save('workout', {
          id, local_date: swimDate, started_at: swimStartedAt, kind: 'swim', activity: 'natacion',
          stroke: main?.block.stroke ?? null, duration_min: dur, moving_min: null, distance_m: total || null,
          avg_hr: null, swolf: null, kcal_device: null, rpe, title: draft.workout.title.slice(0, 120) || null, notes: null, source: 'manual',
        });
        let ord = 0;
        for (const { block, reps } of swum) {
          await save('swim_set', {
            id: newId(), workout_id: id, ord: ++ord, block: block.block, reps, distance_m: swimToM(block.distance_m),
            stroke: block.stroke, rest_s: block.rest_s, send_off_s: block.send_off_s,
            equipment: block.equipment.length ? JSON.stringify(block.equipment) : null,
          });
        }
        await localDb.meta.delete(metaKey);
        await localDb.meta.delete('workout_draft');
      });
      finished.current = true;
      if (swimStartedAt && s.startedAtMs != null) scheduleWatchMerge(getUserTz(), s.startedAtMs);
      void syncNow().catch(() => undefined);
      setCelebration('workout');
      onDone();
    } catch {
      setError('No se pudo guardar el entreno. Intenta de nuevo.');
      saving.current = false;
      setBusy(false);
    }
  }

  if (s.phase === 'summary') {
    const meters = blocks.reduce((m, block, i) => m + s.done[i] * block.distance_m, 0);
    return (
      <main>
        <header class="top"><h1>Entreno terminado</h1></header>
        <section class="card">
          <p><strong class="num">{meters} {swimUnit()}</strong> nadados</p>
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
        <HoldButton locked={splashLock} class="pool-link" onAction={() => { if (s.askMax == null) toSummary(s); }}>Terminar</HoldButton>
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
      {s.askMax != null ? (
        <>
          <p class="pool-note" id="pool-ask">¿Cuántas repeticiones hiciste?</p>
          <div class="pool-toggles" role="group" aria-labelledby="pool-ask">
            {Array.from({ length: s.askMax - done + 1 }, (_, i) => done + i).map((k) => (
              <HoldButton key={k} locked={splashLock} class="pool-toggle" onAction={() => confirmReps(k)}>{k}</HoldButton>
            ))}
          </div>
        </>
      ) : (
        <>
          {s.phase === 'ready' && <HoldButton locked={splashLock} class="pool-btn" onAction={() => go()}>Salir a nadar</HoldButton>}
          {s.phase === 'swim' && !b.send_off_s && <HoldButton locked={splashLock} class="pool-btn" onAction={arrive}>Llegué</HoldButton>}
          {s.phase === 'rest' && <HoldButton locked={splashLock} class="pool-btn" onAction={() => go()}>Saltar descanso</HoldButton>}
          <HoldButton locked={splashLock} class="pool-btn ghost" onAction={() => closeBlock(b.reps)}>Bloque listo ✓</HoldButton>
        </>
      )}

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
              <button type="button" class="pool-btn ghost" onClick={exitPool}>Salir</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
