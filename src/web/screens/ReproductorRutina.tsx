import { StartingWeight } from '../components/StartingWeight';
import { startingWeight } from '../starting-weight-text';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { HowToSteps } from '../components/HowToSteps';
import { fmtWeight, weightUnit } from '../../shared/units';
import { getUnits, inputToKgText, kgTextToInput } from '../units';
import { setCelebration } from '../celebrate';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { ExerciseImages } from '../components/ExerciseImages';
import { EffortPicker } from '../components/EffortPicker';
import { IconBack, IconCheck, IconPause, IconPlay, IconSkipForward, IconVolume, IconVolumeOff } from '../components/Icons';
import { getUserTz, queryDate, todayLocal } from '../today';
import { scheduleWatchMerge } from '../health-connect';
import { ReproductorPiscina } from './ReproductorPiscina';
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
  speakEs,
  stopSpeech,
  updateWorkoutMediaSession,
  type AudioProfile,
  type SoundMode,
} from '../workout-audio';
import { programWorkoutId, spanEs } from '../../shared/programs';
import { prefetchClips } from '../voz-clips';
import { navigateBack, useBackHandler } from '../back';
import {
  SOUND_LABEL, SOUND_ORDER, clearPersistedState, formatClock, nearestEffort, n,
  readPersistedState, sessionKeyFor, writePersistedState,
  isSameStep, isTimedStep, loggedSummary, playerSteps, stepLabel,
  type Draft, type LoggedEntry, type PersistedPlayerState, type Phase, type PlayerStep,
} from '../rutina-player';

/** « · 10 kg» si es dato de la persona, « · ~10 kg» si lo estimó la app. */
function weightLabel(ex: PlayerStep): string {
  if (ex.weight_kg != null) return ` · ${fmtWeight(Number(ex.weight_kg), getUnits())}`;
  const est = startingWeight(ex);
  return est ? ` · ${est.short}` : '';
}

export function ReproductorRutina({ onDone = () => { if (typeof location !== 'undefined') location.assign('/'); } }: { onDone?: () => void }) {
  const [swimDraft, setSwimDraft] = useState<Draft | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<Phase>('work');
  const [exIdx, setExIdx] = useState(0);
  const [setIdx, setSetIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sound, setSound] = useState<SoundMode>(loadSoundMode);
  const [audioProfile, setAudioProfile] = useState<AudioProfile>(loadAudioProfile);
  const [mediaKeys, setMediaKeys] = useState<boolean>(loadMediaKeys);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [sessionStartedAtMs, setSessionStartedAtMs] = useState<number | null>(null);
  const [elapsedBaseMs, setElapsedBaseMs] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [logged, setLogged] = useState<LoggedEntry[]>([]);
  const [repsInput, setRepsInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [rirInput, setRirInput] = useState('');

  const [timedRunning, setTimedRunning] = useState(false);
  const [timedLeft, setTimedLeft] = useState(0);
  const [timedEndAtMs, setTimedEndAtMs] = useState<number | null>(null);

  const [restLeft, setRestLeft] = useState(0);
  const [restTotal, setRestTotal] = useState(60);
  const [restEndAtMs, setRestEndAtMs] = useState<number | null>(null);

  const [durationMin, setDurationMin] = useState('');
  const [rpe, setRpe] = useState<number | null>(5);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const exercises = useMemo(() => (draft ? playerSteps(draft.workout) : []), [draft]);
  const ex: PlayerStep | undefined = exercises[exIdx];
  const timed = ex ? isTimedStep(ex) : false;

  // La voz se descarga aquí, solo con las frases de esta rutina y si está activada.
  useEffect(() => {
    if (sound !== 'voice' || exercises.length === 0) return;
    void prefetchClips([
      '3', '2', '1', '¡Vamos!', 'Rutina terminada. Buen trabajo.',
      ...exercises.filter((s) => s.block !== 'intervalo').flatMap((s) => [
        ...(isTimedStep(s) ? [`Empieza, ${s.reps} segundos`] : []),
        `Descansa ${s.rest_s > 0 ? s.rest_s : 60} segundos.`, `Sigue ${s.name}.`,
      ]),
    ]);
  }, [exercises, sound]);

  const completeRef = useRef<() => void>(() => {});
  const advanceRestRef = useRef<() => void>(() => {});
  const mediaHandlersRef = useRef({
    onPlay: () => {},
    onPause: () => {},
    onNext: () => {},
    onPrev: () => {},
  });
  const timedSpokenRef = useRef<number | null>(null);
  const timedCompletedRef = useRef(false);
  const restSpokenRef = useRef<number | null>(null);
  const restCompletedRef = useRef(false);
  const clearedSessionRef = useRef(false);

  function getCurrentElapsedMs(now = Date.now()): number {
    if (paused || phase === 'summary' || startedAtMs == null) return elapsedBaseMs;
    return elapsedBaseMs + Math.max(0, now - startedAtMs);
  }

  function loadInputsFor(targetEx: PlayerStep, history: LoggedEntry[]) {
    const prev = targetEx.block ? undefined : [...history].reverse().find((l) => isSameStep(l, targetEx));
    const nextReps = prev ? prev.reps : String(targetEx.reps);
    setRepsInput(nextReps);
    setWeightInput(prev ? kgTextToInput(prev.weight_kg)
      : targetEx.weight_kg != null ? kgTextToInput(String(targetEx.weight_kg)) : startingWeight(targetEx)?.input ?? '');
    setRirInput(prev ? prev.rir : '');
    setTimedRunning(false);
    setTimedEndAtMs(null);
    timedSpokenRef.current = null;
    timedCompletedRef.current = false;
    setTimedLeft(Math.max(1, Number(nextReps) || targetEx.reps));
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      const entry = await localDb.meta.get('workout_draft');
      const d = entry?.value as Draft | undefined;
      if (!active) return;
      if (d?.workout?.kind === 'swim' && d.workout.swim_blocks?.length) setSwimDraft(d);
      if (d?.workout?.interval_steps?.length || (d?.workout?.kind === 'gym' && d.workout.gym_exercises?.length)) {
        setDraft(d);
        clearedSessionRef.current = false;
        const saved = readPersistedState(sessionKeyFor(d));
        const steps = playerSteps(d.workout);
        const maxIdx = steps.length - 1;
        if (saved && saved.exIdx >= 0 && saved.exIdx <= maxIdx) {
          const now = Date.now();
          const baseMs = typeof saved.elapsedBaseMs === 'number' ? saved.elapsedBaseMs : 0;
          const startMs = typeof saved.startedAtMs === 'number' ? saved.startedAtMs : (saved.paused || saved.phase === 'summary' ? null : now);
          const totalMs = baseMs + (!saved.paused && saved.phase !== 'summary' && startMs != null ? Math.max(0, now - startMs) : 0);
          setPhase(saved.phase);
          setExIdx(saved.exIdx);
          setSetIdx(saved.setIdx);
          setPaused(Boolean(saved.paused));
          setStartedAtMs(startMs);
          setSessionStartedAtMs(typeof saved.sessionStartedAtMs === 'number' ? saved.sessionStartedAtMs : (totalMs > 0 ? now - totalMs : null));
          setElapsedBaseMs(baseMs);
          setElapsedSec(Math.floor(totalMs / 1000));
          setLogged(saved.logged);
          setRepsInput(saved.repsInput ?? '');
          setWeightInput(saved.weightInput ?? '');
          setRirInput(saved.rirInput ?? '');
          setTimedRunning(Boolean(saved.timedRunning));
          setTimedEndAtMs(saved.timedEndAtMs ?? null);
          setTimedLeft(
            saved.timedRunning && !saved.paused && saved.timedEndAtMs != null
              ? Math.max(0, Math.ceil((saved.timedEndAtMs - now) / 1000))
              : (saved.timedLeft ?? 0),
          );
          setRestTotal(saved.restTotal ?? 60);
          setRestEndAtMs(saved.restEndAtMs ?? null);
          setRestLeft(
            saved.phase === 'rest' && !saved.paused && saved.restEndAtMs != null
              ? Math.max(0, Math.ceil((saved.restEndAtMs - now) / 1000))
              : (saved.restLeft ?? 0),
          );
          setDurationMin(saved.durationMin ?? '');
          setRpe(saved.rpe ?? nearestEffort(d.workout.target_rpe));
          setNotes(saved.notes ?? d.workout.title);
        } else {
          setStartedAtMs(Date.now());
          setElapsedBaseMs(0);
          setElapsedSec(0);
          setRpe(nearestEffort(d.workout.target_rpe));
          setNotes(d.workout.title);
          loadInputsFor(steps[0], []);
        }
      }
      setLoaded(true);
    })();
    return () => {
      active = false;
      stopSpeech();
    };
  }, []);

  // Persistir progreso de la rutina en sessionStorage para sobrevivir recargas o updates del SW.
  useEffect(() => {
    if (!loaded || !draft || clearedSessionRef.current) return;
    writePersistedState(sessionKeyFor(draft), {
      phase,
      exIdx,
      setIdx,
      paused,
      startedAtMs,
      sessionStartedAtMs,
      elapsedBaseMs,
      logged,
      repsInput,
      weightInput,
      rirInput,
      timedRunning,
      timedLeft,
      timedEndAtMs,
      restLeft,
      restTotal,
      restEndAtMs,
      durationMin,
      rpe,
      notes,
    });
  }, [
    loaded, draft, phase, exIdx, setIdx, paused, startedAtMs, sessionStartedAtMs, elapsedBaseMs,
    logged, repsInput, weightInput, rirInput, timedRunning, timedLeft, timedEndAtMs,
    restLeft, restTotal, restEndAtMs, durationMin, rpe, notes,
  ]);

  // Fijar el inicio real de la sesión la primera vez que arranca el cronómetro.
  useEffect(() => {
    if (sessionStartedAtMs == null && startedAtMs != null) setSessionStartedAtMs(startedAtMs);
  }, [startedAtMs, sessionStartedAtMs]);

  // Mantener pantalla encendida mientras dura la rutina.
  useEffect(() => {
    if (!loaded || !draft || phase === 'summary') return;
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: { release?: () => Promise<void> } | null = null;
    let active = true;
    const acquire = async () => {
      try {
        const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
        if (wl && active) sentinel = await wl.request('screen');
      } catch {
        // Wake Lock no disponible o rechazado
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release?.().catch(() => undefined);
    };
  }, [loaded, draft, phase]);

  // Cronómetro total de la sesión (basado en timestamps reales).
  useEffect(() => {
    if (!loaded || !draft || phase === 'summary' || paused || startedAtMs == null) return;
    const tick = () => {
      const totalMs = elapsedBaseMs + Math.max(0, Date.now() - startedAtMs);
      setElapsedSec(Math.floor(totalMs / 1000));
    };
    tick();
    const t = setInterval(tick, 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loaded, draft, phase, paused, startedAtMs, elapsedBaseMs]);

  // Temporizador para ejercicios isométricos (planchas), basado en timestamp objetivo.
  useEffect(() => {
    if (phase !== 'work' || !timed || !timedRunning || paused || timedEndAtMs == null) return;
    timedCompletedRef.current = false;
    const tick = () => {
      if (timedCompletedRef.current) return;
      const left = Math.max(0, Math.ceil((timedEndAtMs - Date.now()) / 1000));
      setTimedLeft(left);
      if (left > 0 && left <= 3 && timedSpokenRef.current !== left) {
        timedSpokenRef.current = left;
        playTick(sound, audioProfile);
        speakEs(String(left), sound, audioProfile);
      } else if (left <= 0) {
        timedCompletedRef.current = true;
        setTimedRunning(false);
        setTimedEndAtMs(null);
        playGo(sound, audioProfile);
        completeRef.current();
      }
    };
    tick();
    const t = setInterval(tick, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [phase, timed, timedRunning, paused, timedEndAtMs, sound, audioProfile]);

  // Temporizador de descanso entre series, basado en timestamp objetivo.
  useEffect(() => {
    if (phase !== 'rest' || paused || restEndAtMs == null) return;
    restCompletedRef.current = false;
    const tick = () => {
      if (restCompletedRef.current) return;
      const left = Math.max(0, Math.ceil((restEndAtMs - Date.now()) / 1000));
      setRestLeft(left);
      if (left > 0 && left <= 3 && restSpokenRef.current !== left) {
        restSpokenRef.current = left;
        playTick(sound, audioProfile);
        speakEs(String(left), sound, audioProfile);
      } else if (left <= 0) {
        restCompletedRef.current = true;
        setRestEndAtMs(null);
        playGo(sound, audioProfile);
        speakEs('¡Vamos!', sound, audioProfile);
        advanceRestRef.current();
      }
    };
    tick();
    const t = setInterval(tick, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [phase, paused, restEndAtMs, sound, audioProfile]);

  function clearSession() {
    clearedSessionRef.current = true;
    if (draft) clearPersistedState(sessionKeyFor(draft));
  }

  function togglePause() {
    const now = Date.now();
    if (!paused) {
      const totalMs = getCurrentElapsedMs(now);
      setElapsedBaseMs(totalMs);
      setStartedAtMs(null);
      setElapsedSec(Math.floor(totalMs / 1000));
      if (phase === 'work' && timed && timedRunning && timedEndAtMs != null) {
        setTimedLeft(Math.max(0, Math.ceil((timedEndAtMs - now) / 1000)));
        setTimedEndAtMs(null);
      }
      if (phase === 'rest' && restEndAtMs != null) {
        setRestLeft(Math.max(0, Math.ceil((restEndAtMs - now) / 1000)));
        setRestEndAtMs(null);
      }
      setPaused(true);
    } else {
      setStartedAtMs(now);
      if (phase === 'work' && timed && timedRunning) {
        setTimedEndAtMs(now + timedLeft * 1000);
      }
      if (phase === 'rest') {
        setRestEndAtMs(now + restLeft * 1000);
      }
      setPaused(false);
    }
  }

  function nextStepFor(curEx: number, curSet: number): { exIdx: number; setIdx: number } | null {
    const cur = exercises[curEx];
    if (!cur) return null;
    if (curSet + 1 < cur.sets) return { exIdx: curEx, setIdx: curSet + 1 };
    if (curEx + 1 < exercises.length) return { exIdx: curEx + 1, setIdx: 0 };
    return null;
  }

  function enterSummary() {
    const finalMs = getCurrentElapsedMs();
    const finalSec = Math.floor(finalMs / 1000);
    setElapsedBaseMs(finalMs);
    setStartedAtMs(null);
    setElapsedSec(finalSec);
    setPhase('summary');
    setPaused(false);
    setTimedRunning(false);
    setTimedEndAtMs(null);
    setRestEndAtMs(null);
    setDurationMin(String(Math.max(1, Math.round(finalSec / 60))));
    setAnnouncement('Rutina terminada.');
    playDone(sound, audioProfile);
    speakEs('Rutina terminada. Buen trabajo.', sound, audioProfile);
  }

  /** «Corre suave, 1 minuto 30 segundos». */
  function announceLeg(step: PlayerStep, seconds: number) {
    const m = Math.floor(seconds / 60), s = seconds % 60;
    const span = [m ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : '', s ? `${s} segundos` : ''].filter(Boolean).join(' ');
    setAnnouncement(`${step.name}, ${span}.`);
    speakEs(`${step.name}, ${span}`, sound, audioProfile);
  }

  function startTimedExercise() {
    if (!ex || !timed) return;
    const target = Math.max(1, Number(repsInput) || ex.reps);
    const seconds = timedLeft <= 0 || !paused ? target : timedLeft;
    const now = Date.now();
    setTimedLeft(seconds);
    setTimedEndAtMs(now + seconds * 1000);
    timedSpokenRef.current = null;
    timedCompletedRef.current = false;
    if (paused || startedAtMs == null) setStartedAtMs(now);
    setPaused(false);
    setTimedRunning(true);
    playGo(sound, audioProfile);
    if (ex.block === 'intervalo') {
      announceLeg(ex, seconds);
      return;
    }
    setAnnouncement(`Empieza ${ex.name}, ${seconds} segundos.`);
    speakEs(`Empieza, ${seconds} segundos`, sound, audioProfile);
  }

  /** Segundos hechos del paso cronometrado actual (0 si no ha empezado). */
  function timedDoneSec(step: PlayerStep): number {
    const left = timedRunning && timedEndAtMs != null ? Math.max(0, Math.ceil((timedEndAtMs - Date.now()) / 1000)) : timedLeft;
    return Math.max(0, step.reps - left);
  }

  function completeCurrentSet() {
    if (!ex) return;
    const now = Date.now();
    const doneSec = ex.block ? timedDoneSec(ex) : 0;
    if (ex.block && doneSec === 0) {
      // Saltado sin empezar: no hay nada que registrar ni de qué descansar.
      goToNextAfterRest(false);
      return;
    }
    const entry: LoggedEntry = ex.block ? {
      exercise_id: ex.exercise_id, name: ex.name, reps: '', weight_kg: '', rir: '', block: ex.block, duration_s: doneSec, round: setIdx,
      ...(ex.block === 'cardio' ? { rounds: ex.sets } : {}),
    } : {
      exercise_id: ex.exercise_id,
      name: ex.name,
      reps: repsInput.trim() || String(ex.reps),
      weight_kg: inputToKgText(weightInput.trim()),
      rir: rirInput.trim(),
    };
    const nextLogged = [...logged, entry];
    setLogged(nextLogged);
    setTimedRunning(false);
    setTimedEndAtMs(null);

    const next = nextStepFor(exIdx, setIdx);
    if (!next) {
      enterSummary();
      return;
    }

    const nextEx = exercises[next.exIdx];
    if (ex.block === 'intervalo') {
      // Los tramos van seguidos: sin pantalla de descanso.
      goToNextAfterRest();
      announceLeg(nextEx, nextEx.reps);
      return;
    }
    const restSec = ex.rest_s > 0 ? ex.rest_s : 60;
    setRestTotal(restSec);
    setRestLeft(restSec);
    setRestEndAtMs(now + restSec * 1000);
    restSpokenRef.current = null;
    restCompletedRef.current = false;
    if (paused || startedAtMs == null) setStartedAtMs(now);
    setPaused(false);
    setPhase('rest');
    setAnnouncement(`Descanso de ${restSec} segundos. Sigue ${nextEx.name}.`);
    speakEs(`Descansa ${restSec} segundos. Sigue ${nextEx.name}.`, sound, audioProfile);
  }
  completeRef.current = completeCurrentSet;

  function goToNextAfterRest(autoStart = true) {
    const next = nextStepFor(exIdx, setIdx);
    if (!next) {
      enterSummary();
      return;
    }
    const nextEx = exercises[next.exIdx];
    setRestEndAtMs(null);
    restSpokenRef.current = null;
    setExIdx(next.exIdx);
    setSetIdx(next.setIdx);
    loadInputsFor(nextEx, logged);
    if (nextEx.block && autoStart) {
      setTimedEndAtMs(Date.now() + nextEx.reps * 1000);
      setTimedRunning(true);
    }
    if (paused || startedAtMs == null) setStartedAtMs(Date.now());
    setPaused(false);
    setPhase('work');
    setAnnouncement(`${stepLabel(exercises, next.exIdx, next.setIdx)}: ${nextEx.name}.`);
  }
  advanceRestRef.current = () => goToNextAfterRest();

  function skipExercise() {
    setTimedRunning(false);
    setTimedEndAtMs(null);
    setRestEndAtMs(null);
    if (exIdx + 1 < exercises.length) {
      const nextExIdx = exIdx + 1;
      setExIdx(nextExIdx);
      setSetIdx(0);
      loadInputsFor(exercises[nextExIdx], logged);
      setPhase('work');
    } else {
      enterSummary();
    }
  }

  function restoreInputs(last: LoggedEntry, step: PlayerStep) {
    if (step.block) {
      loadInputsFor(step, []);
      return;
    }
    setRepsInput(last.reps);
    setWeightInput(kgTextToInput(last.weight_kg));
    setRirInput(last.rir);
    setTimedLeft(Math.max(1, Number(last.reps) || step.reps));
  }

  function goBackStep() {
    stopSpeech();
    setTimedRunning(false);
    setTimedEndAtMs(null);
    setRestEndAtMs(null);
    timedSpokenRef.current = null;
    restSpokenRef.current = null;
    if (phase === 'rest') {
      const last = logged[logged.length - 1];
      const nextLogged = logged.slice(0, -1);
      setLogged(nextLogged);
      setPhase('work');
      if (paused || startedAtMs == null) setStartedAtMs(Date.now());
      setPaused(false);
      if (last && ex && isSameStep(last, ex)) restoreInputs(last, ex);
      return;
    }
    if (setIdx > 0) {
      const targetSet = setIdx - 1;
      const last = logged[logged.length - 1];
      const pop = Boolean(last && ex && isSameStep(last, ex) && (!ex.block || last.round === targetSet));
      const nextLogged = pop ? logged.slice(0, -1) : logged;
      setLogged(nextLogged);
      setSetIdx(targetSet);
      if (pop && last && ex) {
        restoreInputs(last, ex);
      } else if (ex) {
        loadInputsFor(ex, nextLogged);
      }
      return;
    }
    if (exIdx > 0) {
      const prevExIdx = exIdx - 1;
      const prevEx = exercises[prevExIdx];
      const last = logged[logged.length - 1];
      const lastSet = Math.max(0, prevEx.sets - 1);
      const pop = Boolean(last && isSameStep(last, prevEx) && (!prevEx.block || last.round === lastSet));
      const nextLogged = pop ? logged.slice(0, -1) : logged;
      const prevLoggedCount = nextLogged.filter((entry) => isSameStep(entry, prevEx)).length;
      const targetSet = prevEx.block ? lastSet : pop ? Math.min(lastSet, prevLoggedCount) : 0;
      setLogged(nextLogged);
      setExIdx(prevExIdx);
      setSetIdx(targetSet);
      if (pop && last) {
        restoreInputs(last, prevEx);
      } else {
        loadInputsFor(prevEx, nextLogged);
      }
    }
  }

  function cycleSound() {
    const idx = SOUND_ORDER.indexOf(sound);
    const next = SOUND_ORDER[(idx + 1) % SOUND_ORDER.length];
    setSound(next);
    saveSoundMode(next);
    if (next === 'mute') stopSpeech();
    else if (next === 'beeps') playTick(next, audioProfile);
    else speakEs('Voz activada', next, audioProfile);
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
    if (sound !== 'mute') playTick(sound, next);
  }

  /** Con menos del 70 % hecho, el entreno se guarda pero la sesión del programa sigue pendiente. */
  const programDone = draft?.workout.interval_steps
    // Por tiempo: un tramo cortado a los pocos segundos no cuenta como entero.
    ? logged.reduce((a, l) => a + (l.duration_s ?? 0), 0) >= 0.7 * exercises.reduce((a, s) => a + s.reps, 0)
    : logged.length >= 0.7 * exercises.reduce((a, s) => a + s.sets, 0);

  async function saveWorkout(e: Event) {
    e.preventDefault();
    if (!draft) return;
    setError('');
    const dur = Number(durationMin);
    if (!Number.isFinite(dur) || dur <= 0) {
      setError('Escribe cuántos minutos duró el entreno.');
      return;
    }
    if (rpe == null) {
      setError('Elige qué tan duro fue.');
      return;
    }
    setBusy(true);
    try {
      const run = draft.workout.activity === 'carrera';
      const id = draft.program && programDone ? programWorkoutId(draft.program.planId, draft.program.session, newId().slice(-8)) : newId();
      const workoutDate = draft.date ?? queryDate() ?? todayLocal();
      // Una sola transacción: si algo falla no queda un entreno a medias ni se duplica al reintentar.
      await localDb.transaction('rw', [localDb.table('workout'), localDb.table('gym_set'), localDb.outbox, localDb.meta], async () => {
        await save('workout', {
          id,
          local_date: workoutDate,
          // Solo con hora real si la sesión es de hoy: permite fusionarla con el entreno del reloj.
          started_at: workoutDate === todayLocal() && sessionStartedAtMs != null ? new Date(sessionStartedAtMs).toISOString() : null,
          kind: run ? 'other' : 'gym',
          activity: run ? 'carrera' : draft.workout.activity === 'casa' ? 'casa' : 'fuerza',
          stroke: null,
          duration_min: dur,
          moving_min: null,
          distance_m: null,
          avg_hr: null,
          swolf: null,
          kcal_device: null,
          rpe,
          notes: notes.trim() || null,
          source: 'manual',
        });
        let ord = 0;
        for (const s of run ? [] : logged) {
          await save('gym_set', {
            id: newId(),
            workout_id: id,
            ord: ++ord,
            exercise_id: s.exercise_id,
            reps: n(s.reps),
            weight_kg: n(s.weight_kg),
            rir: n(s.rir),
            ...(s.block ? { block: s.block, duration_s: s.duration_s, ...(s.rounds ? { rounds: s.rounds } : {}) } : {}),
          });
        }
        await localDb.meta.delete('workout_draft');
      });
      if (workoutDate === todayLocal() && sessionStartedAtMs != null) scheduleWatchMerge(getUserTz(), sessionStartedAtMs);
      clearSession();
      void syncNow().catch(() => undefined);
      setCelebration('workout');
      onDone();
    } catch {
      setError('No se pudo guardar el entreno. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  function requestExit() {
    if (logged.length === 0 || phase === 'summary') {
      stopSpeech();
      clearSession();
      onDone();
      return;
    }
    setConfirmExit(true);
  }

  const isActiveWorkout = Boolean(draft && ex && !swimDraft && phase !== 'summary');
  useBackHandler(isActiveWorkout && !confirmExit, () => requestExit());
  useBackHandler(isActiveWorkout && confirmExit, () => setConfirmExit(false));

  const mediaTitle = (step: PlayerStep) =>
    `${step.name} · ${step.block ? stepLabel(exercises, exIdx, setIdx) : `Serie ${setIdx + 1}/${step.sets}`}`;

  mediaHandlersRef.current = {
    onPlay: () => {
      if (paused) {
        togglePause();
      } else if (phase === 'work' && timed && !timedRunning) {
        startTimedExercise();
      }
    },
    onPause: () => {
      if (!paused) togglePause();
    },
    onNext: () => {
      if (phase === 'work') {
        completeCurrentSet();
      } else if (phase === 'rest') {
        stopSpeech();
        goToNextAfterRest();
      }
    },
    onPrev: () => {
      goBackStep();
    },
  };

  useEffect(() => {
    if (!loaded || !isActiveWorkout || !draft || !ex) {
      clearWorkoutMediaSession();
      return;
    }
    return setupWorkoutMediaSession({
      title: mediaTitle(ex),
      artist: draft.workout.title,
      album: 'Tali Fitness · Rutina guiada',
      playbackState: paused ? 'paused' : 'playing',
      onPlay: () => mediaHandlersRef.current.onPlay(),
      onPause: () => mediaHandlersRef.current.onPause(),
      onNext: () => mediaHandlersRef.current.onNext(),
      onPrev: () => mediaHandlersRef.current.onPrev(),
    });
  }, [loaded, isActiveWorkout, draft?.workout.title]);

  useEffect(() => {
    if (!loaded || !isActiveWorkout || !draft || !ex) return;
    const next = nextStepFor(exIdx, setIdx);
    const upcoming = next ? exercises[next.exIdx] : null;
    const title = phase === 'rest'
      ? `Descanso · Sigue ${upcoming?.name ?? ex.name}`
      : mediaTitle(ex);
    updateWorkoutMediaSession({
      title,
      artist: draft.workout.title,
      album: 'Tali Fitness · Rutina guiada',
      playbackState: paused ? 'paused' : 'playing',
    });
  }, [loaded, isActiveWorkout, draft, ex, exIdx, setIdx, phase, paused, exercises]);

  if (swimDraft) return <ReproductorPiscina draft={swimDraft} onDone={onDone} />;

  if (!loaded) {
    return (
      <main aria-busy="true">
        <span class="sr">Cargando rutina…</span>
        <div class="sk-card" />
      </main>
    );
  }

  if (!draft || !ex) {
    return (
      <main class="screen-enter">
        <header class="subbar">
          <a class="back-btn" href="/entreno/sugerido" aria-label="Volver" onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigateBack('/entreno/sugerido'); }}><IconBack size={20} /></a>
          <div class="subbar-title">
            <h1>Rutina guiada</h1>
          </div>
        </header>
        <section class="card">
          <p>No hay una rutina de ejercicios cargada para reproducir.</p>
          <p><a class="btn primary full" href="/entreno/sugerido">Ir a sugerencia de hoy</a></p>
        </section>
      </main>
    );
  }

  const totalSets = exercises.reduce((s, e) => s + e.sets, 0);
  const doneBeforeEx = exercises.slice(0, exIdx).reduce((s, e) => s + e.sets, 0);
  const currentSetNumber = Math.min(totalSets, doneBeforeEx + setIdx + (phase === 'rest' ? 1 : 0));
  const progressPct = totalSets > 0 ? Math.round((currentSetNumber / totalSets) * 100) : 0;
  const nextStep = nextStepFor(exIdx, setIdx);
  const nextEx = nextStep ? exercises[nextStep.exIdx] : null;
  const strength = exercises.filter((e) => !e.block);
  const hasBlocks = strength.length !== exercises.length;
  const blockBadge = ex.block === 'intervalo' ? 'Carrera' : ex.block === 'calentamiento' ? 'Calentamiento' : ex.block === 'cardio' ? 'Cardio'
    : `Ejercicio ${strength.indexOf(ex) + 1} de ${strength.length}`;

  return (
    <main class="screen-enter player-shell">
      <header class="subbar">
        <button type="button" class="back-btn" aria-label="Salir de la rutina" onClick={requestExit}>
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>{draft.workout.title}</h1>
          <p class="subbar-sub num">
            {phase === 'summary' ? 'Resumen' : `${hasBlocks ? 'Paso' : 'Serie'} ${Math.max(1, currentSetNumber)} de ${totalSets}`} · {formatClock(elapsedSec)}
          </p>
        </div>
        <button
          type="button"
          class="player-sound-btn"
          aria-pressed={audioProfile === 'pool'}
          aria-label={`Perfil acústico: ${audioProfile === 'pool' ? 'Alberca (silbato)' : 'Estándar'}`}
          onClick={toggleAudioProfile}
        >
          <span>{audioProfile === 'pool' ? 'Silbato' : 'Estándar'}</span>
        </button>
        <button
          type="button"
          class="player-sound-btn"
          aria-pressed={mediaKeys}
          aria-label="Controlar con audífonos y pantalla bloqueada (pausa la música de otras apps)"
          title="Pausa la música de otras apps"
          onClick={toggleMediaKeys}
        >
          <span>{mediaKeys ? 'Audífonos ✓' : 'Audífonos'}</span>
        </button>
        <button
          type="button"
          class="player-sound-btn"
          aria-label={`Sonido: ${SOUND_LABEL[sound]}`}
          onClick={cycleSound}
        >
          {sound === 'mute' ? <IconVolumeOff size={17} /> : <IconVolume size={17} />}
          <span>{SOUND_LABEL[sound]}</span>
        </button>
      </header>

      <div class="player-progress" aria-hidden="true">
        <div class="player-progress-bar" style={{ width: `${phase === 'summary' ? 100 : progressPct}%` }} />
      </div>

      <div class="sr" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>

      {confirmExit && (
        <section class="card player-exit-card" role="alert">
          <p><strong>¿Salir de la rutina?</strong> {hasBlocks ? `Llevas ${loggedSummary(logged)}.` : `Llevas ${logged.length} ${logged.length === 1 ? 'serie registrada' : 'series registradas'}.`}</p>
          <div class="item-row">
            <button type="button" class="btn primary" onClick={() => setConfirmExit(false)}>Seguir entrenando</button>
            <button type="button" class="btn" onClick={() => { setConfirmExit(false); enterSummary(); }}>Guardar lo hecho</button>
            <button type="button" class="link alert" onClick={() => { stopSpeech(); clearSession(); onDone(); }}>Salir sin guardar</button>
          </div>
        </section>
      )}

      {phase === 'work' && (
        <section class="card player-stage" aria-label="Ejercicio actual">
          <div class="player-step-meta">
            <span class="block-badge">{blockBadge}</span>
            <span class="count-pill num">{stepLabel(exercises, exIdx, setIdx)}</span>
          </div>

          <h2>{ex.name}</h2>

          <p class="player-target num">
            {ex.block ? spanEs(ex.reps) : timed
              ? `${ex.reps} s · RIR ${ex.rir}`
              : `${ex.reps} reps${weightLabel(ex)} · RIR ${ex.rir}`}
          </p>

          {ex.progression_note && <p class="muted sugg-progression">{ex.progression_note}</p>}
          {!ex.block && <StartingWeight ex={ex} />}
          {ex.notes && <p class="sugg-note">{ex.notes}</p>}

          <ExerciseImages key={ex.exercise_id} id={ex.exercise_id} name={ex.name} images={ex.images} paused={paused} holding={timed && timedRunning} />
          <HowToSteps id={ex.exercise_id} name={ex.name} collapsible={ex.block !== 'calentamiento'} />

          {timed && (
            <div class="player-timed-box">
              <div class="player-clock num">{formatClock(timedLeft)}</div>
              <div class="item-row">
                {!timedRunning ? (
                  <button
                    type="button"
                    class="btn primary"
                    onClick={startTimedExercise}
                  >
                    <IconPlay size={17} />
                    <span>{paused ? 'Seguir' : `Empezar ${ex.block === 'intervalo' ? spanEs(ex.reps) : `${Number(repsInput) || ex.reps} s`}`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    class="btn"
                    onClick={togglePause}
                  >
                    {paused ? <IconPlay size={17} /> : <IconPause size={17} />}
                    <span>{paused ? 'Seguir' : 'Pausar'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {!ex.block && <div class="player-inputs">
            <div class="grid3">
              <div>
                <label for="pl-reps">{timed ? 'Seg' : 'Reps'}</label>
                <input
                  id="pl-reps"
                  type="number"
                  inputMode="numeric"
                  value={repsInput}
                  onInput={(e) => {
                    const v = (e.target as HTMLInputElement).value;
                    setRepsInput(v);
                    if (timed && !timedRunning) setTimedLeft(Math.max(1, Number(v) || ex.reps));
                  }}
                />
              </div>
              <div>
                <label for="pl-kg">{weightUnit(getUnits()) === 'lb' ? 'Lb' : 'Kg'}</label>
                <input
                  id="pl-kg"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  placeholder="0"
                  value={weightInput}
                  onInput={(e) => setWeightInput((e.target as HTMLInputElement).value)}
                />
              </div>
              <div>
                <label for="pl-rir">RIR</label>
                <input
                  id="pl-rir"
                  type="number"
                  inputMode="numeric"
                  placeholder="RIR"
                  value={rirInput}
                  onInput={(e) => setRirInput((e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
          </div>}

          <button type="button" class="btn primary full" onClick={completeCurrentSet}>
            <IconCheck size={18} />
            <span>{!ex.block ? 'Serie lista' : timedLeft < ex.reps ? 'Terminar antes' : ex.block === 'intervalo' ? 'Saltar tramo' : ex.block === 'cardio' ? 'Saltar intervalo' : 'Saltar paso'}</span>
          </button>

          <div class="item-row player-nav-row">
            <button type="button" class="btn" disabled={exIdx === 0 && setIdx === 0} onClick={goBackStep}>
              Anterior
            </button>
            {!timed && (
              <button type="button" class="btn" onClick={togglePause}>
                {paused ? <IconPlay size={16} /> : <IconPause size={16} />}
                <span>{paused ? 'Seguir' : 'Pausar'}</span>
              </button>
            )}
            {ex.block !== 'intervalo' && (
              <button type="button" class="btn" onClick={skipExercise}>
                <IconSkipForward size={16} />
                <span>Saltar ejercicio</span>
              </button>
            )}
          </div>
        </section>
      )}

      {phase === 'rest' && (
        <section class="card player-rest" aria-label="Descanso">
          <span class="block-badge">Descanso</span>
          <div class="player-clock num">{formatClock(restLeft)}</div>
          <div class="player-progress" aria-hidden="true">
            <div class="player-progress-bar" style={{ width: `${restTotal > 0 ? Math.round(((restTotal - restLeft) / restTotal) * 100) : 0}%` }} />
          </div>

          {nextEx && nextStep && (
            <div class="player-next">
              {nextEx.images[0] && <img src={nextEx.images[0]} alt="" width={72} height={48} />}
              <div>
                <p class="muted">Sigue · {stepLabel(exercises, nextStep.exIdx, nextStep.setIdx)}</p>
                <strong>{nextEx.name}</strong>
                <p class="num muted">
                  {isTimedStep(nextEx)
                    ? `${nextEx.reps} s`
                    : `${nextEx.reps} reps${weightLabel(nextEx)}${startingWeight(nextEx) && nextEx.weight_kg == null ? ' estimado' : ''}`}
                </p>
              </div>
            </div>
          )}

          <div class="item-row">
            <button
              type="button"
              class="btn"
              onClick={() => {
                setRestLeft((r) => r + 15);
                setRestTotal((t) => t + 15);
                restSpokenRef.current = null;
                if (!paused) {
                  setRestEndAtMs((end) => (end != null ? end + 15_000 : Date.now() + (restLeft + 15) * 1000));
                }
              }}
            >
              +15 s
            </button>
            <button type="button" class="btn" onClick={togglePause}>
              {paused ? <IconPlay size={16} /> : <IconPause size={16} />}
              <span>{paused ? 'Seguir' : 'Pausar'}</span>
            </button>
            <button type="button" class="btn" onClick={goBackStep}>
              Anterior
            </button>
          </div>

          <button type="button" class="btn primary full" onClick={() => { stopSpeech(); goToNextAfterRest(); }}>
            <IconSkipForward size={17} />
            <span>Saltar descanso</span>
          </button>
        </section>
      )}

      {phase === 'summary' && (
        <form onSubmit={saveWorkout}>
          <section class="card">
            <h2>¡Rutina terminada!</h2>
            <p class="muted">
              Completaste {hasBlocks ? loggedSummary(logged) : <><strong class="num">{logged.length}</strong> {logged.length === 1 ? 'serie' : 'series'}</>} en{' '}
              <strong class="num">{formatClock(elapsedSec)}</strong>.
            </p>
            {draft.program && !programDone && <p role="status">Hiciste menos del 70 % de la sesión. Se guarda el entreno, pero la sesión sigue pendiente en tu programa.</p>}
            <label for="pl-dur">Duración (min)</label>
            <input
              id="pl-dur"
              type="number"
              inputMode="numeric"
              value={durationMin}
              onInput={(e) => setDurationMin((e.target as HTMLInputElement).value)}
            />
          </section>

          <section class="card">
            <EffortPicker value={rpe} onChange={setRpe} />
          </section>

          <section class="card">
            <label for="pl-notes">Notas</label>
            <textarea id="pl-notes" rows={2} value={notes} onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)} />
          </section>

          {error && <p class="error" role="alert">{error}</p>}
          <button class="btn primary full" disabled={busy}>
            <IconCheck size={18} />
            <span>{busy ? 'Guardando…' : 'Guardar entreno'}</span>
          </button>
          <button type="button" class="link" disabled={busy} onClick={() => { stopSpeech(); clearSession(); onDone(); }}>
            Volver sin guardar
          </button>
        </form>
      )}
    </main>
  );
}
