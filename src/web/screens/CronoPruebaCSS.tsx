import { todayLocal } from '../today';
import { hapticsSupported } from '../breath/haptics';
import { useEffect, useRef, useState } from 'preact/hooks';
import { swimUnit } from '../units';
import { localDb } from '../db/local';
import { fmtMmSs } from '../../shared/css';
import { useBackHandler } from '../back';
import { useDialogFocus } from '../a11y';
import {
  loadAudioProfile,
  loadSoundMode,
  loadVibrate,
  saveVibrate,
  playDone,
  playGo,
  playTick,
  saveAudioProfile,
  saveSoundMode,
  type AudioProfile,
  type SoundMode,
} from '../workout-audio';
import { HoldButton } from '../components/HoldButton';
import { POOL_SOUND_LABEL, POOL_SOUND_ORDER, mmss, olympicSec, useWakeLock } from '../pool-shared';

export const CSS_TEST_META_KEY = 'brazada.pool.css_test';
/** Tiempos de una prueba terminada que el servidor aún no confirma. */
export const CSS_RESULT_META_KEY = 'css_result_pending';
export type CssPendingResult = { t400_s: number; t200_s: number; date: string };
export const CSS_REST_OPTIONS_MIN = [5, 6, 7, 8, 9, 10] as const;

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
  const [vibrates, setVibrates] = useState(loadVibrate);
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
    void localDb.meta
      .get(CSS_TEST_META_KEY)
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
    return () => {
      cancelled = true;
    };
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
    // Una prueba al máximo no se repite por falta de señal: los tiempos se guardan antes de soltar el cronómetro.
    await localDb.meta
      .put({ key: CSS_RESULT_META_KEY, value: { t400_s, t200_s, date: todayLocal() } satisfies CssPendingResult })
      .catch(() => undefined);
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
    st.phase === 'ready_400'
      ? 0
      : st.phase === 'rest'
        ? Math.max(0, restRem ?? 0)
        : Math.max(0, Math.floor((now - (st.startedAtMs ?? now)) / 1000));

  const title =
    st.phase === 'ready_400'
      ? `400 ${swimUnit()} a tope`
      : st.phase === 'swim_400'
        ? `Nadando 400 ${swimUnit()}`
        : st.phase === 'rest'
          ? `Descanso (${st.restMin} min)`
          : `Nadando 200 ${swimUnit()}`;

  const stepLabel =
    st.phase === 'ready_400' || st.phase === 'swim_400'
      ? `Paso 1/3 · 400 ${swimUnit()}`
      : st.phase === 'rest'
        ? 'Paso 2/3 · Descanso'
        : `Paso 3/3 · 200 ${swimUnit()}`;

  return (
    <main class={`pool${splashLock ? ' pool-locked' : ''}${countdownNum != null ? ' pool-pulse' : ''}`}>
      <header class="pool-head">
        <HoldButton
          locked={splashLock}
          class="pool-link"
          onAction={() => (inProgress ? setConfirmExit(true) : onCancel())}
        >
          Salir
        </HoldButton>
        <span>Prueba CSS · {stepLabel}</span>
        <span />
      </header>

      <div class="pool-toggles">
        <HoldButton
          locked={splashLock}
          class={`pool-toggle${splashLock ? ' is-on' : ''}`}
          aria-pressed={splashLock}
          onAction={() => {
            dirtyRef.current = true;
            setSplashLock((v) => !v);
          }}
        >
          {splashLock ? 'Modo gotas: sí (mantén)' : 'Modo gotas'}
        </HoldButton>
        <button
          type="button"
          class={`pool-toggle${paceClock ? ' is-on' : ''}`}
          aria-pressed={paceClock}
          onClick={() => {
            dirtyRef.current = true;
            setPaceClock((v) => !v);
          }}
        >
          {paceClock ? 'Reloj 60s: sí' : 'Reloj 60s'}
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
          {audioProfile === 'pool' ? 'Silbato: sí' : 'Silbato'}
        </button>
        {hapticsSupported() && (
          <button
            type="button"
            class={`pool-toggle${vibrates ? ' is-on' : ''}`}
            aria-pressed={vibrates}
            onClick={() => {
              setVibrates(!vibrates);
              saveVibrate(!vibrates);
            }}
          >
            {vibrates ? 'Vibrar: sí' : 'Vibrar'}
          </button>
        )}
      </div>

      {splashLock && (
        <p class="pool-lock-hint" role="status">
          Anti-gotas activo: mantén pulsado para avanzar o salir.
        </p>
      )}

      <p class="pool-set">{title}</p>
      {st.t400_s != null && (
        <p class="pool-note">
          400 {swimUnit()} registrado: <strong>{fmtMmSs(st.t400_s)}</strong>
        </p>
      )}

      {paceClock ? (
        <>
          <p class="pool-clock pool-pace-clock" role="timer" aria-label="Reloj olímpico (00–59 s)">
            {olympicSec(now)}
          </p>
          <p class="pool-subclock">
            {title} · {mmss(timerSeconds)}
          </p>
        </>
      ) : (
        <p class="pool-clock" role="timer" aria-label={title}>
          {mmss(timerSeconds)}
        </p>
      )}

      {st.phase === 'ready_400' && (
        <div
          class="pool-rest-picker"
          role="group"
          aria-label={`Duración del descanso entre 400 ${swimUnit()} y 200 ${swimUnit()}`}
        >
          <p class="pool-note">Descanso tras 400 {swimUnit()}:</p>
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
        <HoldButton locked={splashLock} class="pool-btn" onAction={start400}>
          Salir 400 {swimUnit()}
        </HoldButton>
      )}
      {st.phase === 'swim_400' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={finish400}>
          Terminé 400 {swimUnit()}
        </HoldButton>
      )}
      {st.phase === 'rest' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={() => start200()}>
          Salir 200 {swimUnit()} ahora
        </HoldButton>
      )}
      {st.phase === 'swim_200' && (
        <HoldButton locked={splashLock} class="pool-btn" onAction={() => void finish200()}>
          Terminé 200 {swimUnit()}
        </HoldButton>
      )}

      {countdownNum != null && (
        <div class="pool-countdown" role="status" aria-live="assertive" data-count={countdownNum}>
          <span class="pool-countdown-num">{countdownNum}</span>
          <span class="pool-countdown-label">¡Sal a 200 {swimUnit()}!</span>
        </div>
      )}

      {confirmExit && (
        <div
          ref={exitDialogRef}
          class="pool-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar salida del test CSS"
          tabIndex={-1}
        >
          <div class="pool-modal-box">
            <h2>¿Salir del test CSS?</h2>
            <p>Puedes volver después o descartar el cronómetro actual.</p>
            <div class="pool-modal-actions">
              <button type="button" class="pool-btn" onClick={() => setConfirmExit(false)}>
                Seguir test
              </button>
              <button
                type="button"
                class="pool-btn ghost"
                onClick={() => {
                  setConfirmExit(false);
                  onCancel();
                }}
              >
                Salir (guardar progreso)
              </button>
              <button type="button" class="pool-link" onClick={() => void discardAndExit()}>
                Reiniciar test
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
