import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { isTimedExercise } from '../../shared/progression';
import type { SuggestedGymExercise, SuggestedWorkout } from '../../shared/workout-templates';
import { ExerciseImages } from '../components/ExerciseImages';
import { EFFORTS, EffortPicker } from '../components/EffortPicker';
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
import { navigateBack, useBackHandler } from '../back';

type Phase = 'work' | 'rest' | 'summary';
type LoggedEntry = {
  exercise_id: string;
  name: string;
  reps: string;
  weight_kg: string;
  rir: string;
};

type Draft = {
  date?: string;
  suggestionId?: string | null;
  workout: SuggestedWorkout;
};

type PersistedPlayerState = {
  phase: Phase;
  exIdx: number;
  setIdx: number;
  paused: boolean;
  startedAtMs: number | null;
  /** Inicio real de la sesión (no se reinicia al pausar/reanudar). */
  sessionStartedAtMs?: number | null;
  elapsedBaseMs: number;
  logged: LoggedEntry[];
  repsInput: string;
  weightInput: string;
  rirInput: string;
  timedRunning: boolean;
  timedLeft: number;
  timedEndAtMs: number | null;
  restLeft: number;
  restTotal: number;
  restEndAtMs: number | null;
  durationMin: string;
  rpe: number | null;
  notes: string;
};

const SOUND_LABEL: Record<SoundMode, string> = {
  voice: 'Voz',
  beeps: 'Pitidos',
  mute: 'Silencio',
};
const SOUND_ORDER: SoundMode[] = ['voice', 'beeps', 'mute'];

const n = (v: string) => (v.trim() === '' ? null : Number(v));

function sessionKeyFor(d: Draft): string {
  const date = d.date ?? queryDate() ?? todayLocal();
  const id = d.workout.template_id || d.workout.title || 'rutina';
  return `brazada.player_state.${date}.${id}`;
}

function readPersistedState(key: string): PersistedPlayerState | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPlayerState>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.logged)) return null;
    if (typeof parsed.exIdx !== 'number' || typeof parsed.setIdx !== 'number') return null;
    if (parsed.phase !== 'work' && parsed.phase !== 'rest' && parsed.phase !== 'summary') return null;
    return parsed as PersistedPlayerState;
  } catch {
    return null;
  }
}

function writePersistedState(key: string, state: PersistedPlayerState): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    // sessionStorage no disponible o lleno
  }
}

function clearPersistedState(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignorar
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function nearestEffort(rpe: number): number {
  let best = EFFORTS[0].rpe;
  for (const e of EFFORTS) {
    if (Math.abs(e.rpe - rpe) < Math.abs(best - rpe)) best = e.rpe;
  }
  return best;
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

  const exercises = draft?.workout.gym_exercises ?? [];
  const ex: SuggestedGymExercise | undefined = exercises[exIdx];
  const timed = ex ? isTimedExercise({ id: ex.exercise_id, name: ex.name }) : false;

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

  function loadInputsFor(targetEx: SuggestedGymExercise, history: LoggedEntry[]) {
    const prev = [...history].reverse().find((l) => l.exercise_id === targetEx.exercise_id);
    const nextReps = prev ? prev.reps : String(targetEx.reps);
    setRepsInput(nextReps);
    setWeightInput(prev ? prev.weight_kg : (targetEx.weight_kg != null ? String(targetEx.weight_kg) : ''));
    setRirInput('');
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
      if (d?.workout?.kind === 'gym' && d.workout.gym_exercises?.length) {
        setDraft(d);
        clearedSessionRef.current = false;
        const saved = readPersistedState(sessionKeyFor(d));
        const maxIdx = d.workout.gym_exercises.length - 1;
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
          loadInputsFor(d.workout.gym_exercises[0], []);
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
    setAnnouncement(`Empieza ${ex.name}, ${seconds} segundos.`);
    playGo(sound, audioProfile);
    speakEs(`Empieza, ${seconds} segundos`, sound, audioProfile);
  }

  function completeCurrentSet() {
    if (!ex) return;
    const now = Date.now();
    const entry: LoggedEntry = {
      exercise_id: ex.exercise_id,
      name: ex.name,
      reps: repsInput.trim() || String(ex.reps),
      weight_kg: weightInput.trim(),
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

    const restSec = ex.rest_s > 0 ? ex.rest_s : 60;
    const nextEx = exercises[next.exIdx];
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

  function goToNextAfterRest() {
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
    if (paused || startedAtMs == null) setStartedAtMs(Date.now());
    setPaused(false);
    setPhase('work');
    setAnnouncement(`Serie ${next.setIdx + 1} de ${nextEx.sets}: ${nextEx.name}.`);
  }
  advanceRestRef.current = goToNextAfterRest;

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
      if (last && ex && last.exercise_id === ex.exercise_id) {
        setRepsInput(last.reps);
        setWeightInput(last.weight_kg);
        setRirInput(last.rir);
        setTimedLeft(Math.max(1, Number(last.reps) || ex.reps));
      }
      return;
    }
    if (setIdx > 0) {
      const targetSet = setIdx - 1;
      const last = logged[logged.length - 1];
      const pop = Boolean(last && ex && last.exercise_id === ex.exercise_id);
      const nextLogged = pop ? logged.slice(0, -1) : logged;
      setLogged(nextLogged);
      setSetIdx(targetSet);
      if (pop && last && ex) {
        setRepsInput(last.reps);
        setWeightInput(last.weight_kg);
        setRirInput(last.rir);
        setTimedLeft(Math.max(1, Number(last.reps) || ex.reps));
      } else if (ex) {
        loadInputsFor(ex, nextLogged);
      }
      return;
    }
    if (exIdx > 0) {
      const prevExIdx = exIdx - 1;
      const prevEx = exercises[prevExIdx];
      const last = logged[logged.length - 1];
      const pop = Boolean(last && last.exercise_id === prevEx.exercise_id);
      const nextLogged = pop ? logged.slice(0, -1) : logged;
      const prevLoggedCount = nextLogged.filter((entry) => entry.exercise_id === prevEx.exercise_id).length;
      const targetSet = pop ? Math.min(Math.max(0, prevEx.sets - 1), prevLoggedCount) : 0;
      setLogged(nextLogged);
      setExIdx(prevExIdx);
      setSetIdx(targetSet);
      if (pop && last) {
        setRepsInput(last.reps);
        setWeightInput(last.weight_kg);
        setRirInput(last.rir);
        setTimedLeft(Math.max(1, Number(last.reps) || prevEx.reps));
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
      const id = newId();
      const workoutDate = draft.date ?? queryDate() ?? todayLocal();
      await save('workout', {
        id,
        local_date: workoutDate,
        // Solo con hora real si la sesión es de hoy: permite fusionarla con el entreno del reloj.
        started_at: workoutDate === todayLocal() && sessionStartedAtMs != null ? new Date(sessionStartedAtMs).toISOString() : null,
        kind: 'gym',
        activity: draft.workout.activity === 'casa' ? 'casa' : 'fuerza',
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
      for (const s of logged) {
        await save('gym_set', {
          id: newId(),
          workout_id: id,
          ord: ++ord,
          exercise_id: s.exercise_id,
          reps: n(s.reps),
          weight_kg: n(s.weight_kg),
          rir: n(s.rir),
        });
      }
      await localDb.meta.delete('workout_draft');
      if (workoutDate === todayLocal() && sessionStartedAtMs != null) scheduleWatchMerge(getUserTz(), sessionStartedAtMs);
      clearSession();
      await syncNow().catch(() => undefined);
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
      title: `${ex.name} · Serie ${setIdx + 1}/${ex.sets}`,
      artist: draft.workout.title,
      album: 'Brazada · Rutina guiada',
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
      : `${ex.name} · Serie ${setIdx + 1}/${ex.sets}`;
    updateWorkoutMediaSession({
      title,
      artist: draft.workout.title,
      album: 'Brazada · Rutina guiada',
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

  return (
    <main class="screen-enter player-shell">
      <header class="subbar">
        <button type="button" class="back-btn" aria-label="Salir de la rutina" onClick={requestExit}>
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>{draft.workout.title}</h1>
          <p class="subbar-sub num">
            {phase === 'summary' ? 'Resumen' : `Serie ${Math.max(1, currentSetNumber)} de ${totalSets}`} · {formatClock(elapsedSec)}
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
          <p><strong>¿Salir de la rutina?</strong> Llevas {logged.length} {logged.length === 1 ? 'serie registrada' : 'series registradas'}.</p>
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
            <span class="block-badge">Ejercicio {exIdx + 1} de {exercises.length}</span>
            <span class="count-pill num">Serie {setIdx + 1} de {ex.sets}</span>
          </div>

          <h2>{ex.name}</h2>

          <p class="player-target num">
            {timed
              ? `${ex.reps} s · RIR ${ex.rir}`
              : `${ex.reps} reps${ex.weight_kg != null ? ` · ${ex.weight_kg} kg` : ''} · RIR ${ex.rir}`}
          </p>

          {ex.progression_note && <p class="muted sugg-progression">{ex.progression_note}</p>}
          {ex.notes && <p class="sugg-note">{ex.notes}</p>}

          {ex.images.length > 0 && <ExerciseImages name={ex.name} images={ex.images} paused={paused || (timed && !timedRunning)} />}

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
                    <span>{paused ? 'Seguir' : `Empezar ${Number(repsInput) || ex.reps} s`}</span>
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

          <div class="player-inputs">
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
                <label for="pl-kg">Kg</label>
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
          </div>

          <button type="button" class="btn primary full" onClick={completeCurrentSet}>
            <IconCheck size={18} />
            <span>Serie lista</span>
          </button>

          <div class="item-row player-nav-row">
            <button type="button" class="btn" disabled={exIdx === 0 && setIdx === 0} onClick={goBackStep}>
              Anterior
            </button>
            <button type="button" class="btn" onClick={skipExercise}>
              <IconSkipForward size={16} />
              <span>Saltar ejercicio</span>
            </button>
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
                <p class="muted">Sigue · Serie {nextStep.setIdx + 1} de {nextEx.sets}</p>
                <strong>{nextEx.name}</strong>
                <p class="num muted">
                  {isTimedExercise({ id: nextEx.exercise_id, name: nextEx.name })
                    ? `${nextEx.reps} s`
                    : `${nextEx.reps} reps${nextEx.weight_kg != null ? ` · ${nextEx.weight_kg} kg` : ''}`}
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
              Completaste <strong class="num">{logged.length}</strong> {logged.length === 1 ? 'serie' : 'series'} en{' '}
              <strong class="num">{formatClock(elapsedSec)}</strong>.
            </p>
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
