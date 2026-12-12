import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { isTimedExercise } from '../../shared/progression';
import type { SuggestedGymExercise, SuggestedWorkout } from '../../shared/workout-templates';
import { ExerciseImages } from '../components/ExerciseImages';
import { EFFORTS, EffortPicker } from '../components/EffortPicker';
import { IconBack, IconCheck, IconPause, IconPlay, IconSkipForward, IconVolume, IconVolumeOff } from '../components/Icons';
import { queryDate, todayLocal } from '../today';
import { loadSoundMode, playDone, playGo, playTick, saveSoundMode, speakEs, stopSpeech, type SoundMode } from '../workout-audio';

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

const SOUND_LABEL: Record<SoundMode, string> = {
  voice: 'Voz',
  beeps: 'Pitidos',
  mute: 'Silencio',
};
const SOUND_ORDER: SoundMode[] = ['voice', 'beeps', 'mute'];

const n = (v: string) => (v.trim() === '' ? null : Number(v));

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
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<Phase>('work');
  const [exIdx, setExIdx] = useState(0);
  const [setIdx, setSetIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sound, setSound] = useState<SoundMode>(loadSoundMode);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [logged, setLogged] = useState<LoggedEntry[]>([]);
  const [repsInput, setRepsInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [rirInput, setRirInput] = useState('');

  const [timedRunning, setTimedRunning] = useState(false);
  const [timedLeft, setTimedLeft] = useState(0);

  const [restLeft, setRestLeft] = useState(0);
  const [restTotal, setRestTotal] = useState(60);

  const [durationMin, setDurationMin] = useState('');
  const [rpe, setRpe] = useState<number | null>(5);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);

  const exercises = draft?.workout.gym_exercises ?? [];
  const ex: SuggestedGymExercise | undefined = exercises[exIdx];
  const timed = ex ? isTimedExercise({ id: ex.exercise_id, name: ex.name }) : false;

  const completeRef = useRef<() => void>(() => {});
  const advanceRestRef = useRef<() => void>(() => {});

  function loadInputsFor(targetEx: SuggestedGymExercise, history: LoggedEntry[]) {
    const prev = [...history].reverse().find((l) => l.exercise_id === targetEx.exercise_id);
    const nextReps = prev ? prev.reps : String(targetEx.reps);
    setRepsInput(nextReps);
    setWeightInput(prev ? prev.weight_kg : (targetEx.weight_kg != null ? String(targetEx.weight_kg) : ''));
    setRirInput('');
    setTimedRunning(false);
    setTimedLeft(Math.max(1, Number(nextReps) || targetEx.reps));
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      const entry = await localDb.meta.get('workout_draft');
      const d = entry?.value as Draft | undefined;
      if (!active) return;
      if (d?.workout?.kind === 'gym' && d.workout.gym_exercises?.length) {
        setDraft(d);
        setRpe(nearestEffort(d.workout.target_rpe));
        setNotes(d.workout.title);
        loadInputsFor(d.workout.gym_exercises[0], []);
      }
      setLoaded(true);
    })();
    return () => {
      active = false;
      stopSpeech();
    };
  }, []);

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

  // Cronómetro total de la sesión.
  useEffect(() => {
    if (!loaded || !draft || phase === 'summary' || paused) return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [loaded, draft, phase, paused]);

  // Temporizador para ejercicios isométricos (planchas).
  useEffect(() => {
    if (phase !== 'work' || !timed || !timedRunning || paused) return;
    const t = setInterval(() => {
      setTimedLeft((cur) => {
        const next = cur - 1;
        if (next > 0 && next <= 3) {
          playTick(sound);
          speakEs(String(next), sound);
        } else if (next <= 0) {
          playGo(sound);
          setTimedRunning(false);
          setTimeout(() => completeRef.current(), 0);
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [phase, timed, timedRunning, paused, sound]);

  // Temporizador de descanso entre series.
  useEffect(() => {
    if (phase !== 'rest' || paused) return;
    const t = setInterval(() => {
      setRestLeft((cur) => {
        const next = cur - 1;
        if (next > 0 && next <= 3) {
          playTick(sound);
          speakEs(String(next), sound);
        } else if (next <= 0) {
          playGo(sound);
          speakEs('¡Vamos!', sound);
          setTimeout(() => advanceRestRef.current(), 0);
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [phase, paused, sound]);

  function nextStepFor(curEx: number, curSet: number): { exIdx: number; setIdx: number } | null {
    const cur = exercises[curEx];
    if (!cur) return null;
    if (curSet + 1 < cur.sets) return { exIdx: curEx, setIdx: curSet + 1 };
    if (curEx + 1 < exercises.length) return { exIdx: curEx + 1, setIdx: 0 };
    return null;
  }

  function enterSummary() {
    setPhase('summary');
    setPaused(false);
    setTimedRunning(false);
    setDurationMin(String(Math.max(1, Math.round(elapsedSec / 60))));
    playDone(sound);
    speakEs('Rutina terminada. Buen trabajo.', sound);
  }

  function completeCurrentSet() {
    if (!ex) return;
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

    const next = nextStepFor(exIdx, setIdx);
    if (!next) {
      enterSummary();
      return;
    }

    const restSec = ex.rest_s > 0 ? ex.rest_s : 60;
    const nextEx = exercises[next.exIdx];
    setRestTotal(restSec);
    setRestLeft(restSec);
    setPaused(false);
    setPhase('rest');
    speakEs(`Descansa ${restSec} segundos. Sigue ${nextEx.name}.`, sound);
  }
  completeRef.current = completeCurrentSet;

  function goToNextAfterRest() {
    const next = nextStepFor(exIdx, setIdx);
    if (!next) {
      enterSummary();
      return;
    }
    setExIdx(next.exIdx);
    setSetIdx(next.setIdx);
    loadInputsFor(exercises[next.exIdx], logged);
    setPaused(false);
    setPhase('work');
  }
  advanceRestRef.current = goToNextAfterRest;

  function skipExercise() {
    setTimedRunning(false);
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
    if (phase === 'rest') {
      const last = logged[logged.length - 1];
      const nextLogged = logged.slice(0, -1);
      setLogged(nextLogged);
      setPhase('work');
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
      setLogged(nextLogged);
      setExIdx(prevExIdx);
      setSetIdx(pop ? Math.max(0, prevEx.sets - 1) : 0);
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
    else if (next === 'beeps') playTick(next);
    else speakEs('Voz activada', next);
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
        started_at: null,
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
      onDone();
      return;
    }
    setConfirmExit(true);
  }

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
          <a class="back-btn" href="/entreno/sugerido" aria-label="Volver"><IconBack size={20} /></a>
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

      {confirmExit && (
        <section class="card player-exit-card" role="alert">
          <p><strong>¿Salir de la rutina?</strong> Llevas {logged.length} {logged.length === 1 ? 'serie registrada' : 'series registradas'}.</p>
          <div class="item-row">
            <button type="button" class="btn primary" onClick={() => setConfirmExit(false)}>Seguir entrenando</button>
            <button type="button" class="btn" onClick={() => { setConfirmExit(false); enterSummary(); }}>Guardar lo hecho</button>
            <button type="button" class="link alert" onClick={() => { stopSpeech(); onDone(); }}>Salir sin guardar</button>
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
              <div class="player-clock num" aria-live="polite">{formatClock(timedLeft)}</div>
              <div class="item-row">
                {!timedRunning ? (
                  <button
                    type="button"
                    class="btn primary"
                    onClick={() => {
                      const target = Math.max(1, Number(repsInput) || ex.reps);
                      if (timedLeft <= 0 || !paused) setTimedLeft(target);
                      setPaused(false);
                      setTimedRunning(true);
                      playGo(sound);
                      speakEs(`Empieza, ${target} segundos`, sound);
                    }}
                  >
                    <IconPlay size={17} />
                    <span>{paused ? 'Seguir' : `Empezar ${Number(repsInput) || ex.reps} s`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    class="btn"
                    onClick={() => setPaused((p) => !p)}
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
          <div class="player-clock num" aria-live="polite">{formatClock(restLeft)}</div>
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
            <button type="button" class="btn" onClick={() => { setRestLeft((r) => r + 15); setRestTotal((t) => t + 15); }}>
              +15 s
            </button>
            <button type="button" class="btn" onClick={() => setPaused((p) => !p)}>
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
          <button type="button" class="link" disabled={busy} onClick={() => { stopSpeech(); onDone(); }}>
            Volver sin guardar
          </button>
        </form>
      )}
    </main>
  );
}
