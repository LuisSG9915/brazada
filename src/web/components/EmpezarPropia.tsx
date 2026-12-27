import { useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { SuggestedWorkout } from '../../shared/workout-templates';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { replaceExercise } from '../../shared/exercise-swap';
import { missingToday, unsafeToday, withoutExercises, type MissingItem } from '../own-routine';
import { saveDraft } from '../picked-session';
import { todayLocal } from '../today';
import { PLACES, fixedPlace, lastPlace, savePlace, type Place } from '../training-place';
import { useGuidedStart } from './RutinaPendiente';
import { SwapExercise } from './SwapExercise';

type Build = (place: Place) => Promise<SuggestedWorkout | null>;

const listEs = (names: string[]) => new Intl.ListFormat('es', { type: 'conjunction' }).format(names);

/**
 * Empieza hoy (o registra) una rutina que eligió la persona: un entreno anterior o una rutina propia.
 * Lo que hoy no conviene se avisa y ella decide. Una instancia por pantalla.
 */
export function useOwnStart(onError: (msg: string) => void) {
  const { route } = useLocation();
  const guided = useGuidedStart();
  const [asked, setAsked] = useState<{
    workout: SuggestedWorkout;
    bad: { exercise_id: string; name: string }[];
  } | null>(null);
  const [short, setShort] = useState<{ workout: SuggestedWorkout; missing: MissingItem[] } | null>(null);
  /** Falta decir dónde: guarda qué hacer con la respuesta. */
  const [asking, setAsking] = useState<((p: Place) => void) | null>(null);
  const busy = useRef(false);

  async function open(w: SuggestedWorkout, href: string, date = todayLocal()) {
    try {
      await saveDraft(date, w, w.estimated_duration_min);
      route(href);
    } catch {
      onError('No se pudo preparar la rutina. Intenta de nuevo.');
    }
  }
  const play = (w: SuggestedWorkout) => guided.start(w, () => void open(w, '/entreno/guiado'));

  async function run(build: () => Promise<SuggestedWorkout | null>, then: (w: SuggestedWorkout) => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try {
      const w = await build();
      if (!w) throw new Error('sin_ejercicios');
      await then(w);
    } catch {
      onError('No se pudo preparar la rutina. Intenta de nuevo.');
    } finally {
      busy.current = false;
    }
  }
  /** Primero el equipo y después los avisos de hoy: al cambiar un ejercicio puede dejar de haber aviso. */
  async function checkGear(w: SuggestedWorkout) {
    const missing = await missingToday(w);
    if (missing.length) setShort({ workout: w, missing });
    else {
      setShort(null);
      await checkToday(w);
    }
  }
  async function checkToday(w: SuggestedWorkout) {
    const bad = await unsafeToday(w);
    if (bad.length) setAsked({ workout: w, bad });
    else await play(w);
  }
  /** Los pesos dependen del lugar: se pregunta antes de armar. */
  function withPlace(then: (p: Place) => void) {
    const fixed = fixedPlace();
    if (fixed) then(fixed);
    else setAsking(() => then);
  }
  const start = (build: Build) => withPlace((p) => void run(() => build(p), checkGear));
  /** Un entreno anterior ya dice dónde se hizo. */
  const repeat = (build: () => Promise<SuggestedWorkout | null>) => run(build, checkGear);
  /** Ya la hizo: al registro a mano del día que está viendo, con todo escrito. */
  const register = (build: Build, date: string) =>
    withPlace(
      (p) =>
        void run(
          () => build(p),
          (w) => open(w, `/entreno/nuevo?draft=1${date !== todayLocal() ? `&date=${date}` : ''}`, date),
        ),
    );

  const pick = (w: SuggestedWorkout) => {
    setAsked(null);
    void play(w);
  };
  const dialog = (
    <>
      {asking && (
        <PlaceDialog
          onClose={() => setAsking(null)}
          onPick={(p) => {
            savePlace(p);
            setAsking(null);
            asking(p);
          }}
        />
      )}
      {short && (
        <GearDialog
          {...short}
          onClose={() => setShort(null)}
          onChange={(w) => void run(async () => w, checkGear)}
          onAnyway={() => {
            setShort(null);
            void run(async () => short.workout, checkToday);
          }}
        />
      )}
      {asked && (
        <UnsafeDialog
          names={asked.bad.map((b) => b.name)}
          onClose={() => setAsked(null)}
          onWithout={
            asked.bad.length < (asked.workout.gym_exercises?.length ?? 0)
              ? () =>
                  pick(
                    withoutExercises(
                      asked.workout,
                      asked.bad.map((b) => b.exercise_id),
                    ),
                  )
              : undefined
          }
          onAnyway={() => pick(asked.workout)}
        />
      )}
      {guided.dialog}
    </>
  );
  return { start, repeat, register, dialog };
}

function PlaceDialog({ onPick, onClose }: { onPick: (p: Place) => void; onClose: () => void }) {
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label="¿Casa o gimnasio?"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>¿Casa o gimnasio?</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <p>En casa usamos solo los pesos que tienes.</p>
        {PLACES.map(([p, label]) => (
          <button
            key={p}
            type="button"
            class={p === lastPlace() ? 'btn primary full' : 'btn full'}
            onClick={() => onPick(p)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Nada se quita solo: dice qué falta y deja cambiar cada ejercicio. */
function GearDialog({
  workout,
  missing,
  onChange,
  onAnyway,
  onClose,
}: {
  workout: SuggestedWorkout;
  missing: MissingItem[];
  onChange: (w: SuggestedWorkout) => void;
  onAnyway: () => void;
  onClose: () => void;
}) {
  const [swap, setSwap] = useState<number | null>(null);
  const ref = useDialogFocus(swap == null, onClose);
  useBackHandler(swap == null, onClose);
  const current = swap == null ? undefined : workout.gym_exercises![swap];
  if (current)
    return (
      <SwapExercise
        date={todayLocal()}
        workout={workout}
        current={current}
        left={current.sets}
        onClose={() => setSwap(null)}
        onPick={(next) => {
          setSwap(null);
          onChange(replaceExercise(workout, swap!, next));
        }}
      />
    );
  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label="Te falta equipo"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Te falta equipo</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <ul class="workouts">
          {missing.map((m) => (
            <li key={m.index} class="workout-row">
              <strong>{m.name}</strong>
              <div class="muted">Te falta: {listEs(m.missing)}</div>
              <button type="button" class="btn" aria-label={`Cambiar ${m.name}`} onClick={() => setSwap(m.index)}>
                Cambiar
              </button>
            </li>
          ))}
        </ul>
        <button type="button" class="btn full" onClick={onAnyway}>
          Empezar igual
        </button>
      </div>
    </div>
  );
}

function UnsafeDialog({
  names,
  onClose,
  onWithout,
  onAnyway,
}: {
  names: string[];
  onClose: () => void;
  onWithout?: () => void;
  onAnyway: () => void;
}) {
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label="Hoy no conviene todo"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Hoy no conviene todo</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <p>Por tus avisos de hoy, mejor evita: {listEs(names)}.</p>
        {onWithout && (
          <button type="button" class="btn primary full" onClick={onWithout}>
            Empezar sin {names.length === 1 ? 'ese' : 'ellos'}
          </button>
        )}
        <button type="button" class="btn full" onClick={onAnyway}>
          Empezar igual
        </button>
      </div>
    </div>
  );
}
