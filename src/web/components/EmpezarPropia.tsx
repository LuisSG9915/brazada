import { useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import type { SuggestedWorkout } from '../../shared/workout-templates';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { unsafeToday, withoutExercises } from '../own-routine';
import { saveDraft } from '../picked-session';
import { todayLocal } from '../today';
import { useGuidedStart } from './RutinaPendiente';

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
  const start = (build: () => Promise<SuggestedWorkout | null>) =>
    run(build, async (w) => {
      const bad = await unsafeToday(w);
      if (bad.length) setAsked({ workout: w, bad });
      else await play(w);
    });
  /** Ya la hizo: al registro a mano del día que está viendo, con todo escrito. */
  const register = (build: () => Promise<SuggestedWorkout | null>, date: string) =>
    run(build, (w) => open(w, `/entreno/nuevo?draft=1${date !== todayLocal() ? `&date=${date}` : ''}`, date));

  const pick = (w: SuggestedWorkout) => {
    setAsked(null);
    void play(w);
  };
  const dialog = (
    <>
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
  return { start, register, dialog };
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
