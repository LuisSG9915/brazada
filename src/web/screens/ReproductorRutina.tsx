import { cuesOf } from '../exercise-anim/cues';
import { durationError, validReps } from '../../shared/workout-limits';
import { NextPreview } from '../components/NextPreview';
import { RestBreath } from '../components/RestBreath';
import { hapticsSupported } from '../breath/haptics';
import { resolveGear, weightsFor } from '../../shared/home-gear';
import { cachedTrainingProfile } from '../training-profile';
import { StartingWeight } from '../components/StartingWeight';
import { LIGHTER_HINT, eachText, plannedWeight, progressionText, startingWeight } from '../starting-weight-text';
import { Fragment } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { HowToSteps } from '../components/HowToSteps';
import { fmtWeight, weightOut, weightUnit } from '../../shared/units';
import { getUnits, inputToKgText, kgTextToInput } from '../units';
import { setCelebration } from '../celebrate';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { CountIn, RepStage, TimedStage, reducedMotion } from '../components/RhythmStage';
import { Mascot } from '../components/Mascot';
import { isGentleMode } from '../gentle-mode';
import { canAskRestAlerts, stopRestTimer, syncRestTimer } from '../rest-timer';
import { requestReminderPermission } from '../local-reminders';
import {
  CHANGE_SIDE,
  TEMPO_LABEL,
  countInCue,
  loadTempo,
  rhythmPhrases,
  saveTempo,
  sideCue,
  type Tempo,
  MOVE_VOICE_LABEL,
  loadMoveVoice,
  saveMoveVoice,
  type MoveVoice,
} from '../rhythm-cues';
import { rhythmOf, type Sides } from '../exercise-anim/reps';
import { loadRecap, type Mark, type Recap } from '../session-recap';
import { SET_EFFORTS, effortOf, equipOf, nextSetWeight, rirOf, stepWeight, type SetEffort } from '../set-effort';
import { SwapExercise } from '../components/SwapExercise';
import { replaceExercise, swapExercise } from '../../shared/exercise-swap';
import type { SuggestedGymExercise, SuggestedWorkout } from '../../shared/workout-templates';
import { EffortPicker } from '../components/EffortPicker';
import {
  IconBack,
  IconCheck,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSkipForward,
  IconVolume,
  IconVolumeOff,
} from '../components/Icons';
import { getUserTz, queryDate, todayLocal } from '../today';
import { scheduleWatchMerge } from '../health-connect';
import { ReproductorPiscina } from './ReproductorPiscina';
import {
  clearWorkoutMediaSession,
  loadAudioProfile,
  canUseMediaKeys,
  loadMediaKeys,
  REST_END,
  REST_START,
  loadSoundMode,
  loadVibrate,
  saveVibrate,
  vibrate,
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
import { isTimedExercise } from '../../shared/progression';
import { programWorkoutId, spanEs } from '../../shared/programs';
import { useWorkoutMusic } from '../use-workout-music';
import { WorkoutMusic } from '../components/WorkoutMusic';
import { effortSecond, restAllows } from '../../shared/motivation';
import {
  MOTIVATION_PHRASES,
  createMotivator,
  loadMotivation,
  motivationReady,
  saveMotivation,
  whenQuiet,
} from '../motivation';
import { prefetchClips } from '../voz-clips';
import { prefetchVideos } from '../video-cache';
import { navigateBack, useBackHandler } from '../back';
import { HeartRatePill } from '../components/HeartRate';
import { NO_STATS, sessionHr, useHeartRate } from '../heart-rate';
import { rampSets, type RampSet } from '../ramp-sets';
import { BuscarEjercicio } from '../components/BuscarEjercicio';
import { saveRoutine } from '../db/routines';
import { buildExercise, routineFromLogged } from '../own-routine';
import {
  addSet,
  appendExercise,
  canPair,
  doneBefore,
  isChange,
  linkPair,
  nextPos,
  pairAt,
  restAfter,
  skipInPair,
  type Pos,
} from '../superset';
import {
  ACTIVE_KEY,
  awayLegOf,
  blockEntry,
  catchUpLegs,
  SOUND_LABEL,
  SOUND_ORDER,
  clearActive,
  formatClock,
  freezeState,
  isGuided,
  nearestEffort,
  n,
  readActive,
  readPersistedState,
  sessionDone,
  sessionKeyFor,
  writeActive,
  isSameStep,
  isTimedStep,
  loggedSummary,
  playerSteps,
  stepLabel,
  type AwayLeg,
  type CaughtLegs,
  type Draft,
  type LoggedEntry,
  type Phase,
  type PlayerStep,
} from '../rutina-player';

/** « · 10 kg» si es dato de la persona, « · ~10 kg» si lo estimó la app. */
function weightLabel(ex: PlayerStep): string {
  if (ex.weight_kg != null)
    return ` · ${plannedWeight({ ...ex, weight_kg: ex.weight_kg })} ${weightUnit(getUnits())}${eachText(ex.exercise_id)}`;
  const est = startingWeight(ex);
  return est ? ` · ${est.short}${eachText(ex.exercise_id)}` : '';
}

/** «10 reps · 12 kg», en la unidad de la pantalla. */
const setText = (reps: string, weight: string, timed: boolean, id: string) =>
  `${reps} ${timed ? 's' : 'reps'}${Number(weight) > 0 ? ` · ${weight} ${weightUnit(getUnits())}${eachText(id)}` : ''}`;

/** « (+2)» si la serie que sigue cambia de peso. */
function diffText(next: string, last: string): string {
  const d = Math.round((Number(next) - Number(last)) * 100) / 100;
  return d ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)})` : '';
}

const markText = (m: Mark) =>
  m.mode === 'weight' && m.weight_kg != null
    ? `${fmtWeight(m.weight_kg, getUnits())} × ${m.reps}`
    : m.mode === 'time'
      ? `${m.reps} s`
      : `${m.reps} reps`;

/** Cómo se reparte un ejercicio por tiempo: `after`, la meta es de cada lado; `half`, se cambia a la mitad. Los intervalos no llevan lados. */
function sidesOf(s: PlayerStep): Sides {
  if (!isTimedStep(s) || s.block === 'cardio' || s.block === 'intervalo') return null;
  const own = rhythmOf(s.exercise_id).sides;
  // El calentamiento dura lo que dura: siempre se reparte.
  return own && s.block === 'calentamiento' ? 'half' : own;
}
/** Segundos que faltan al llegar a la mitad; null si el paso es tan corto que avisar estorba. */
const halfLeftOf = (total: number): number | null =>
  Number.isFinite(total) && total >= 10 ? total - Math.floor(total / 2) : null;
/** Lo que dura en pantalla «Cambia de lado». */
const SIDE_NOTE_S = 4;

/** Retraso con que un cambio de tramo ya no es solo el pulso del reloj: la app estuvo dormida. */
const LATE_LEG_MS = 5_000;

/** Corrige la serie recién hecha. Se aplica al salir del campo: un «1» a medio escribir no debe quedar guardado. */
function FixLast({
  last,
  timed,
  onChange,
  onEditing,
}: {
  last: LoggedEntry;
  timed: boolean;
  onChange: (change: { reps?: string; weight?: string }) => void;
  onEditing?: (editing: boolean) => void;
}) {
  const [reps, setReps] = useState(last.reps);
  const [weight, setWeight] = useState(kgTextToInput(last.weight_kg));
  useEffect(() => {
    setReps(last.reps);
  }, [last.reps]);
  const kg = kgTextToInput(last.weight_kg);
  const step = (by: number) =>
    onChange({ reps: String(Math.min(1000, Math.max(1, (Number(last.reps) || 0) + by * (timed ? 5 : 1)))) });
  const unit = timed ? 'segundos' : 'repeticiones';
  return (
    <>
      <div class="rest-weight">
        <button type="button" class="btn" aria-label={`Menos ${unit}`} onClick={() => step(-1)}>
          −
        </button>
        <strong
          class="num"
          aria-live="polite"
        >{`Hiciste ${last.reps || 0} ${timed ? 's' : Number(last.reps) === 1 ? 'rep' : 'reps'}`}</strong>
        <button type="button" class="btn" aria-label={`Más ${unit}`} onClick={() => step(1)}>
          +
        </button>
      </div>
      <details class="player-fix">
        <summary>
          {Number(kg) > 0 ? (
            <>
              <span class="num">{`${kg} ${weightUnit(getUnits())}`}</span> ·{' '}
            </>
          ) : timed ? null : (
            'Sin peso · '
          )}
          <span class="link">Corregir</span>
        </summary>
        <div class="player-inputs grid2">
          <div>
            <label for="fx-reps">{timed ? 'Segundos hechos' : 'Repeticiones hechas'}</label>
            <input
              id="fx-reps"
              type="number"
              inputMode="numeric"
              value={reps}
              onInput={(e) => setReps((e.target as HTMLInputElement).value)}
              onFocus={() => onEditing?.(true)}
              onBlur={(e) => {
                const v = (e.target as HTMLInputElement).value;
                if (!validReps(Number(v))) setReps(last.reps);
                else if (v !== last.reps) onChange({ reps: v });
                onEditing?.(false);
              }}
            />
          </div>
          <div>
            <label for="fx-kg">
              Peso usado ({weightUnit(getUnits())}
              {eachText(last.exercise_id)})
            </label>
            <input
              id="fx-kg"
              type="number"
              inputMode="decimal"
              step="any"
              value={weight}
              onInput={(e) => setWeight((e.target as HTMLInputElement).value)}
              onFocus={() => onEditing?.(true)}
              onBlur={(e) => {
                const v = (e.target as HTMLInputElement).value;
                if (v !== kgTextToInput(last.weight_kg)) onChange({ weight: v });
                onEditing?.(false);
              }}
            />
          </div>
        </div>
      </details>
    </>
  );
}

/** Segundos para colocarse antes de que una plancha empiece a contar. */
const PREP_S = 5;

export function ReproductorRutina({
  onDone = () => {
    if (typeof location !== 'undefined') location.assign('/');
  },
}: {
  onDone?: () => void;
}) {
  const [swimDraft, setSwimDraft] = useState<Draft | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<Phase>('work');
  const [exIdx, setExIdx] = useState(0);
  const [setIdx, setSetIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sound, setSound] = useState<SoundMode>(loadSoundMode);
  const [vibrates, setVibrates] = useState(loadVibrate);
  const [audioProfile, setAudioProfile] = useState<AudioProfile>(loadAudioProfile);
  const [mediaKeys, setMediaKeys] = useState<boolean>(loadMediaKeys);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [sessionStartedAtMs, setSessionStartedAtMs] = useState<number | null>(null);
  const [elapsedBaseMs, setElapsedBaseMs] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [logged, setLogged] = useState<LoggedEntry[]>([]);
  const [repsInput, setRepsInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  /** Peso elegido en el descanso para la serie que sigue; null = el mismo. */
  const [nextWeight, setNextWeight] = useState<string | null>(null);
  /** Cómo entra la serie: espera un toque, cuenta 3-2-1 o ya viene contada del descanso. */
  const [entry, setEntry] = useState<'idle' | 'count' | 'run'>('idle');
  const [kick, setKick] = useState(0);
  const [waiting, setWaiting] = useState(false);
  /** Corrigiendo la serie anterior: el descanso espera a que termine. */
  const [editing, setEditing] = useState(false);
  /** Eligiendo otro ejercicio: paso que se cambia, series suyas ya hechas y si la rutina se pausó por esto. */
  const [swapAt, setSwapAt] = useState<{ exIdx: number; done: number; paused: boolean } | null>(null);
  const editingRef = useRef(false);
  /** Series de aproximación marcadas del ejercicio actual. Solo guía: no se registran. */
  const [rampDone, setRampDone] = useState<number[]>([]);
  /** Mientras se escribe el peso no se recalculan: con «4» de «40» la tarjeta saltaría. */
  const [typingWeight, setTypingWeight] = useState(false);
  const rampWeight = useRef('');
  editingRef.current = editing || swapAt != null;
  const doneBtn = useRef<HTMLButtonElement>(null);
  const [tempo, setTempo] = useState<Tempo>(loadTempo);
  const [moveVoice, setMoveVoice] = useState(loadMoveVoice);
  const [recap, setRecap] = useState<Recap | null>(null);

  const [timedRunning, setTimedRunning] = useState(false);
  const [timedLeft, setTimedLeft] = useState(0);
  const [timedSide, setTimedSide] = useState<1 | 2>(1);
  /** Lo aguantado en el primer lado, para anotar el promedio de los dos. */
  const [firstSide, setFirstSide] = useState<number | null>(null);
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
  const [awayLeg, setAwayLeg] = useState<AwayLeg | null>(null);
  /** Tramos contados por hora mientras la app estuvo dormida; se pueden deshacer. */
  const [caught, setCaught] = useState<CaughtLegs | null>(null);
  /** De dónde se llegó al resumen: `rest` si la última serie ya quedó registrada. */
  const [summaryFrom, setSummaryFrom] = useState<'work' | 'rest'>('work');
  const [announcement, setAnnouncement] = useState('');
  /** Buscador de «+ Ejercicio» abierto; `paused` si pausó el descanso para elegir con calma. */
  const [adding, setAdding] = useState<{ paused: boolean } | null>(null);
  const addingRef = useRef(false);
  const [addedMsg, setAddedMsg] = useState<{ msg: string; at: number } | null>(null);
  const routineSaved = useRef(false);
  const [routineMsg, setRoutineMsg] = useState('');

  const exercises = useMemo(() => (draft ? playerSteps(draft.workout) : []), [draft]);
  const ex: PlayerStep | undefined = exercises[exIdx];
  const timed = ex ? isTimedStep(ex) : false;
  const sides = ex ? sidesOf(ex) : null;
  const hr = useHeartRate(Boolean(draft && ex && !swimDraft && phase !== 'summary'), !paused && startedAtMs != null);
  const music = useWorkoutMusic({
    running: Boolean(draft && ex && !swimDraft) && phase !== 'summary' && !paused && startedAtMs != null,
    finished: phase === 'summary',
    mediaKeys,
  });
  /** Pulso más alto del descanso en curso, para mostrar cuánto ha bajado. */
  const restPeak = useRef({ rest: -1, bpm: 0 });

  const [motivation, setMotivation] = useState(loadMotivation);
  const canMotivate = motivationReady() && !isGentleMode();
  const motivates = canMotivate && motivation && sound === 'voice' && audioProfile !== 'pool';
  const mayMotivate = useRef(false);
  mayMotivate.current = motivates && !paused && !confirmExit;
  const [motivator] = useState(() =>
    createMotivator(() => mayMotivate.current && document.visibilityState === 'visible'),
  );
  /** Rutina recién abierta, no una que se recupera. */
  const [fresh, setFresh] = useState(false);
  /** Se llegó al resumen por completarla, no por terminar antes ni al recargar. */
  const completed = useRef(false);
  useEffect(() => {
    if (fresh) void motivator.say('arranque');
  }, [fresh]);
  useEffect(() => motivator.newSet(), [exIdx, setIdx]);
  useEffect(() => {
    if (phase === 'rest') motivator.newRest();
  }, [phase, exIdx, setIdx]);

  // La voz se descarga aquí, solo con las frases de esta rutina y si está activada.
  useEffect(() => {
    if (sound !== 'voice' || exercises.length === 0) return;
    void prefetchClips([
      '3',
      '2',
      '1',
      '¡Vamos!',
      ...(exercises.some((s) => !s.block && isTimedStep(s)) ? ['5', '4'] : []),
      'Rutina terminada. Buen trabajo.',
      ...(exercises.some((s) => sidesOf(s)) ? [CHANGE_SIDE] : []),
      ...exercises
        .filter((s) => s.block !== 'intervalo')
        .flatMap((s) => [
          ...(isTimedStep(s) ? [`Empieza, ${s.reps} segundos`] : []),
          ...(tempo !== 'off' && !isTimedStep(s) ? rhythmPhrases(s.reps) : []),
          ...(tempo !== 'off' && moveVoice !== 'off' && !isTimedStep(s)
            ? cuesOf(s.exercise_id).map((c) => c.word)
            : []),
          `Descansa ${s.rest_s > 0 ? s.rest_s : 60} segundos.`,
          ...(s.superset_next ? ['Descansa 15 segundos.'] : []),
          `Sigue ${s.name}.`,
        ]),
      // Al final: con poca señal, primero las instrucciones.
      ...(motivates ? MOTIVATION_PHRASES : []),
    ]);
  }, [exercises, sound, tempo, moveVoice, motivates]);

  useEffect(() => {
    if (exercises.length > 0) void prefetchVideos(exercises.map((s) => s.exercise_id));
  }, [exercises]);

  /** Músculos de cada ejercicio, para saber cuáles se pueden alternar. */
  const [muscles, setMuscles] = useState<Map<string, string[]>>(new Map());
  useEffect(() => {
    let active = true;
    const ids = [...new Set(exercises.filter((s) => !s.block).map((s) => s.exercise_id))];
    if (ids.length > 1) {
      void localDb.exercises
        .bulkGet(ids)
        .then((rows) => {
          if (active)
            setMuscles(
              new Map(
                rows.flatMap((e) =>
                  e && Array.isArray(e.muscle_groups) ? [[String(e.id), e.muscle_groups.map(String)] as const] : [],
                ),
              ),
            );
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [exercises]);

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
  /** Meta en segundos. Lo que el reloj tiene por encima es el tiempo para colocarse. */
  const timedGoalRef = useRef(0);
  timedGoalRef.current = timed && ex && !ex.block ? Math.max(1, Number(repsInput) || ex.reps) : Infinity;
  const preparingRef = useRef(false);
  /** Lado en curso y lo que hay que saber para avisar el cambio, al día para el temporizador. */
  const sideRef = useRef<{ side: 1 | 2; sides: Sides; total: number }>({ side: 1, sides: null, total: 0 });
  sideRef.current = { side: timedSide, sides, total: ex?.block ? ex.reps : timedGoalRef.current };
  /** Ya se avisó la mitad de este ejercicio. */
  const halfCuedRef = useRef(false);
  const secondSideRef = useRef<(endedAtMs: number, held: number) => void>(() => undefined);
  const startCueRef = useRef<(seconds: number) => void>(() => undefined);
  const restSpokenRef = useRef<number | null>(null);
  const restCompletedRef = useRef(false);
  /** Android avisará el fin del descanso con la app oculta: la web calla y espera a que la persona vuelva. */
  const nativeRestRef = useRef(false);
  /** Android avisará el final de la carrera: al terminar oculta, el aviso no se quita hasta volver. */
  const nativeRunRef = useRef<number | null>(null);
  const [askRestAlert, setAskRestAlert] = useState(false);
  const clearedSessionRef = useRef(false);
  /** Dos toques seguidos llegan antes de que el botón se vea apagado. */
  const saving = useRef(false);

  function getCurrentElapsedMs(now = Date.now()): number {
    if (paused || phase === 'summary' || startedAtMs == null) return elapsedBaseMs;
    return elapsedBaseMs + Math.max(0, now - startedAtMs);
  }

  function resetSide() {
    setTimedSide(1);
    setFirstSide(null);
    halfCuedRef.current = false;
  }

  /** Falta el otro lado: la misma meta otra vez, contada desde que terminó el primero. */
  function toSecondSide(endedAtMs: number, held: number) {
    const goal = timedGoalRef.current;
    timedSpokenRef.current = null;
    preparingRef.current = false;
    setFirstSide(held);
    setTimedSide(2);
    secondSideAtRef.current = Date.now();
    setTimedEndAtMs(endedAtMs + (PREP_S + goal) * 1000);
    setTimedLeft(PREP_S + goal);
    setTimedRunning(true);
    if (Date.now() - endedAtMs < 1000) sideCue(sound, audioProfile);
    setAnnouncement('Cambia de lado.');
  }
  secondSideRef.current = toSecondSide;
  const secondSideAtRef = useRef(0);

  function loadInputsFor(targetEx: PlayerStep, history: LoggedEntry[]) {
    const prev = targetEx.block ? undefined : [...history].reverse().find((l) => isSameStep(l, targetEx));
    // Las repeticiones no se heredan: el conteo va a la meta y lo que se anota debe coincidir con él.
    const nextReps = String(targetEx.reps);
    setRepsInput(nextReps);
    setEditing(false);
    setWeightInput(
      prev
        ? (prev.next_weight ?? kgTextToInput(prev.weight_kg))
        : targetEx.weight_kg != null
          ? plannedWeight({ ...targetEx, weight_kg: targetEx.weight_kg })
          : (startingWeight(targetEx)?.input ?? ''),
    );
    setNextWeight(null);
    setRampDone([]);
    setTypingWeight(false);
    setTimedRunning(false);
    setTimedEndAtMs(null);
    timedSpokenRef.current = null;
    timedCompletedRef.current = false;
    resetSide();
    setTimedLeft(Math.max(1, Number(nextReps) || targetEx.reps));
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      const stored = (await localDb.meta.get('workout_draft'))?.value as Draft | undefined;
      const pool = stored?.workout?.kind === 'swim' && Boolean(stored.workout.swim_blocks?.length);
      const wantsResume = new URLSearchParams(location.search).has('continuar');
      const resume = pool && !wantsResume ? null : await readActive();
      const d = resume?.draft ?? stored;
      if (!active) return;
      if (pool && !resume) setSwimDraft(stored!);
      if (d && isGuided(d.workout)) {
        setDraft(d);
        clearedSessionRef.current = false;
        const now = Date.now();
        const old = resume ? null : readPersistedState(sessionKeyFor(d));
        const found = resume?.state ?? old;
        const saved = found && freezeState(found, resume?.savedAtMs ?? now, now);
        const steps = playerSteps(d.workout);
        const maxIdx = steps.length - 1;
        if (saved && saved.exIdx >= 0 && saved.exIdx <= maxIdx) {
          const baseMs = typeof saved.elapsedBaseMs === 'number' ? saved.elapsedBaseMs : 0;
          const startMs = saved.startedAtMs ?? null;
          const totalMs = baseMs;
          setPhase(saved.phase);
          setExIdx(saved.exIdx);
          setSetIdx(saved.setIdx);
          setPaused(Boolean(saved.paused));
          setStartedAtMs(startMs);
          setSessionStartedAtMs(
            typeof saved.sessionStartedAtMs === 'number'
              ? saved.sessionStartedAtMs
              : totalMs > 0
                ? now - totalMs
                : null,
          );
          setElapsedBaseMs(baseMs);
          setElapsedSec(Math.floor(totalMs / 1000));
          setLogged(saved.logged);
          setRepsInput(saved.repsInput ?? '');
          setWeightInput(saved.weightInput ?? '');
          setNextWeight(saved.nextWeight ?? null);
          setRampDone(saved.rampDone ?? []);
          hr.setStats(saved.hr ?? NO_STATS);
          setTimedRunning(Boolean(saved.timedRunning));
          setTimedSide(saved.timedSide ?? 1);
          setFirstSide(saved.firstSide ?? null);
          setTimedEndAtMs(saved.timedEndAtMs ?? null);
          setTimedLeft(saved.timedLeft ?? 0);
          setRestTotal(saved.restTotal ?? 60);
          setRestEndAtMs(saved.restEndAtMs ?? null);
          setRestLeft(saved.restLeft ?? 0);
          setSummaryFrom(
            saved.summaryFrom ??
              (saved.logged.filter((l) => isSameStep(l, steps[saved.exIdx]!)).length > saved.setIdx ? 'rest' : 'work'),
          );
          setAwayLeg(awayLegOf(d, found!, resume?.savedAtMs ?? now));
          setCaught(saved.caught ?? null);
          setDurationMin(saved.durationMin ?? '');
          setRpe(saved.rpe ?? nearestEffort(d.workout.target_rpe));
          // La versión anterior dejaba aquí el nombre de la rutina; ahora tiene su propio campo.
          setNotes(saved.notes === d.workout.title ? '' : (saved.notes ?? ''));
        } else {
          setStartedAtMs(Date.now());
          setElapsedBaseMs(0);
          setElapsedSec(0);
          setRpe(nearestEffort(d.workout.target_rpe));
          loadInputsFor(steps[0], []);
          setFresh(true);
        }
      }
      setLoaded(true);
    })();
    return () => {
      active = false;
      stopSpeech();
    };
  }, []);

  // El avance se guarda en el teléfono: sobrevive a recargas y a que Android cierre la app.
  const persistRef = useRef<() => void>(() => {});
  persistRef.current = () => {
    if (!loaded || !draft || clearedSessionRef.current) return;
    void writeActive({
      draft,
      savedAtMs: Date.now(),
      state: {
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
        nextWeight,
        rampDone,
        hr: hr.stats,
        timedRunning,
        timedSide,
        firstSide,
        timedLeft,
        timedEndAtMs,
        restLeft,
        restTotal,
        restEndAtMs,
        durationMin,
        rpe,
        notes,
        summaryFrom,
        awayLeg,
        caught,
      },
    }).catch(() => undefined);
  };
  useEffect(
    () => persistRef.current(),
    [
      loaded,
      draft,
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
      nextWeight,
      rampDone,
      hr.stats,
      timedRunning,
      timedSide,
      firstSide,
      timedLeft,
      timedEndAtMs,
      restLeft,
      restTotal,
      restEndAtMs,
      durationMin,
      rpe,
      notes,
      summaryFrom,
      awayLeg,
      caught,
      // En una serie larga no cambia nada más: sin esto se perdería su tiempo.
      Math.floor(elapsedSec / 10),
    ],
  );
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') persistRef.current();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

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
        const wl = (
          navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
        ).wakeLock;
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
    // Propio de este temporizador: al despertar llegan dos pulsos seguidos y el segundo cerraría el tramo que apenas empieza.
    let done = false;
    const tick = () => {
      if (done || timedCompletedRef.current) return;
      const left = Math.max(0, Math.ceil((timedEndAtMs - Date.now()) / 1000));
      setTimedLeft(left);
      const goal = timedGoalRef.current;
      if (left > goal) {
        preparingRef.current = true;
        if (timedSpokenRef.current !== left) {
          timedSpokenRef.current = left;
          // Al cambiar de lado, el 5 y el 4 pisarían «Cambia de lado».
          if (sideRef.current.side === 1 || left - goal <= 3) countInCue(left - goal, sound, audioProfile);
        }
        return;
      }
      if (preparingRef.current) {
        preparingRef.current = false;
        // Al volver de segundo plano la serie ya va en marcha: el aviso de salida llegaría tarde.
        if (left >= goal - 1) startCueRef.current(goal);
      }
      const effortAt = effortSecond(goal);
      if (effortAt != null && goal - left === effortAt) void motivator.say('esfuerzo');
      const { side, sides: how, total } = sideRef.current;
      const halfLeft = halfLeftOf(total);
      if (how === 'half' && halfLeft != null && !halfCuedRef.current && left <= halfLeft) {
        halfCuedRef.current = true;
        // Si la app despertó más tarde, el aviso ya no sirve.
        if (Date.now() - (timedEndAtMs - halfLeft * 1000) < 1000) {
          sideCue(sound, audioProfile);
          setAnnouncement('Cambia de lado.');
        }
      }
      if (left > 0 && left <= 3 && timedSpokenRef.current !== left) {
        timedSpokenRef.current = left;
        playTick(sound, audioProfile);
        speakEs(String(left), sound, audioProfile);
      } else if (left <= 0 && how === 'after' && side === 1) {
        done = true;
        secondSideRef.current(timedEndAtMs, goal);
      } else if (left <= 0) {
        done = true;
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
      if (nativeRestRef.current && document.visibilityState === 'hidden') {
        restSpokenRef.current = null;
        return;
      }
      if (restAllows({ totalS: restTotal, leftS: left })) void motivator.say('descanso');
      if (left > 0 && left <= 3 && restSpokenRef.current !== left) {
        restSpokenRef.current = left;
        playTick(sound, audioProfile);
        speakEs(String(left), sound, audioProfile);
      } else if (left <= 0 && !editingRef.current) {
        restCompletedRef.current = true;
        setRestEndAtMs(null);
        // Al volver con el descanso ya vencido, el aviso lo dio la notificación.
        if (!nativeRestRef.current || Date.now() - restEndAtMs < 1000) {
          playGo(sound, audioProfile);
          vibrate(REST_END);
          speakEs('¡Vamos!', sound, audioProfile);
        }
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
    void clearActive().catch(() => undefined);
  }

  function togglePause() {
    const now = Date.now();
    // El tramo ya venció: primero se pone al día, o quedaría en pausa con cero segundos.
    if (legDue(now)) {
      applyLegs(timedEndAtMs!, now, { pause: true });
      return;
    }
    // «Seguir» también contesta si siguió corriendo con la app cerrada: no.
    setAwayLeg(null);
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

  const nextStepFor = (curEx: number, curSet: number): Pos | null =>
    nextPos(exercises, { exIdx: curEx, setIdx: curSet });
  const warmups = () => draft?.workout.warmup_block?.exercises.length ?? 0;

  function putDraft(changed: Draft) {
    setDraft(changed);
    void localDb.meta.put({ key: 'workout_draft', value: changed }).catch(() => undefined);
  }

  function enterSummary(
    from: 'work' | 'rest' = phase === 'rest' ? 'rest' : 'work',
    totalMs = getCurrentElapsedMs(),
    whole = true,
  ) {
    completed.current = whole;
    setSummaryFrom(from);
    setConfirmExit(false);
    const finalMs = totalMs;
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

  /** Segundos ya hechos del tramo o intervalo en curso; 0 en series normales. */
  const blockSec = () => (phase === 'work' && ex?.block ? timedDoneSec(ex) : 0);

  /** Terminar antes: el tramo cortado cuenta por lo que se hizo. */
  function finishEarly() {
    setAwayLeg(null);
    setCaught(null);
    const sec = blockSec();
    if (ex && sec > 0) {
      setLogged([...logged, blockEntry(ex, setIdx, sec)]);
      setRestLeft(0);
    }
    enterSummary(sec > 0 ? 'rest' : undefined, undefined, false);
  }

  /** Del resumen a donde se estaba, en pausa. Con la última serie ya registrada, a su descanso: así no se repite. */
  function backToRoutine() {
    stopSpeech();
    setError('');
    setConfirmExit(false);
    setPhase(summaryFrom);
    setPaused(true);
    setStartedAtMs(null);
    setEntry('idle');
    setAnnouncement('De vuelta en la rutina, en pausa.');
  }

  /** «Corre suave, 1 minuto 30 segundos». */
  function announceLeg(step: PlayerStep, seconds: number) {
    const m = Math.floor(seconds / 60),
      s = seconds % 60;
    const span = [m ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : '', s ? `${s} segundos` : '']
      .filter(Boolean)
      .join(' ');
    setAnnouncement(`${step.name}, ${span}.`);
    speakEs(`${step.name}, ${span}`, sound, audioProfile);
  }

  function startTimedExercise() {
    if (!ex || !timed) return;
    setAwayLeg(null);
    const target = Math.max(1, Number(repsInput) || ex.reps);
    const seconds = timedLeft <= 0 || !paused ? target : Math.min(timedLeft, target);
    // Una plancha a medias sigue de inmediato; desde cero hay tiempo para colocarse.
    const prep = !ex.block && seconds === target ? PREP_S : 0;
    const now = Date.now();
    setTimedLeft(seconds + prep);
    setTimedEndAtMs(now + (seconds + prep) * 1000);
    preparingRef.current = false;
    timedSpokenRef.current = prep ? seconds + prep : null;
    timedCompletedRef.current = false;
    if (paused || startedAtMs == null) setStartedAtMs(now);
    setPaused(false);
    setTimedRunning(true);
    if (prep) {
      // Dentro del toque: así el navegador deja sonar lo que sigue.
      countInCue(prep, sound, audioProfile);
      setAnnouncement(`Colócate. ${ex.name} empieza en ${prep} segundos.`);
      return;
    }
    startCue(seconds);
  }

  function startCue(seconds: number) {
    if (!ex) return;
    playGo(sound, audioProfile);
    if (ex.block === 'intervalo') {
      announceLeg(ex, seconds);
      return;
    }
    setAnnouncement(`Empieza ${ex.name}, ${seconds} segundos.`);
    speakEs(`Empieza, ${seconds} segundos`, sound, audioProfile);
  }

  startCueRef.current = startCue;

  /** Segundos que faltan para que empiece a contar; 0 si ya cuenta. */
  function prepSec(): number {
    if (!timedRunning || !ex || ex.block) return 0;
    const left = timedEndAtMs != null ? Math.ceil((timedEndAtMs - Date.now()) / 1000) : timedLeft;
    return Math.max(0, left - timedGoalRef.current);
  }

  function skipPrep() {
    const goal = timedGoalRef.current;
    stopSpeech();
    preparingRef.current = false;
    timedSpokenRef.current = null;
    setTimedLeft(goal);
    setTimedEndAtMs(Date.now() + goal * 1000);
    unpause();
    startCue(goal);
    doneBtn.current?.focus({ preventScroll: true });
  }

  /** Segundos hechos del paso cronometrado actual (0 si no ha empezado). */
  function timedDoneSec(step: PlayerStep): number {
    const left =
      timedRunning && timedEndAtMs != null ? Math.max(0, Math.ceil((timedEndAtMs - Date.now()) / 1000)) : timedLeft;
    return Math.max(0, step.reps - left);
  }

  /** Segundos aguantados en una plancha. Sin haber usado el cronómetro, lo que diga el campo. */
  function heldSec(): number {
    const goal = Math.max(1, Number(repsInput) || ex!.reps);
    const left =
      timedRunning && timedEndAtMs != null ? Math.max(0, Math.ceil((timedEndAtMs - Date.now()) / 1000)) : timedLeft;
    // En marcha siempre es lo aguantado: un toque justo al empezar no vale la meta completa.
    // Un segundo lado que no llegó a empezar no se da por completo.
    const held = timedRunning ? Math.max(1, goal - left) : left < goal ? goal - left : timedSide === 2 ? 0 : goal;
    return timedSide === 2 && firstSide != null ? Math.max(1, Math.round((firstSide + held) / 2)) : held;
  }

  /** Saltar o volver atrás quita la pausa: si no, la serie nueva se queda quieta. */
  function unpause() {
    if (paused || startedAtMs == null) setStartedAtMs(Date.now());
    setPaused(false);
  }

  /** ¿Hay un tramo de carrera en marcha cuyo tiempo ya pasó? */
  const legDue = (now: number) =>
    phase === 'work' &&
    !paused &&
    timedRunning &&
    ex?.block === 'intervalo' &&
    timedEndAtMs != null &&
    timedEndAtMs <= now;

  /**
   * Cierra los tramos vencidos y sigue en el que toca por hora: con la app dormida la carrera no se detuvo.
   * `base` es el tiempo de sesión en `now`; `before`, lo registrado antes del tramo en curso;
   * `left`, los segundos que le faltaban la última vez que la app estuvo despierta.
   */
  function applyLegs(
    endAtMs: number,
    now: number,
    { base = getCurrentElapsedMs(now), before = logged, left: leftBefore = timedLeft, pause = false } = {},
  ) {
    const r = catchUpLegs(exercises, exIdx, endAtMs, now);
    const elapsedAt = (t: number) => Math.max(0, base - (now - t));
    const all = [...before, ...r.entries];
    const unseen = document.visibilityState === 'hidden';
    setAwayLeg(null);
    setLogged(all);
    // Un cambio a tiempo no se avisa. Tarde, sí: nadie sabe si la persona lo corrió.
    const late = r.entries.length > 1 || (r.entries.length === 1 && now - endAtMs > LATE_LEG_MS);
    // Varias siestas sin que nadie mire son un solo aviso.
    if (caught?.unseen && caught.at === before.length && (late || unseen))
      setCaught({ ...caught, legs: caught.legs + r.entries.length, at: all.length, unseen });
    else if (late) {
      const had = Math.min(exercises[exIdx]!.reps, Math.max(1, leftBefore));
      setCaught({
        legs: r.entries.length,
        at: all.length,
        logged: before,
        exIdx,
        left: had,
        elapsedMs: elapsedAt(endAtMs - had * 1000),
        unseen,
      });
    } else setCaught(null);
    setExIdx(r.exIdx);
    setSetIdx(0);
    const step = exercises[r.exIdx]!;
    loadInputsFor(step, []);
    if (r.endAtMs == null) {
      setRestLeft(0);
      enterSummary('rest', elapsedAt(r.finishedAtMs));
      return;
    }
    const left = Math.ceil((r.endAtMs - now) / 1000);
    setTimedLeft(left);
    setTimedEndAtMs(pause ? null : r.endAtMs);
    setTimedRunning(true);
    setElapsedBaseMs(elapsedAt(now));
    setStartedAtMs(pause ? null : now);
    setPaused(pause);
    setPhase('work');
    if (!pause) announceLeg(step, left);
  }

  function undoCaught() {
    if (!caught) return;
    stopSpeech();
    setCaught(null);
    setLogged(caught.logged);
    setExIdx(caught.exIdx);
    setSetIdx(0);
    loadInputsFor(exercises[caught.exIdx]!, []);
    setTimedLeft(caught.left);
    setElapsedBaseMs(caught.elapsedMs);
    setElapsedSec(Math.floor(caught.elapsedMs / 1000));
    setStartedAtMs(null);
    setPaused(true);
    setConfirmExit(false);
    setPhase('work');
    setAnnouncement('De vuelta en la carrera, en pausa.');
  }

  /** «Sí, seguí corriendo»: el rato con la app cerrada también fue carrera. */
  function resumeAway() {
    if (!awayLeg) return;
    const now = Date.now();
    // Desde el resumen, lo que se alcanzó a hacer de ese tramo ya está registrado: se cambia por el tramo completo.
    const before = phase !== 'work' && summaryFrom === 'rest' ? logged.slice(0, -1) : logged;
    applyLegs(awayLeg.endAtMs, now, {
      base: elapsedBaseMs + Math.max(0, now - awayLeg.savedAtMs),
      before,
      left: Math.ceil((awayLeg.endAtMs - awayLeg.savedAtMs) / 1000),
    });
  }

  function completeCurrentSet() {
    if (!ex) return;
    if (legDue(Date.now())) {
      applyLegs(timedEndAtMs!, Date.now());
      return;
    }
    setAwayLeg(null);
    setCaught(null);
    if (prepSec() > 0) {
      skipPrep();
      return;
    }
    // «Empezar ya» se vuelve «Terminé la serie» en el mismo lugar: un toque tardío o doble no cierra la plancha recién empezada.
    if (timed && !ex.block && timedEndAtMs != null && Date.now() < timedEndAtMs - timedGoalRef.current * 1000 + 1000)
      return;
    if (sides === 'after' && timedSide === 1 && timedRunning) {
      // Terminó este lado antes de tiempo: todavía falta el otro.
      const held = heldSec();
      unpause();
      toSecondSide(Date.now(), held);
      return;
    }
    const now = Date.now();
    const doneSec = ex.block ? timedDoneSec(ex) : 0;
    if (ex.block && doneSec === 0) {
      // Saltado sin empezar: no hay nada que registrar ni de qué descansar.
      goToNextAfterRest(false);
      return;
    }
    const entry: LoggedEntry = ex.block
      ? blockEntry(ex, setIdx, doneSec)
      : {
          exercise_id: ex.exercise_id,
          name: ex.name,
          // Un 0 o un 8.5 los rechazaría el servidor después: vale lo recetado, y se corrige en el descanso.
          reps: timed ? String(heldSec()) : validReps(Number(repsInput)) ? repsInput.trim() : String(ex.reps),
          weight_kg: inputToKgText(weightInput.trim()),
          // El esfuerzo se pregunta en el descanso.
          rir: '',
          ...((a) => (a == null ? {} : { slot: exIdx - a, round: setIdx }))(pairAt(exercises, exIdx)),
        };
    const nextLogged = [...logged, entry];
    setLogged(nextLogged);
    setTimedRunning(false);
    setTimedEndAtMs(null);

    const next = nextStepFor(exIdx, setIdx);
    if (!next) {
      setRestLeft(0);
      enterSummary('rest');
      return;
    }

    const nextEx = exercises[next.exIdx];
    if (ex.block === 'intervalo') {
      // Los tramos van seguidos: sin pantalla de descanso.
      goToNextAfterRest();
      announceLeg(nextEx, nextEx.reps);
      return;
    }
    const restSec = restAfter(exercises, { exIdx, setIdx });
    setRestTotal(restSec);
    setRestLeft(restSec);
    setRestEndAtMs(now + restSec * 1000);
    restSpokenRef.current = null;
    restCompletedRef.current = false;
    if (paused || startedAtMs == null) setStartedAtMs(now);
    setPaused(false);
    setPhase('rest');
    vibrate(REST_START);
    setAnnouncement(`Descanso de ${restSec} segundos. Sigue ${nextEx.name}.`);
    speakEs(`Descansa ${restSec} segundos. Sigue ${nextEx.name}.`, sound, audioProfile);
  }
  completeRef.current = completeCurrentSet;

  /** `counted`: el descanso ya dio el 3-2-1. `late`: terminó hace rato y la persona quizá vuelve a marcar la serie. */
  function goToNextAfterRest(autoStart = true, counted = false, late = false) {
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
    // El peso elegido va con su serie: en una superserie la siguiente del mismo ejercicio no es la que toca ahora.
    const keep = nextWeight != null && !ex?.block && setIdx + 1 < (ex?.sets ?? 0);
    const history = keep
      ? logged.map((l, i) => (i === logged.length - 1 ? { ...l, next_weight: nextWeight } : l))
      : logged;
    if (keep) setLogged(history);
    loadInputsFor(nextEx, history);
    // Ejercicio nuevo: hay que cambiar de lugar o de peso, así que espera a la persona.
    setEntry(next.setIdx === 0 || late || document.visibilityState === 'hidden' ? 'idle' : counted ? 'run' : 'count');
    if (nextEx.block && autoStart) {
      setTimedEndAtMs(Date.now() + nextEx.reps * 1000);
      setTimedRunning(true);
    }
    if (paused || startedAtMs == null) setStartedAtMs(Date.now());
    setPaused(false);
    setPhase('work');
    setAnnouncement(`${stepLabel(exercises, next.exIdx, next.setIdx)}: ${nextEx.name}.`);
  }
  // Si el descanso terminó en segundo plano, un 3-2-1 al volver taparía la pantalla de quien ya hizo la serie.
  advanceRestRef.current = () =>
    goToNextAfterRest(true, restSpokenRef.current === 1, restEndAtMs != null && Date.now() - restEndAtMs > 1000);

  function skipExercise() {
    stopSpeech();
    if (exIdx + 1 < exercises.length) unpause();
    setEntry('idle');
    setTimedRunning(false);
    setTimedEndAtMs(null);
    setRestEndAtMs(null);
    if (draft && ex && pairAt(exercises, exIdx) != null) {
      const { workout, to } = skipInPair(draft.workout, exIdx, warmups(), setIdx);
      putDraft({ ...draft, workout, skipped_sets: (draft.skipped_sets ?? 0) + ex.sets - setIdx });
      if (!to) {
        // El ejercicio saltado pudo salir de la rutina: se queda en la última serie hecha.
        const steps = playerSteps(workout),
          last = logged[logged.length - 1];
        const at = last ? steps.map((s) => isSameStep(last, s)).lastIndexOf(true) : -1;
        setExIdx(at >= 0 ? at : steps.length - 1);
        setSetIdx(at >= 0 ? (last!.round ?? 0) : 0);
        setRestLeft(0);
        enterSummary(at >= 0 ? 'rest' : 'work');
        return;
      }
      unpause();
      setExIdx(to.exIdx);
      setSetIdx(to.setIdx);
      loadInputsFor(playerSteps(workout)[to.exIdx]!, logged);
      setPhase('work');
      return;
    }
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
    // Lo aguantado no es la meta: una plancha cortada por error se repite completa.
    const reps = isTimedStep(step) ? String(step.reps) : last.reps;
    setRepsInput(reps);
    setWeightInput(kgTextToInput(last.weight_kg));
    setNextWeight(null);
    resetSide();
    setTimedLeft(Math.max(1, Number(reps) || step.reps));
  }

  /** En el descanso se cambia lo que sigue; en la serie, lo que se está haciendo (y se pausa mientras se elige). */
  function openSwap() {
    const at = phase === 'rest' ? nextStepFor(exIdx, setIdx) : { exIdx, setIdx };
    if (!at) return;
    const pause = phase === 'work' && !paused;
    if (pause) togglePause();
    setSwapAt({ exIdx: at.exIdx, done: at.setIdx, paused: pause });
  }

  function closeSwap() {
    if (swapAt?.paused && paused) togglePause();
    setSwapAt(null);
  }

  function pickSwap(next: SuggestedGymExercise) {
    if (!draft || !swapAt) return;
    const paired = pairAt(exercises, swapAt.exIdx) != null;
    const idx = swapAt.exIdx - warmups();
    // En una superserie ocupa el mismo lugar: partirlo en dos rompería la alternancia.
    const changed: Draft = {
      ...draft,
      workout: paired ? replaceExercise(draft.workout, idx, next) : swapExercise(draft.workout, idx, swapAt.done, next),
    };
    putDraft(changed);
    setNextWeight(null);
    if (phase === 'work') {
      stopSpeech();
      const at = swapAt.exIdx + (swapAt.done > 0 && !paired ? 1 : 0);
      setExIdx(at);
      setSetIdx(paired ? swapAt.done : 0);
      setEntry('idle');
      loadInputsFor(playerSteps(changed.workout)[at]!, logged);
    }
    // Sin togglePause: reanudaría el cronómetro del ejercicio anterior.
    if (swapAt.paused) unpause();
    setSwapAt(null);
    setAnnouncement(`Cambiado por ${next.name}.`);
  }

  /** Del resumen a lo que se acaba de agregar. Usa los pasos nuevos: `exercises` todavía es el de antes. */
  function continueWith(workout: SuggestedWorkout) {
    const steps = playerSteps(workout);
    const to = nextPos(steps, { exIdx, setIdx });
    if (!to) return;
    stopSpeech();
    setConfirmExit(false);
    setError('');
    setExIdx(to.exIdx);
    setSetIdx(to.setIdx);
    loadInputsFor(steps[to.exIdx]!, logged);
    setEntry('idle');
    unpause();
    setPhase('work');
  }

  /** Se lee en voz del lector y se ve bajo los botones, hasta la siguiente serie. */
  const tellAdded = (msg: string) => {
    setAnnouncement(msg);
    setAddedMsg({ msg, at: logged.length });
  };

  const plusAdded = (d: Draft, list: [string, number][]) =>
    list.reduce((m, [id, k]) => ({ ...m, [id]: (m[id] ?? 0) + k }), { ...d.added });

  function addOneSet() {
    if (!draft || !ex || ex.block) return;
    const { workout, added } = addSet(draft.workout, exIdx - warmups());
    putDraft({
      ...draft,
      workout,
      added: plusAdded(
        draft,
        added.map((e) => [e.exercise_id, 1]),
      ),
    });
    if (phase === 'summary') continueWith(workout);
    tellAdded(added.length > 1 ? 'Agregaste una vuelta.' : `Agregaste una serie de ${added[0]?.name ?? ex.name}.`);
  }

  function openAdd() {
    const pause = phase === 'rest' && !paused;
    if (pause) togglePause();
    setAdding({ paused: pause });
  }

  function closeAdd() {
    if (adding?.paused && paused) togglePause();
    setAdding(null);
  }

  async function addExercise(id: string) {
    if (!draft || addingRef.current) return;
    addingRef.current = true;
    try {
      const next = await buildExercise(id, draft.workout.activity === 'casa' ? 'casa' : 'gimnasio');
      const workout = appendExercise(draft.workout, next);
      putDraft({ ...draft, workout, added: plusAdded(draft, [[next.exercise_id, next.sets]]) });
      closeAdd();
      if (phase === 'summary') continueWith(workout);
      tellAdded(`${next.name} quedó al final de tu rutina.`);
    } catch {
      closeAdd();
      tellAdded('No se pudo agregar el ejercicio. Intenta de nuevo.');
    } finally {
      addingRef.current = false;
    }
  }

  /** Lo que se hizo hoy, como rutina propia. No termina ni guarda el entreno. */
  async function keepAsRoutine() {
    if (!draft || routineSaved.current) return;
    routineSaved.current = true;
    try {
      await saveRoutine(
        { name: draft.workout.title, exercises: routineFromLogged(draft.workout, logged) },
        { rename: true },
      );
      setRoutineMsg('Guardada en Mis rutinas.');
    } catch (e) {
      routineSaved.current = false;
      setRoutineMsg(e instanceof Error && e.message ? e.message : 'No se pudo guardar la rutina.');
    }
  }

  function goBackStep() {
    stopSpeech();
    setAwayLeg(null);
    setCaught(null);
    unpause();
    setEntry('idle');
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
      if (last && ex && isSameStep(last, ex)) restoreInputs(last, ex);
      return;
    }
    // En una superserie lo anterior es la última serie hecha, sea de uno o del otro.
    const here = pairAt(exercises, exIdx);
    const opens = here === exIdx && setIdx === 0;
    const pair = here != null && !opens ? here : setIdx === 0 && exIdx > 0 ? pairAt(exercises, exIdx - 1) : null;
    const prevDone = logged[logged.length - 1];
    if (pair != null && prevDone?.slot != null) {
      const step = exercises[pair + prevDone.slot]!;
      const nextLogged = logged.slice(0, -1);
      setLogged(nextLogged);
      setExIdx(pair + prevDone.slot);
      setSetIdx(prevDone.round ?? 0);
      loadInputsFor(step, nextLogged);
      if (isSameStep(prevDone, step)) restoreInputs(prevDone, step);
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

  function chooseMoveVoice(next: MoveVoice) {
    setMoveVoice(next);
    saveMoveVoice(next);
  }

  function chooseTempo(next: Tempo) {
    setTempo(next);
    saveTempo(next);
  }

  /** Cambia el registro de la serie que se acaba de hacer. */
  function patchLast(change: Partial<LoggedEntry>) {
    setLogged((list) => (list.length ? [...list.slice(0, -1), { ...list[list.length - 1]!, ...change }] : list));
  }

  function chooseSound(next: SoundMode) {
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

  /** Aparte del sonido: en silencio también puede avisar. */
  function toggleVibrate() {
    const next = !vibrates;
    setVibrates(next);
    saveVibrate(next);
    if (next) vibrate(REST_START);
  }

  function toggleAudioProfile() {
    const next: AudioProfile = audioProfile === 'pool' ? 'standard' : 'pool';
    setAudioProfile(next);
    saveAudioProfile(next);
    if (sound !== 'mute') playTick(sound, next);
  }

  /** Con menos del 70 % hecho, el entreno se guarda pero la sesión del programa sigue pendiente. */
  const programDone = draft?.workout.interval_steps
    ? // Por tiempo: un tramo cortado a los pocos segundos no cuenta como entero.
      logged.reduce((a, l) => a + (l.duration_s ?? 0), 0) >= 0.7 * exercises.reduce((a, s) => a + s.reps, 0)
    : draft != null && sessionDone(draft, logged);

  // Después de «Rutina terminada. Buen trabajo.», y solo si se hizo casi toda.
  useEffect(() => {
    if (phase !== 'summary' || !completed.current || !programDone) return;
    completed.current = false;
    return whenQuiet(() => void motivator.say('cierre'), 300, 8000);
  }, [phase]);

  async function saveWorkout(e: Event) {
    e.preventDefault();
    if (!draft || saving.current) return;
    setError('');
    const dur = Number(durationMin);
    const durError = durationError(dur);
    if (durError) {
      setError(durError);
      return;
    }
    if (rpe == null) {
      setError('Elige qué tan duro fue.');
      return;
    }
    saving.current = true;
    setBusy(true);
    // Desde aquí no se reescribe el avance: revivirla tras guardarla duplicaría el entreno.
    clearedSessionRef.current = true;
    let committed = false;
    try {
      const run = draft.workout.activity === 'carrera';
      const id =
        draft.program && programDone
          ? programWorkoutId(draft.program.planId, draft.program.session, newId().slice(-8))
          : newId();
      const workoutDate = draft.date ?? queryDate() ?? todayLocal();
      // Una sola transacción: si algo falla no queda un entreno a medias ni se duplica al reintentar.
      await localDb.transaction(
        'rw',
        [localDb.table('workout'), localDb.table('gym_set'), localDb.outbox, localDb.meta],
        async () => {
          await save('workout', {
            id,
            local_date: workoutDate,
            // Solo con hora real si la sesión es de hoy: permite fusionarla con el entreno del reloj.
            started_at:
              workoutDate === todayLocal() && sessionStartedAtMs != null
                ? new Date(sessionStartedAtMs).toISOString()
                : null,
            kind: run ? 'other' : 'gym',
            activity: run ? 'carrera' : draft.workout.activity === 'casa' ? 'casa' : 'fuerza',
            stroke: null,
            duration_min: dur,
            moving_min: null,
            distance_m: null,
            avg_hr: null,
            ...sessionHr(hr.stats, elapsedSec),
            swolf: null,
            kcal_device: null,
            rpe,
            title: draft.workout.title.slice(0, 120) || null,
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
              ...(s.block
                ? { block: s.block, duration_s: s.duration_s, ...(s.rounds ? { rounds: s.rounds } : {}) }
                : {}),
            });
          }
          await localDb.meta.delete('workout_draft');
          await localDb.meta.delete(ACTIVE_KEY);
        },
      );
      committed = true;
      if (workoutDate === todayLocal() && sessionStartedAtMs != null)
        scheduleWatchMerge(getUserTz(), sessionStartedAtMs);
      clearSession();
      void syncNow().catch(() => undefined);
      setCelebration('workout');
      onDone();
    } catch {
      clearedSessionRef.current = committed;
      saving.current = committed;
      setError('No se pudo guardar el entreno. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    stopSpeech();
    clearSession();
    onDone();
  }

  /** La pregunta de salir pausó el cronómetro: al quedarse, sigue. */
  const exitPausedRef = useRef(false);
  function stay() {
    setConfirmExit(false);
    if (exitPausedRef.current && paused) togglePause();
    exitPausedRef.current = false;
  }

  function requestExit() {
    if (busy) return;
    if (phase === 'summary') backToRoutine();
    else if (logged.length === 0 && blockSec() === 0) discard();
    else {
      // La cuenta para colocarse, también la del segundo lado, tapa toda la pantalla: espera mientras se decide.
      exitPausedRef.current = !paused && (prepSec() > 0 || (sides === 'after' && timedSide === 1 && timedRunning));
      if (exitPausedRef.current) togglePause();
      setConfirmExit(true);
    }
  }

  // El resumen solo adorna: si algo falla al leer el historial, la rutina se guarda igual.
  useEffect(() => {
    if (phase !== 'summary' || !draft) return;
    let active = true;
    loadRecap(logged, draft.date ?? queryDate() ?? todayLocal())
      .then((r) => {
        if (active) setRecap(r);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [phase, draft, logged]);

  const isActiveWorkout = Boolean(draft && ex && !swimDraft && phase !== 'summary');
  const guided = Boolean(draft && ex && !swimDraft);
  useBackHandler(guided && !confirmExit, () => requestExit());
  useBackHandler(guided && confirmExit, stay);

  const mediaTitle = (step: PlayerStep) =>
    `${step.name} · ${step.block ? stepLabel(exercises, exIdx, setIdx) : `Serie ${setIdx + 1}/${step.sets}`}`;

  // Cada cambio de fase o de serie empieza arriba: el reloj y el botón que sigue no deben quedar fuera de la vista.
  const shownRef = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || !draft) return;
    const now = `${phase}-${exIdx}-${setIdx}`;
    const first = shownRef.current == null;
    if (shownRef.current === now) return;
    shownRef.current = now;
    const at = document.activeElement;
    const typing =
      at instanceof HTMLTextAreaElement ||
      at instanceof HTMLSelectElement ||
      (at instanceof HTMLInputElement && at.type !== 'checkbox' && at.type !== 'radio');
    if (!first && !typing && !swapAt && !adding) window.scrollTo(0, 0);
  }, [loaded, phase, exIdx, setIdx]);

  // Notificación de la rutina (Android): cuenta atrás del descanso y aviso al terminar con el teléfono bloqueado.
  const restNext = phase === 'rest' ? nextStepFor(exIdx, setIdx) : null;
  const restNextEx = restNext ? exercises[restNext.exIdx] : null;
  const restNextLast =
    restNext && restNextEx && restNext.setIdx > 0
      ? [...logged].reverse().find((l) => isSameStep(l, restNextEx))
      : undefined;
  const restNextWeight =
    restNext && restNextEx && !isTimedStep(restNextEx)
      ? restNextLast
        ? ((w) => (Number(w) > 0 ? ` · ${w} ${weightUnit(getUnits())}` : ''))(
            (restNext.exIdx === exIdx ? nextWeight : restNextLast.next_weight) ?? kgTextToInput(restNextLast.weight_kg),
          )
        : weightLabel(restNextEx)
      : '';
  const changing = phase === 'rest' && isChange(exercises, { exIdx, setIdx });
  const restNextText =
    restNext && restNextEx
      ? `${restNextEx.name} · ${stepLabel(exercises, restNext.exIdx, restNext.setIdx)}${restNextWeight}`
      : '';
  const notifyText = phase === 'rest' ? restNextText : ex ? `${ex.name} · ${stepLabel(exercises, exIdx, setIdx)}` : '';
  const notifyTitle =
    phase !== 'rest'
      ? paused
        ? 'Rutina en pausa'
        : 'Rutina en curso'
      : `${changing ? 'Cambio' : 'Descanso'}${paused ? ` en pausa · ${formatClock(restLeft)}` : ''}`;
  /** Fin de toda la carrera. Con el servicio activo hasta entonces, Android no duerme la app entre tramos y la voz sigue. */
  const runEndAtMs =
    phase === 'work' && ex?.block === 'intervalo' && timedRunning && !paused && timedEndAtMs != null
      ? timedEndAtMs + exercises.slice(exIdx + 1).reduce((a, s) => a + s.reps * 1000, 0)
      : null;
  useEffect(() => {
    if (!loaded || !isActiveWorkout) return;
    if (phase === 'rest' && !paused && restEndAtMs == null) return;
    let active = true;
    void (
      runEndAtMs != null
        ? syncRestTimer({
            state: 'rest',
            remainingMs: Math.max(0, runEndAtMs - Date.now()),
            title: notifyText,
            text: 'El reloj marca lo que falta para terminar la carrera',
            endTitle: 'Terminaste la carrera',
            endText: 'Abre la app para guardarla',
            alert: true,
            mute: sound === 'mute',
            vibrate: vibrates,
          })
        : syncRestTimer({
            state: phase !== 'rest' ? 'work' : paused ? 'paused' : 'rest',
            remainingMs: phase === 'rest' && !paused && restEndAtMs != null ? Math.max(0, restEndAtMs - Date.now()) : 0,
            title: notifyTitle,
            text: notifyText,
            endTitle: '¡Vamos! Terminó el descanso',
            endText: restNextText,
            // Los tramos arrancan solos aunque la app esté oculta: ahí sigue guiando la voz.
            alert: !restNextEx?.block,
            mute: sound === 'mute',
            vibrate: vibrates,
          })
    ).then((owns) => {
      if (!active) return;
      nativeRestRef.current = owns && runEndAtMs == null;
      nativeRunRef.current = owns ? runEndAtMs : null;
    });
    return () => {
      active = false;
    };
  }, [
    loaded,
    isActiveWorkout,
    phase,
    paused,
    restEndAtMs,
    runEndAtMs,
    notifyTitle,
    notifyText,
    sound,
    vibrates,
    askRestAlert,
  ]);

  useEffect(() => {
    if (!isActiveWorkout) return;
    void canAskRestAlerts().then(setAskRestAlert);
    return () => {
      nativeRestRef.current = false;
      // Solo si llegó a su hora: terminada antes, el servicio seguiría contando y avisaría de más.
      const alertDue =
        nativeRunRef.current != null &&
        Date.now() >= nativeRunRef.current - 1000 &&
        document.visibilityState === 'hidden';
      nativeRunRef.current = null;
      if (!alertDue) {
        void stopRestTimer();
        return;
      }
      // Terminó la carrera con el teléfono bloqueado: parar ya borraría el aviso que la persona aún no ve.
      const onVis = () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', onVis);
        void stopRestTimer();
      };
      document.addEventListener('visibilitychange', onVis);
    };
  }, [isActiveWorkout]);

  mediaHandlersRef.current = {
    onPlay: () => {
      if (paused) {
        togglePause();
      } else if (phase === 'work' && timed && !timedRunning) {
        startTimedExercise();
      } else if (music.problem) {
        // La rutina sigue y solo se cortó la música.
        music.retry();
      } else if (phase === 'work' && !timed) {
        setKick((k) => k + 1);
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
    const title =
      phase === 'rest' ? `${changing ? 'Cambio' : 'Descanso'} · Sigue ${upcoming?.name ?? ex.name}` : mediaTitle(ex);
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
          <a
            class="back-btn"
            href="/entreno/sugerido"
            aria-label="Volver"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              navigateBack('/entreno/sugerido');
            }}
          >
            <IconBack size={20} />
          </a>
          <div class="subbar-title">
            <h1>Rutina guiada</h1>
          </div>
        </header>
        <section class="card">
          <p>No hay una rutina de ejercicios cargada para reproducir.</p>
          <p>
            <a class="btn primary full" href="/entreno/sugerido">
              Ir a sugerencia de hoy
            </a>
          </p>
        </section>
      </main>
    );
  }

  const awayNote = awayLeg && (paused || phase === 'summary') && (
    <div role="group" aria-labelledby="pl-away">
      <p id="pl-away">
        <strong>La app se cerró durante la carrera.</strong> ¿Seguiste corriendo?
      </p>
      <div class="item-row">
        <button type="button" class="btn" onClick={resumeAway}>
          Sí, ponerme al día
        </button>
        <button type="button" class="btn" onClick={() => setAwayLeg(null)}>
          {phase === 'summary' ? 'No' : 'No, seguir donde iba'}
        </button>
      </div>
    </div>
  );
  const caughtNote = caught && caught.at === logged.length && (
    <p role="status">
      Contamos {caught.legs === 1 ? '1 tramo que terminó' : `${caught.legs} tramos que pasaron`} con la app dormida.{' '}
      <button type="button" class="link" onClick={undoCaught}>
        {caught.legs === 1 ? 'No lo hice' : 'No los hice'}
      </button>
    </p>
  );
  const totalSets = exercises.reduce((s, e) => s + e.sets, 0);
  const setsBefore = doneBefore(exercises, { exIdx, setIdx });
  const currentSetNumber = Math.min(totalSets, setsBefore + 1);
  const setsDone = Math.min(totalSets, setsBefore + (phase === 'rest' ? 1 : 0));
  const progressPct = totalSets > 0 ? Math.round((setsDone / totalSets) * 100) : 0;
  const nextStep = nextStepFor(exIdx, setIdx);
  const nextEx = nextStep ? exercises[nextStep.exIdx] : null;
  /** Segundos para colocarse, según el último pulso del reloj. */
  const prep = timedRunning && !ex.block ? Math.max(0, timedLeft - timedGoalRef.current) : 0;
  const halfLeft = sides === 'half' ? halfLeftOf(ex.block ? ex.reps : timedGoalRef.current) : null;
  const sideNote =
    sides === 'after'
      ? `Lado ${timedSide} de 2`
      : halfLeft == null
        ? null
        : timedLeft > halfLeft
          ? 'Lado 1 de 2'
          : timedLeft > halfLeft - SIDE_NOTE_S
            ? 'Cambia de lado'
            : 'Lado 2 de 2';
  const gentle = isGentleMode();
  const sameNext = nextStep != null && nextStep.exIdx === exIdx;
  const tail = logged[logged.length - 1];
  const lastSet = phase === 'rest' && !ex.block && tail && isSameStep(tail, ex) ? tail : null;
  /** La última serie no tiene descanso: se corrige en el resumen. */
  const finalSet = phase === 'summary' && tail && !tail.block ? tail : null;
  const gear = draft.workout.activity === 'casa' ? resolveGear(cachedTrainingProfile()) : null;
  /** Los pesos que hay en casa para ese ejercicio. */
  const weightsAt = (s: PlayerStep) => (gear ? weightsFor({ id: s.exercise_id, place: equipOf(s) }, gear) : undefined);
  const effort = lastSet ? effortOf(lastSet.rir, ex.rir) : null;
  const lastWeight = lastSet ? kgTextToInput(lastSet.weight_kg) : '';
  const upcomingWeight = nextWeight ?? lastWeight;
  const chooseEffort = (e: SetEffort) => {
    patchLast({ rir: String(rirOf(e, ex.rir)) });
    setNextWeight(nextSetWeight(lastWeight, e, ex, getUnits(), weightsAt(ex)));
  };
  const fixLast = ({ reps, weight }: { reps?: string; weight?: string }) => {
    patchLast({ ...(reps ? { reps } : {}), ...(weight != null ? { weight_kg: inputToKgText(weight) } : {}) });
    // Solo el peso cambia la propuesta; corregir las repeticiones respeta lo que ya se ajustó.
    if (weight != null) setNextWeight(effort ? nextSetWeight(weight, effort, ex, getUnits(), weightsAt(ex)) : null);
  };
  /** El peso que de verdad se va a anotar; con «~» mientras sea la estimación de la app. */
  const nowWeight =
    Number(weightInput) > 0
      ? ` · ${ex.weight_kg == null && startingWeight(ex)?.input === weightInput ? '~' : ''}${weightInput} ${weightUnit(getUnits())}`
      : '';
  if (!typingWeight) rampWeight.current = weightInput;
  const pairStart = pairAt(exercises, exIdx);
  const planned = (s: PlayerStep) =>
    s.weight_kg != null ? plannedWeight({ ...s, weight_kg: s.weight_kg }) : (startingWeight(s)?.input ?? '');
  // En una superserie las de los dos van antes de empezar: entre uno y otro no hay tiempo.
  const ramp: (RampSet & { of?: string })[] =
    phase !== 'work' || setIdx > 0 || (pairStart != null && pairStart !== exIdx)
      ? []
      : [
          ...rampSets(ex, rampWeight.current, logged, getUnits(), weightsAt(ex)),
          ...(pairStart === exIdx
            ? rampSets(
                exercises[exIdx + 1]!,
                planned(exercises[exIdx + 1]!),
                logged,
                getUnits(),
                weightsAt(exercises[exIdx + 1]!),
              ).map((x) => ({
                ...x,
                of: exercises[exIdx + 1]!.name,
              }))
            : []),
        ];
  const partner =
    phase === 'work' && setIdx === 0 && (pairStart === exIdx || canPair(exercises, exIdx, muscles))
      ? exercises[exIdx + 1]!
      : null;
  const nextRamp =
    phase === 'rest' && nextEx && nextStep?.setIdx === 0 && !changing
      ? rampSets(nextEx, planned(nextEx), logged, getUnits(), weightsAt(nextEx))
      : [];
  const rampText = (r: RampSet) => `${r.weight} ${weightUnit(getUnits())} × ${r.reps}`;
  if (phase === 'rest' && hr.bpm != null) {
    if (restPeak.current.rest !== logged.length) restPeak.current = { rest: logged.length, bpm: 0 };
    restPeak.current.bpm = Math.max(restPeak.current.bpm, hr.bpm);
  }
  const hrDrop = hr.bpm != null ? restPeak.current.bpm - hr.bpm : 0;
  const hrTotal = phase === 'summary' ? sessionHr(hr.stats, elapsedSec) : null;
  const strength = exercises.filter((e) => !e.block);
  const hasBlocks = strength.length !== exercises.length;
  const blockBadge =
    ex.block === 'intervalo'
      ? 'Carrera'
      : ex.block === 'calentamiento'
        ? 'Calentamiento'
        : ex.block === 'cardio'
          ? 'Cardio'
          : pairStart != null
            ? `Superserie · ${exIdx - pairStart + 1} de 2`
            : `Ejercicio ${strength.indexOf(ex) + 1} de ${strength.length}`;

  return (
    <main class="screen-enter player-shell">
      <header class="subbar">
        <button
          type="button"
          class="back-btn"
          aria-label={phase === 'summary' ? 'Volver a la rutina' : 'Salir de la rutina'}
          disabled={busy}
          onClick={requestExit}
        >
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>{draft.workout.title}</h1>
          <p class="subbar-sub num">
            {phase === 'summary' ? 'Resumen' : `${hasBlocks ? 'Paso' : 'Serie'} ${currentSetNumber} de ${totalSets}`} ·{' '}
            {formatClock(elapsedSec)}
          </p>
        </div>
        <details class="player-menu">
          <summary class="player-sound-btn">
            {sound === 'mute' ? <IconVolumeOff size={17} /> : <IconVolume size={17} />}
            <span>Sonido</span>
          </summary>
          <div class="player-menu-body">
            <div class="chips" role="group" aria-label="Avisos">
              {SOUND_ORDER.map((m) => (
                <button
                  key={m}
                  type="button"
                  class={sound === m ? 'chip on' : 'chip'}
                  aria-pressed={sound === m}
                  onClick={() => chooseSound(m)}
                >
                  {SOUND_LABEL[m]}
                </button>
              ))}
            </div>
            <p class="sublabel" id="pl-tempo">
              Ritmo del conteo
            </p>
            <div class="chips" role="group" aria-labelledby="pl-tempo">
              {(Object.keys(TEMPO_LABEL) as Tempo[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  class={tempo === t ? 'chip on' : 'chip'}
                  aria-pressed={tempo === t}
                  onClick={() => chooseTempo(t)}
                >
                  {TEMPO_LABEL[t]}
                </button>
              ))}
            </div>
            <p class="sublabel" id="pl-move">
              Voz de movimiento
            </p>
            <div class="chips" role="group" aria-labelledby="pl-move">
              {(Object.keys(MOVE_VOICE_LABEL) as MoveVoice[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  class={moveVoice === v ? 'chip on' : 'chip'}
                  aria-pressed={moveVoice === v}
                  onClick={() => chooseMoveVoice(v)}
                >
                  {MOVE_VOICE_LABEL[v]}
                </button>
              ))}
            </div>
            <p class="muted field-hint">
              {sound !== 'voice' || tempo === 'off'
                ? 'Necesita «Voz» y un ritmo de conteo.'
                : 'Dice «bajamos», «subimos» y muestra la figura en vez del video mientras cuenta.'}
            </p>
            {canMotivate && (
              <>
                <label class="switch-row">
                  <input
                    type="checkbox"
                    checked={motivation}
                    onChange={() => {
                      setMotivation(!motivation);
                      saveMotivation(!motivation);
                    }}
                  />{' '}
                  Voz motivadora
                </label>
                <p class="muted field-hint">
                  {sound !== 'voice' || audioProfile === 'pool'
                    ? 'Necesita «Voz» y no suena con «Silbato fuerte».'
                    : 'Frases cortas de ánimo que no tapan las instrucciones.'}
                </p>
              </>
            )}
            <WorkoutMusic music={music} />
            {hapticsSupported() ? (
              <label class="switch-row">
                <input type="checkbox" checked={vibrates} onChange={toggleVibrate} /> Vibrar
              </label>
            ) : (
              <p class="muted field-hint">Este teléfono o navegador no deja vibrar.</p>
            )}
            <label class="switch-row">
              <input type="checkbox" checked={audioProfile === 'pool'} onChange={toggleAudioProfile} /> Silbato fuerte,
              para alberca o lugares ruidosos
            </label>
            {canUseMediaKeys() && (
              <label class="switch-row">
                <input type="checkbox" checked={mediaKeys} onChange={toggleMediaKeys} /> Controlar con audífonos y
                pantalla bloqueada (pausa la música de otras apps)
              </label>
            )}
          </div>
        </details>
      </header>

      <div class="player-progress" aria-hidden="true">
        <div class="player-progress-bar" style={{ width: `${phase === 'summary' ? 100 : progressPct}%` }} />
      </div>

      <div class="sr" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {music.problem && phase !== 'summary' && (
        <div class="banner" role="status">
          <p>{music.problem}</p>
          <button type="button" class="btn" onClick={music.retry}>
            Reanudar música
          </button>
        </div>
      )}

      {phase !== 'summary' && <HeartRatePill hr={hr} />}

      {swapAt && exercises[swapAt.exIdx] && (
        <SwapExercise
          date={draft.date ?? queryDate() ?? todayLocal()}
          workout={draft.workout}
          current={exercises[swapAt.exIdx]!}
          left={exercises[swapAt.exIdx]!.sets - swapAt.done}
          onPick={pickSwap}
          onClose={closeSwap}
        />
      )}

      {adding && (
        <BuscarEjercicio
          exclude={exercises.map((e) => e.exercise_id)}
          onPick={(e) => void addExercise(e.id)}
          onClose={closeAdd}
        />
      )}

      {confirmExit && phase !== 'summary' && (
        <section class="card player-exit-card" role="alert">
          <p>
            <strong>¿Salir de la rutina?</strong>{' '}
            {logged.length === 0
              ? `Llevas ${spanEs(blockSec())} de este paso.`
              : hasBlocks
                ? `Llevas ${loggedSummary(logged)}.`
                : `Llevas ${logged.length} ${logged.length === 1 ? 'serie registrada' : 'series registradas'}.`}
          </p>
          <div class="item-row">
            <button type="button" class="btn primary" onClick={stay}>
              Seguir entrenando
            </button>
            <button type="button" class="btn" onClick={finishEarly}>
              Terminar y revisar
            </button>
            <button type="button" class="link alert" onClick={discard}>
              Salir sin guardar
            </button>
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
            {ex.block
              ? spanEs(ex.reps)
              : timed
                ? `${ex.reps} s${sides === 'after' ? ' por lado' : ''}`
                : `${ex.reps} reps${nowWeight}`}
          </p>

          {partner && (
            <div class="player-pair">
              {pairStart === exIdx ? (
                <p>
                  <strong>Superserie con {partner.name}.</strong> Haces una serie de cada uno y descansas al final de la
                  vuelta.
                </p>
              ) : null}
              <button
                type="button"
                class="link"
                onClick={() => {
                  const on = pairStart !== exIdx;
                  putDraft({ ...draft, workout: linkPair(draft.workout, exIdx - warmups(), on) });
                  setRampDone([]);
                  setAnnouncement(on ? `Superserie con ${partner.name}.` : 'Superserie separada.');
                }}
              >
                {pairStart === exIdx ? 'Separar' : `Alternar con ${partner.name} (superserie)`}
              </button>
            </div>
          )}

          {ramp.length > 0 && (
            <div class="player-ramp" role="group" aria-labelledby="pl-ramp">
              <p id="pl-ramp">
                <strong>Antes, aproximación</strong> <span class="muted">opcional, no se registra</span>
              </p>
              <div>
                {ramp.map((r, i) => {
                  const on = rampDone.includes(i);
                  return (
                    <Fragment key={i}>
                      {r.of && !ramp[i - 1]?.of && <span class="muted">{r.of}</span>}
                      <button
                        type="button"
                        class={on ? 'chip on num' : 'chip num'}
                        aria-pressed={on}
                        aria-label={r.of ? `${r.of}: ${rampText(r)}` : undefined}
                        onClick={() => setRampDone(on ? rampDone.filter((x) => x !== i) : [...rampDone, i])}
                      >
                        {on && <IconCheck size={16} />}
                        <span>{rampText(r)}</span>
                      </button>
                    </Fragment>
                  );
                })}
              </div>
              {ramp.every((_, i) => rampDone.includes(i)) && (
                <p class="muted" role="status">
                  Descansa cerca de 1 minuto y empieza la serie 1.
                </p>
              )}
            </div>
          )}

          {awayNote}
          {caughtNote}

          {timed ? (
            <TimedStage
              key={`${exIdx}-${setIdx}-${ex.exercise_id}`}
              id={ex.exercise_id}
              name={ex.name}
              images={ex.images}
              paused={paused}
              holding={timedRunning && prep === 0}
              note={timedRunning && prep === 0 ? sideNote : null}
              part={timedRunning || paused ? Math.max(0, 1 - timedLeft / Math.max(1, Number(repsInput) || ex.reps)) : 0}
            >
              <div class="player-clock num">{formatClock(Math.min(timedLeft, timedGoalRef.current))}</div>
              {!timedRunning ? (
                <button type="button" class="btn primary" onClick={startTimedExercise}>
                  <IconPlay size={17} />
                  <span>
                    {paused
                      ? 'Seguir'
                      : `Empezar ${ex.block === 'intervalo' ? spanEs(ex.reps) : `${Number(repsInput) || ex.reps} s`}`}
                  </span>
                </button>
              ) : (
                <button type="button" class="btn" onClick={togglePause}>
                  {paused ? <IconPlay size={17} /> : <IconPause size={17} />}
                  <span>{paused ? 'Seguir' : 'Pausar'}</span>
                </button>
              )}
              {prep > 0 && !paused && (
                <CountIn
                  left={prep}
                  label={timedSide === 2 ? 'Cambia de lado' : `Colócate: ${ex.name}`}
                  onPause={() => {
                    // El segundo toque de «Terminé este lado» cae sobre la cuenta que acaba de abrirse.
                    if (timedSide === 1 || Date.now() - secondSideAtRef.current > 600) togglePause();
                  }}
                  onSkip={skipPrep}
                />
              )}
            </TimedStage>
          ) : (
            <RepStage
              key={`${exIdx}-${setIdx}-${ex.exercise_id}`}
              id={ex.exercise_id}
              name={ex.name}
              images={ex.images}
              target={ex.reps}
              start={entry}
              kick={kick}
              tempo={tempo}
              moveVoice={moveVoice}
              paused={paused || confirmExit}
              sound={sound}
              profile={audioProfile}
              onWaiting={setWaiting}
              onBegin={() => {
                if (paused) togglePause();
                doneBtn.current?.focus({ preventScroll: true });
              }}
              onPause={togglePause}
              onMilestone={setAnnouncement}
              onEffort={motivates ? () => void motivator.say('esfuerzo') : undefined}
            />
          )}

          <button
            ref={doneBtn}
            type="button"
            class={(timed ? timedRunning : !waiting) ? 'btn primary full' : 'btn full'}
            onClick={completeCurrentSet}
          >
            <IconCheck size={18} />
            <span>
              {prep > 0
                ? 'Empezar ya'
                : sides === 'after' && timedSide === 1 && timedRunning
                  ? 'Terminé este lado'
                  : !ex.block
                    ? 'Terminé la serie'
                    : timedLeft < ex.reps
                      ? 'Terminar antes'
                      : ex.block === 'intervalo'
                        ? 'Saltar tramo'
                        : ex.block === 'cardio'
                          ? 'Saltar intervalo'
                          : 'Saltar paso'}
            </span>
          </button>

          {!ex.block && (
            <details class="player-fix">
              <summary>
                Anotar{' '}
                <span class="num">
                  {setText(repsInput.trim() || String(ex.reps), weightInput, timed, ex.exercise_id)}
                </span>{' '}
                <span class="link">Corregir</span>
              </summary>
              <div class="player-inputs grid2">
                <div>
                  <label for="pl-reps">{timed ? 'Seg' : 'Reps'}</label>
                  <input
                    id="pl-reps"
                    type="number"
                    inputMode="numeric"
                    value={repsInput}
                    disabled={timed && timedRunning}
                    onInput={(e) => {
                      const v = (e.target as HTMLInputElement).value;
                      setRepsInput(v);
                      // Lo escrito manda: ya no se promedia con lo que marcó el cronómetro.
                      if (timed && !timedRunning) resetSide();
                      if (timed && !timedRunning) setTimedLeft(Math.max(1, Number(v) || ex.reps));
                    }}
                  />
                </div>
                <div>
                  <label for="pl-kg">{`${weightUnit(getUnits()) === 'lb' ? 'Lb' : 'Kg'}${eachText(ex.exercise_id)}`}</label>
                  <input
                    id="pl-kg"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    placeholder="0"
                    value={weightInput}
                    onFocus={() => setTypingWeight(true)}
                    onBlur={() => setTypingWeight(false)}
                    onInput={(e) => setWeightInput((e.target as HTMLInputElement).value)}
                  />
                </div>
              </div>
              {eachText(ex.exercise_id) && <p class="muted field-hint">{LIGHTER_HINT}</p>}
            </details>
          )}

          {askRestAlert && ex.block === 'intervalo' && !timedRunning && (
            <button
              type="button"
              class="btn full"
              onClick={() => {
                void requestReminderPermission()
                  .catch(() => false)
                  .then(() => setAskRestAlert(false));
              }}
            >
              Avisarme con el teléfono bloqueado
            </button>
          )}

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
              <button type="button" class="btn" aria-label="Saltar ejercicio" onClick={skipExercise}>
                <IconSkipForward size={16} />
                <span>Saltar</span>
              </button>
            )}
            {!ex.block && (
              <button type="button" class="btn" aria-label="Cambiar ejercicio" onClick={openSwap}>
                <IconRefresh size={16} />
                <span>Cambiar</span>
              </button>
            )}
          </div>

          {!ex.block && !timed && ex.rir > 0 && (
            <p class="muted">
              Termina cuando sientas que podrías hacer {ex.rir === 1 ? 'una más' : `unas ${ex.rir} más`}.
            </p>
          )}
          {ex.progression_note && <p class="muted sugg-progression">{progressionText(ex)}</p>}
          {!ex.block && <StartingWeight ex={ex} />}
          {ex.notes && <p class="sugg-note">{ex.notes}</p>}
          <HowToSteps id={ex.exercise_id} name={ex.name} collapsible={ex.block !== 'calentamiento'} />
        </section>
      )}

      {phase === 'rest' && (
        <section class="card player-rest" aria-label="Descanso">
          <span class="block-badge">{!nextStep ? 'Última serie' : changing ? 'Cambio' : 'Descanso'}</span>
          {awayNote}
          <RestBreath
            part={restTotal > 0 ? restLeft / restTotal : 0}
            totalMs={restTotal * 1000}
            leftMs={() => (!paused && restEndAtMs != null ? restEndAtMs - Date.now() : restLeft * 1000)}
            paused={paused}
            vibrates={vibrates}
            enabled={nextStep != null && !changing}
          >
            <div class="player-clock num">{formatClock(restLeft)}</div>
          </RestBreath>
          {hr.bpm != null && (
            <p class="rest-hr num">
              Pulso {hr.bpm}
              {hrDrop > 0 ? ` · bajó ${hrDrop}` : ''}
            </p>
          )}
          {nextStep &&
            nextEx &&
            nextStep.setIdx > 0 &&
            !isTimedStep(nextEx) &&
            tempo !== 'off' &&
            !paused &&
            !editing &&
            !reducedMotion() &&
            restLeft > 0 &&
            restLeft <= 3 && <CountIn left={restLeft} label={nextEx.name} onPause={togglePause} />}

          {lastSet && (
            <div class="rest-last">
              <p id="pl-effort">¿Cómo estuvo la serie?</p>
              <div class="rest-effort" role="group" aria-labelledby="pl-effort">
                {SET_EFFORTS.map(([e, label]) => (
                  <button
                    key={e}
                    type="button"
                    class={effort === e ? 'chip on' : 'chip'}
                    aria-pressed={effort === e}
                    onClick={() => chooseEffort(e)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <FixLast key={logged.length} last={lastSet} timed={timed} onChange={fixLast} onEditing={setEditing} />
              {setIdx + 1 < ex.sets && Number(lastWeight) > 0 && (
                <div class="rest-weight">
                  <span>Siguiente serie{sameNext ? '' : ` de ${ex.name}`}</span>
                  <button
                    type="button"
                    class="btn"
                    aria-label="Menos peso"
                    disabled={stepWeight(upcomingWeight, -1, ex, getUnits(), weightsAt(ex)) === upcomingWeight}
                    onClick={() => setNextWeight(stepWeight(upcomingWeight, -1, ex, getUnits(), weightsAt(ex)))}
                  >
                    −
                  </button>
                  <strong class="num" aria-live="polite">
                    {upcomingWeight} {weightUnit(getUnits())}
                    {diffText(upcomingWeight, lastWeight)}
                  </strong>
                  <button
                    type="button"
                    class="btn"
                    aria-label="Más peso"
                    disabled={stepWeight(upcomingWeight, 1, ex, getUnits(), weightsAt(ex)) === upcomingWeight}
                    onClick={() => setNextWeight(stepWeight(upcomingWeight, 1, ex, getUnits(), weightsAt(ex)))}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          )}

          {nextEx && nextStep && (
            <div class="player-next">
              {nextEx.images[0] && <img src={nextEx.images[0]} alt="" width={72} height={48} />}
              <div>
                <p class="muted">Sigue · {stepLabel(exercises, nextStep.exIdx, nextStep.setIdx)}</p>
                <strong>{nextEx.name}</strong>
                <p class="num muted">
                  {isTimedStep(nextEx)
                    ? `${nextEx.reps} s${sidesOf(nextEx) === 'after' ? ' por lado' : ''}`
                    : `${nextEx.reps} reps${sameNext ? '' : `${restNextWeight}${!restNextLast && startingWeight(nextEx) && nextEx.weight_kg == null ? ' estimado' : ''}`}`}
                </p>
                {nextRamp.length > 0 && (
                  <p class="num muted">
                    Antes, aproximación: {nextRamp.map((r) => rampText(r).replace(/ /g, '\u00a0')).join(' · ')}
                  </p>
                )}
              </div>
              {!nextEx.block && (
                <button type="button" class="link" aria-label={`Cambiar ${nextEx.name}`} onClick={openSwap}>
                  Cambiar
                </button>
              )}
            </div>
          )}
          {nextEx && nextStep && (
            <NextPreview
              key={`${nextStep.exIdx}-${nextStep.setIdx}-${nextEx.exercise_id}`}
              id={nextEx.exercise_id}
              name={nextEx.name}
              images={nextEx.images}
              startOpen={nextEx.exercise_id !== ex.exercise_id}
              clock={`${paused ? 'En pausa, faltan' : 'Empiezas en'} ${formatClock(restLeft)}`}
            />
          )}

          <div class="item-row">
            {nextStep && (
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
            )}
            {nextStep && (
              <button type="button" class="btn" onClick={togglePause}>
                {paused ? <IconPlay size={16} /> : <IconPause size={16} />}
                <span>{paused ? 'Seguir' : 'Pausar'}</span>
              </button>
            )}
            <button type="button" class="btn" onClick={goBackStep}>
              Anterior
            </button>
          </div>

          {!ex.block && (
            <div class="grid2">
              <button type="button" class="btn" onClick={addOneSet}>
                {pairStart != null ? '+ Vuelta' : '+ Serie'}
              </button>
              <button type="button" class="btn" onClick={openAdd}>
                + Ejercicio
              </button>
            </div>
          )}
          {addedMsg?.at === logged.length && (
            <p class="muted" aria-hidden="true">
              {addedMsg.msg}
            </p>
          )}

          <button
            type="button"
            class="btn primary full"
            onClick={() => {
              stopSpeech();
              goToNextAfterRest();
            }}
          >
            <IconSkipForward size={17} />
            <span>{nextStep ? 'Saltar descanso' : 'Ver resumen'}</span>
          </button>
          {askRestAlert && (
            <button
              type="button"
              class="btn full"
              onClick={() => {
                void requestReminderPermission()
                  .catch(() => false)
                  .then(() => setAskRestAlert(false));
              }}
            >
              Avisarme con el teléfono bloqueado
            </button>
          )}
        </section>
      )}

      {phase === 'summary' && (
        <form onSubmit={saveWorkout}>
          <section class="card recap">
            <Mascot mood="celebrating" size={112} />
            <h2>¡Rutina terminada!</h2>
            {recap && recap.kg > 0 && !gentle && (
              <p class="recap-kg">
                <strong class="num">
                  {Math.round(weightOut(recap.kg, getUnits())).toLocaleString('es-MX')} {weightUnit(getUnits())}
                </strong>
                <span class="muted">
                  {recap.pairs ? 'movidos, sumando las dos manos' : 'movidos, según lo que anotaste'}
                </span>
              </p>
            )}
            <p class="muted">
              Completaste{' '}
              {hasBlocks ? (
                loggedSummary(logged)
              ) : (
                <>
                  <strong class="num">{logged.length}</strong> {logged.length === 1 ? 'serie' : 'series'}
                </>
              )}{' '}
              en <strong class="num">{formatClock(elapsedSec)}</strong>.
            </p>
            {awayNote}
            {caughtNote}
            {hrTotal && (
              <p class="muted">
                Pulso medio <strong class="num">{hrTotal.avg_hr}</strong>, máximo{' '}
                <strong class="num">{hrTotal.max_hr}</strong> lpm.
              </p>
            )}
            {recap && !gentle && recap.marks.length > 0 && (
              <ul class="recap-marks" aria-label="Marcas nuevas">
                {recap.marks.map((m) => (
                  <li key={m.name}>
                    <strong>Marca nueva</strong> {m.name}: <span class="num">{markText(m)}</span>
                  </li>
                ))}
              </ul>
            )}
            {recap && recap.muscles.length > 0 && (
              <ul class="recap-muscles" aria-label="Músculos trabajados">
                {recap.muscles.map((m) => (
                  <li key={m.name}>
                    <span>{m.name[0]!.toUpperCase() + m.name.slice(1)}</span>
                    {!gentle && (
                      <span class="muted num">
                        {m.sets} {m.sets === 1 ? 'serie' : 'series'}
                      </span>
                    )}
                    <i
                      style={{ width: `${Math.round((m.sets / recap.muscles[0]!.sets) * 100)}%` }}
                      aria-hidden="true"
                    />
                  </li>
                ))}
              </ul>
            )}
            {finalSet && (
              <>
                <p class="muted">Última serie: {finalSet.name}</p>
                <FixLast
                  key={logged.length}
                  last={finalSet}
                  timed={isTimedExercise({ id: finalSet.exercise_id, name: finalSet.name })}
                  onChange={fixLast}
                />
              </>
            )}
            {!nextStep && !ex.block && (
              <div class="grid2">
                {summaryFrom === 'rest' && finalSet && isSameStep(finalSet, ex) && (
                  <button type="button" class="btn" onClick={addOneSet}>
                    {pairStart != null ? '+ Vuelta' : '+ Serie'}
                  </button>
                )}
                <button type="button" class="btn" onClick={openAdd}>
                  + Ejercicio
                </button>
              </div>
            )}
            {draft.program && !programDone && (
              <p role="status">
                Hiciste menos del 70 % de la sesión. Se guarda el entreno, pero la sesión sigue pendiente en tu
                programa.
              </p>
            )}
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
            <textarea
              id="pl-notes"
              rows={2}
              value={notes}
              onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)}
            />
            {logged.some((l) => !l.block) &&
              !draft.workout.interval_steps &&
              (routineMsg ? (
                <p role="status">{routineMsg}</p>
              ) : (
                <button type="button" class="link" onClick={() => void keepAsRoutine()}>
                  Guardar como rutina nueva
                </button>
              ))}
          </section>

          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <button class="btn primary full" disabled={busy}>
            <IconCheck size={18} />
            <span>{busy ? 'Guardando…' : 'Guardar entreno'}</span>
          </button>
          {confirmExit ? (
            <section class="card player-exit-card" role="alert">
              <p>
                <strong>¿Descartar el entreno?</strong>{' '}
                {logged.length === 1
                  ? 'Se borra la serie registrada.'
                  : `Se borran las ${logged.length} series registradas.`}
              </p>
              <div class="item-row">
                <button type="button" class="btn primary" onClick={() => setConfirmExit(false)}>
                  Seguir aquí
                </button>
                <button type="button" class="link alert" onClick={discard}>
                  Sí, descartar
                </button>
              </div>
            </section>
          ) : (
            <button
              type="button"
              class="link"
              disabled={busy}
              onClick={() => (logged.length ? setConfirmExit(true) : discard())}
            >
              Descartar entreno
            </button>
          )}
        </form>
      )}
    </main>
  );
}
