import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { SessionOption } from '../../shared/exercise-library';
import { doseText } from '../../shared/progression';
import { exerciseHomeFor, navigateBack } from '../back';
import { ExerciseImages } from '../components/ExerciseImages';
import { HowToSteps } from '../components/HowToSteps';
import { IconAlert, IconBack, IconCheck, IconPlay } from '../components/Icons';
import { useGuidedStart } from '../components/RutinaPendiente';
import { StartingWeight } from '../components/StartingWeight';
import { SWIM_BLOCK } from '../components/WorkoutSets';
import { loadLibrary, saveDraft } from '../picked-session';
import { queryDate, todayLocal } from '../today';
import { swimUnit } from '../units';
import { ChipGroup } from './Ejercicio';

const DURATIONS: [string, string][] = [
  ['30', '30 min'],
  ['45', '45 min'],
  ['60', '60 min'],
];

/** Ficha de una sesión elegida a mano: qué trae, cuánto dura y empezar. */
export function SesionEntreno({ id }: { id: string }) {
  const { route } = useLocation();
  const today = todayLocal();
  const date = queryDate() ?? today;
  const [minutes, setMinutes] = useState('45');
  const [session, setSession] = useState<SessionOption | null | undefined>(undefined);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadLibrary(date, Number(minutes))
      .then((l) => {
        if (!active) return;
        setSession(l.sessions.find((s) => s.id === id) ?? null);
        setNotes(l.constraints.labels_es);
      })
      .catch(() => {
        if (active) setError('No se pudo preparar la sesión. Intenta de nuevo.');
      });
    return () => {
      active = false;
    };
  }, [id, date, minutes]);

  async function start(guided: boolean) {
    setError('');
    try {
      // Se arma otra vez: el check-in pudo cambiar con esta pantalla abierta.
      const fresh = (await loadLibrary(date, Number(minutes))).sessions.find((s) => s.id === id);
      if (!fresh?.workout) {
        setSession(fresh ?? null);
        return;
      }
      await saveDraft(date, fresh.workout, Number(minutes));
      const day = date !== today ? `date=${date}` : '';
      route(guided ? `/entreno/guiado${day && `?${day}`}` : `/entreno/nuevo?draft=1${day && `&${day}`}`);
    } catch {
      setError('No se pudo guardar la sesión en el teléfono. Intenta de nuevo.');
    }
  }

  const back = exerciseHomeFor(location.search);
  const w = session?.workout;
  const guidedStart = useGuidedStart();
  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack(back)} aria-label="Volver">
          <IconBack size={20} />
        </button>
        {/* El título de la página se toma del h1: aparece hasta saber el nombre. */}
        <div class="subbar-title">{(session !== undefined || error) && <h1>{session?.title ?? 'Sesión'}</h1>}</div>
      </header>
      {guidedStart.dialog}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {session === undefined && !error && (
        <div class="skeleton-stack" aria-busy="true">
          <span class="sr">Preparando sesión…</span>
          <div class="sk-card" />
        </div>
      )}
      {session === null && (
        <p>
          No encontramos esa sesión.{' '}
          <a class="link" href={back}>
            Ver sesiones
          </a>
        </p>
      )}
      {session && <p>{session.summary}</p>}
      {notes.length > 0 && session && (
        <div class="constraint-list" aria-label="Avisos de hoy">
          {notes.map((l) => (
            <span key={l} class="constraint-pill">
              <IconAlert size={14} />
              <span>{l}</span>
            </span>
          ))}
        </div>
      )}
      {session && !w && (
        <p role="status">
          {session.blocked === 'equipo'
            ? 'No hay suficientes ejercicios con tu equipo para armar esta sesión.'
            : 'Hoy no conviene esta sesión por tus avisos.'}{' '}
          <a class="link" href={back}>
            Elegir otra
          </a>
        </p>
      )}
      {w && (
        <>
          <ChipGroup label="Duración" options={DURATIONS} value={minutes} onPick={setMinutes} />
          <p class="sport-stats num">
            {w.total_distance_m != null && (
              <span>
                <strong>{w.total_distance_m.toLocaleString('es-MX')}</strong> {swimUnit()}
              </span>
            )}
            {w.gym_exercises && (
              <span>
                <strong>{w.gym_exercises.length}</strong> ejercicios
              </span>
            )}
            <span>
              <strong>~{w.estimated_duration_min}</strong> min
            </span>
          </p>
          <div class="sugg-actions">
            <button
              type="button"
              class="btn primary full"
              onClick={() => void guidedStart.start(w, () => void start(true))}
            >
              <IconPlay size={17} />
              <span>{w.kind === 'swim' ? 'Empezar en la alberca' : 'Empezar rutina'}</span>
            </button>
            <button type="button" class="btn full" onClick={() => void start(false)}>
              <IconCheck size={17} />
              <span>Ya la hice, registrar</span>
            </button>
          </div>
          {w.swim_blocks && (
            <ol class="sugg-block-list">
              {w.swim_blocks.map((b, i) => (
                <li key={i} class="sugg-block">
                  <div class="sugg-block-top">
                    <span class="block-badge">{SWIM_BLOCK[b.block] ?? b.block}</span>
                    <strong class="num">
                      {b.reps}×{b.distance_m} {swimUnit()}
                    </strong>
                    <span>{b.stroke}</span>
                  </div>
                  <div class="sugg-block-sub muted">
                    {[
                      b.rest_s != null && `Descanso ${b.rest_s} s`,
                      b.equipment.length > 0 && `Equipo: ${b.equipment.map((e) => e.replace('_', ' ')).join(', ')}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {b.notes && <p class="sugg-note">{b.notes}</p>}
                </li>
              ))}
            </ol>
          )}
          {w.gym_exercises && (
            <ol class="sugg-ex-list">
              {w.gym_exercises.map((ex) => (
                <li key={ex.exercise_id} class="sugg-ex-card">
                  <div class="sugg-ex-head">
                    <strong>{ex.name}</strong>
                    <span class="num">
                      {doseText(ex)} · {ex.rest_s} s desc.
                    </span>
                  </div>
                  <StartingWeight ex={ex} />
                  <ExerciseImages id={ex.exercise_id} name={ex.name} images={ex.images} />
                  <HowToSteps id={ex.exercise_id} name={ex.name} collapsible />
                  {ex.notes && <p class="sugg-note">{ex.notes}</p>}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </main>
  );
}
