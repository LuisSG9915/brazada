import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { formatShortDateEs } from '../../shared/dates';
import type { SuggestedWorkout } from '../../shared/workout-templates';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import {
  asSummary,
  clearActive,
  continueHref,
  freezeState,
  isGuided,
  playerSteps,
  readActive,
  writeActive,
  type ActiveRoutine,
} from '../rutina-player';
import { unsafeItems } from '../../shared/suggestion-state';
import { loadLocalContext, localYesterdayMuscles } from '../local-context';
import { todayLocal } from '../today';

const setsText = (n: number) => `${n} ${n === 1 ? 'serie' : 'series'}`;

/** «8 de 16 series»; con calentamiento, cardio o tramos se cuentan pasos. */
function progressText({ draft, state }: ActiveRoutine): string {
  const steps = playerSteps(draft.workout);
  const total = steps.reduce((sum, s) => sum + s.sets, draft.skipped_sets ?? 0);
  return `${state.logged.length} de ${total} ${steps.some((s) => s.block) ? 'pasos' : 'series'}`;
}

/** Lee la rutina a medias; null si no hay o si todavía no se hizo ninguna serie, ni segundos de un tramo de carrera. */
async function pendingRoutine(): Promise<ActiveRoutine | null> {
  const row = await readActive().catch(() => null);
  if (!row) return null;
  const leg = playerSteps(row.draft.workout)[row.state.exIdx];
  const legStarted =
    row.state.phase === 'work' &&
    leg?.block === 'intervalo' &&
    freezeState(row.state, row.savedAtMs, Date.now()).timedLeft < leg.reps;
  return row.state.logged.length > 0 || legStarted ? row : null;
}

const listEs = (names: string[]) => new Intl.ListFormat('es', { type: 'conjunction' }).format(names);

/** Lo que falta por hacer y hoy no conviene: la rutina no se cambia sola, pero la persona debe saberlo. */
async function unsafePending({ draft, state }: ActiveRoutine): Promise<string[]> {
  const today = todayLocal();
  const { readiness, constraints, catalog, ownExercises } = await loadLocalContext(
    today,
    await localYesterdayMuscles(today),
  );
  const bad = new Set(unsafeItems(draft.workout, readiness, constraints, [...catalog, ...ownExercises]).exercise_ids);
  const left = playerSteps(draft.workout).slice(state.phase === 'summary' ? Infinity : state.exIdx);
  return [...new Set(left.filter((s) => bad.has(s.exercise_id)).map((s) => s.name))];
}

/** Tarjeta para retomar la rutina guiada que quedó a medias. */
export function ContinuarRutina() {
  const [row, setRow] = useState<ActiveRoutine | null>(null);
  const [unsafe, setUnsafe] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void pendingRoutine().then(async (r) => {
      if (!active) return;
      setRow(r);
      const names = r ? await unsafePending(r).catch(() => []) : [];
      if (active) setUnsafe(names);
    });
    return () => {
      active = false;
    };
  }, []);
  if (!row) return null;
  const { date, workout } = row.draft;
  return (
    <a class="card week-link" href={continueHref(row.draft)}>
      <strong>
        Continuar rutina · <span class="num">{progressText(row)}</span>
      </strong>
      <span class="muted">
        {workout.title}
        {date && date !== todayLocal() ? ` · ${formatShortDateEs(date)}` : ''} →
      </span>
      {unsafe.length > 0 && (
        <span>
          Hoy no conviene: {listEs(unsafe)}.{' '}
          {unsafe.length === 1 ? 'Puedes saltarlo o cambiarlo.' : 'Puedes saltarlos o cambiarlos.'}
        </span>
      )}
    </a>
  );
}

/**
 * Antes de empezar una rutina guiada: si hay otra con series sin guardar, pregunta qué hacer con ella.
 * `go` se llama solo cuando ya se puede empezar.
 */
export function useGuidedStart() {
  const { route } = useLocation();
  const [asked, setAsked] = useState<{ row: ActiveRoutine; go: () => void } | null>(null);
  async function start(workout: SuggestedWorkout, go: () => void) {
    if (isGuided(workout)) {
      const row = await pendingRoutine();
      if (row) {
        setAsked({ row, go });
        return;
      }
      await clearActive().catch(() => undefined);
    }
    go();
  }
  const close = () => setAsked(null);
  const dialog = asked && (
    <PendingDialog
      row={asked.row}
      onClose={close}
      onContinue={() => {
        close();
        route(continueHref(asked.row.draft));
      }}
      onReview={async () => {
        await writeActive(asSummary(asked.row));
        close();
        route(continueHref(asked.row.draft));
      }}
      onRestart={async () => {
        await clearActive();
        close();
        asked.go();
      }}
    />
  );
  return { start, dialog };
}

function PendingDialog({
  row,
  onClose,
  onContinue,
  onReview,
  onRestart,
}: {
  row: ActiveRoutine;
  onClose: () => void;
  onContinue: () => void;
  onReview: () => Promise<void>;
  onRestart: () => Promise<void>;
}) {
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  const [failed, setFailed] = useState(false);
  const run = (action: () => Promise<void>) => () => {
    action().catch(() => setFailed(true));
  };
  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label="Tienes una rutina a medias"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Tienes una rutina a medias</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <p>
          <strong>{row.draft.workout.title}</strong>: llevas <span class="num">{progressText(row)}</span> sin guardar.
        </p>
        {failed && (
          <p class="error" role="alert">
            No se pudo leer el teléfono. Intenta de nuevo.
          </p>
        )}
        <button type="button" class="btn primary full" onClick={onContinue}>
          Continuar esa rutina
        </button>
        <button type="button" class="btn full" onClick={run(onReview)}>
          Terminarla y guardar
        </button>
        <button type="button" class="link alert" onClick={run(onRestart)}>
          Empezar de nuevo y borrar {row.state.logged.length ? setsText(row.state.logged.length) : 'esa'}
        </button>
      </div>
    </div>
  );
}
