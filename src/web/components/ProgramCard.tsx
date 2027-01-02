import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, formatShortDateEs } from '../../shared/dates';
import type { PlanRow } from '../../shared/plan';
import {
  DEFAULT_PROGRAM_DAYS,
  PROGRAMS,
  PROGRAM_IDS,
  isProgramDay,
  nextProgramDate,
  programProgress,
  programSession,
  programSteps,
  programWeek,
  spanEs,
  type ProgramId,
} from '../../shared/programs';
import { weekdayIndex } from '../../shared/training-profile';
import type { SuggestedWorkout } from '../../shared/workout-templates';
import { localDb, save } from '../db/local';
import {
  loadProgramSession,
  planWorkouts,
  prepareProgramSession,
  startProgram,
  type WorkoutLite,
} from '../db/programs';
import { syncNow } from '../db/sync';
import { refreshLocalReminders } from '../local-reminders';
import { DATA_PULLED_EVENT } from '../sync-status';
import { todayLocal } from '../today';
import { ExerciseImages } from './ExerciseImages';
import { HowToSteps } from './HowToSteps';
import { IconPlay } from './Icons';
import { useGuidedStart } from './RutinaPendiente';

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const sync = () => void syncNow().catch(() => undefined);

/** «hoy» o «el lunes 21 dic». */
const when = (date: string, today: string) =>
  date === today ? 'hoy' : `el ${DAYS[weekdayIndex(date)]!.toLowerCase()} ${formatShortDateEs(date)}`;

function DayPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const toggle = (d: string) => onChange(value.includes(d) ? value.replace(d, '') : [...value, d].sort().join(''));
  return (
    <fieldset class="program-days">
      <legend>Qué días</legend>
      <div class="chips">
        {DAYS.map((name, i) => {
          const d = String(i + 1),
            on = value.includes(d);
          return (
            <button key={d} type="button" class={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => toggle(d)}>
              {name}
            </button>
          );
        })}
      </div>
      <p class="muted field-hint">Lo mejor son 3 días, con uno de descanso entre ellos.</p>
    </fieldset>
  );
}

/** Programa activo: avance, siguiente sesión y botón para hacerla guiada. */
export function ActiveProgram({
  plan,
  program,
  busy,
  onArchive,
  onStart,
}: {
  plan: PlanRow;
  program: ProgramId;
  busy: boolean;
  onArchive: () => void;
  onStart: (href: string) => void;
}) {
  const today = todayLocal(),
    info = PROGRAMS[program];
  const [workouts, setWorkouts] = useState<WorkoutLite[] | null>(null);
  const [days, setDays] = useState(plan.program_days || DEFAULT_PROGRAM_DAYS);
  // Los días cambiados en otro teléfono llegan por la sincronización.
  useEffect(() => setDays(plan.program_days || DEFAULT_PROGRAM_DAYS), [plan.program_days]);
  const [picked, setPicked] = useState<number | null>(null);
  const [data, setData] = useState<{ workout: SuggestedWorkout; blocked: string | null } | null>(null);
  useEffect(() => {
    const read = () =>
      void planWorkouts(plan, today)
        .then(setWorkouts)
        .catch(() => setWorkouts([]));
    read();
    // Los entrenos hechos en otro teléfono llegan después de pintar.
    window.addEventListener(DATA_PULLED_EVENT, read);
    return () => window.removeEventListener(DATA_PULLED_EVENT, read);
  }, [plan.id, today]);
  const progress = workouts && programProgress(plan.id, program, workouts);
  const session = progress ? (picked ?? progress.next) : null;
  useEffect(() => {
    let off = false;
    if (session)
      void loadProgramSession(program, session, today)
        .then((d) => {
          if (!off) setData(d);
        })
        .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [program, session, today]);
  const guidedStart = useGuidedStart();
  if (!progress) return null;

  const doneToday = workouts.some((w) => !w.deleted_at && w.local_date === today && w.id.startsWith(`${plan.id}_s`));
  const nextDate = nextProgramDate(days, doneToday ? addDays(today, 1) : today);
  async function changeDays(v: string) {
    setDays(v);
    if (!v) return;
    // Sobre la fila de ahora: la de pantalla puede ir atrasada.
    const current = await localDb.table('plan').get(plan.id);
    await save('plan', { ...plan, ...current, program_days: v, days_per_week: v.length });
    void refreshLocalReminders();
    sync();
  }
  async function start() {
    if (!data || !session) return;
    await prepareProgramSession(plan, session, data.workout, today);
    onStart('/entreno/guiado');
  }

  return (
    <section class="card plan-active" aria-label={`Programa activo: ${plan.name}`}>
      {guidedStart.dialog}
      <div class="section-head">
        <h2>{plan.name}</h2>
        {session && (
          <span class="count-pill">
            Semana {programWeek(session)} de {info.weeks}
          </span>
        )}
      </div>
      <progress max={progress.total} value={progress.done} aria-label="Avance del programa" />
      <p class="muted">
        <span class="num">{progress.done}</span> de <span class="num">{progress.total}</span> sesiones · empezaste el{' '}
        {formatShortDateEs(plan.start_date)}
      </p>

      {!progress.next && (
        <p>
          <strong>¡Terminaste el programa!</strong> Archívalo para empezar otro.
        </p>
      )}
      {session && data && (
        <>
          <h3>
            Sesión {session} · ~{data.workout.estimated_duration_min} min
          </h3>
          {doneToday ? (
            <p>
              ✓ Ya hiciste la sesión de hoy.{' '}
              {nextDate ? `La siguiente toca ${when(nextDate, today)}.` : 'Descansa antes de la siguiente.'}
            </p>
          ) : (
            !isProgramDay(days, today) && (
              <p class="muted">
                Hoy no es día de programa.{nextDate ? ` Toca ${when(nextDate, today)}.` : ''} Puedes adelantarla si ayer
                descansaste.
              </p>
            )
          )}
          {progress.repeat && picked == null && (
            <p>La última vez se sintió muy dura. Repítela: así avanzas más seguro.</p>
          )}
          <p>{data.workout.rationale_es}</p>
          {data.workout.gym_exercises && (
            <ol class="sugg-ex-list">
              {data.workout.gym_exercises.map((ex) => (
                <li key={ex.exercise_id} class="sugg-ex-card">
                  <div class="sugg-ex-head">
                    <strong>{ex.name}</strong>
                    <span class="num">
                      {ex.sets} × {ex.exercise_id === 'ex_colgarse' ? spanEs(ex.reps) : ex.reps}
                    </span>
                  </div>
                  <ExerciseImages id={ex.exercise_id} name={ex.name} images={ex.images} />
                  <HowToSteps id={ex.exercise_id} name={ex.name} />
                  {ex.notes && <p class="sugg-note">{ex.notes}</p>}
                </li>
              ))}
            </ol>
          )}
          {data.blocked ? (
            <p class="error" role="status">
              {data.blocked}
            </p>
          ) : (
            <button
              type="button"
              class={doneToday ? 'btn full' : 'btn primary full'}
              disabled={busy}
              onClick={() => void guidedStart.start(data.workout, () => void start())}
            >
              <IconPlay size={17} />
              <span>Empezar sesión {session}</span>
            </button>
          )}
          <p class="muted">
            Para si sientes dolor en el pecho, mareo o falta de aire fuera de lo normal, y busca atención médica.
          </p>
        </>
      )}

      <details class="more">
        <summary>Cambiar días o sesión</summary>
        <DayPicker value={days} onChange={(v) => void changeDays(v)} />
        {!days && (
          <p class="error" role="alert">
            Elige al menos un día.
          </p>
        )}
        <label for="program-session">Sesión</label>
        <select
          id="program-session"
          value={String(session ?? '')}
          onChange={(e) => setPicked(Number((e.target as HTMLSelectElement).value) || null)}
        >
          {!session && <option value="">Programa terminado</option>}
          {Array.from({ length: progress.total }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              Sesión {n} · semana {programWeek(n)}
              {n === progress.next ? ' (sigue)' : ''}
            </option>
          ))}
        </select>
        <p class="muted field-hint">Si dejaste de entrenar más de dos semanas, repite una sesión anterior.</p>
        <button type="button" class="btn full" disabled={busy} onClick={onArchive}>
          Archivar programa
        </button>
      </details>
    </section>
  );
}

/** Programas para empezar desde cero. */
export function ProgramPicker({ hasPlan, onStarted }: { hasPlan: boolean; onStarted: () => void }) {
  const [chosen, setChosen] = useState<ProgramId | null>(null);
  const [days, setDays] = useState(DEFAULT_PROGRAM_DAYS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const opened = useRef<HTMLDivElement>(null);
  // Lo que se abre arriba empuja: lo elegido no debe quedar bajo la cabecera.
  useEffect(() => {
    opened.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen]);
  const today = todayLocal(),
    first = nextProgramDate(days, today);
  async function start() {
    if (!chosen || !days || busy) return;
    setBusy(true);
    setError('');
    try {
      await startProgram(chosen, days, todayLocal());
      setChosen(null);
      onStarted();
      sync();
    } catch {
      setError('No se pudo guardar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section class="card" aria-label="Programas para empezar">
      <h2>Programas para empezar</h2>
      {PROGRAM_IDS.map((id) => {
        const p = PROGRAMS[id];
        return (
          <div key={id} class="program-option" ref={chosen === id ? opened : undefined}>
            <h3>{p.name}</h3>
            <p>{p.goal}</p>
            <p class="muted">
              {p.weeks} semanas · 3 sesiones por semana · Necesitas: {p.needs}
            </p>
            <div class="program-first">
              <strong>Tu primer día · ~{programSession(id, 1).estimated_duration_min} min</strong>
              <ul>
                {programSteps(id, 1).map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            </div>
            {chosen === id ? (
              <>
                <DayPicker value={days} onChange={setDays} />
                {first && <p class="program-when">Empiezas {when(first, today)}.</p>}
                <p class="muted">
                  Si tienes una enfermedad del corazón, estás embarazada o llevas mucho sin moverte, consulta antes a un
                  profesional de la salud.
                </p>
                {hasPlan && <p>Tu plan actual se archivará.</p>}
                {error && (
                  <p class="error" role="alert">
                    {error}
                  </p>
                )}
                <button type="button" class="btn primary full" disabled={busy || !days} onClick={() => void start()}>
                  Empezar programa
                </button>
              </>
            ) : (
              <button type="button" class="btn full" onClick={() => setChosen(id)}>
                Elegir
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
