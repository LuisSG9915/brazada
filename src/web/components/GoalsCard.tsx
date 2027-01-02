import { useEffect, useState } from 'preact/hooks';
import { DATA_PULLED_EVENT } from '../sync-status';
import type { GoalsState, GoalView } from '../db/goals';
import { loadGoals } from '../db/goals';
import { fmtGoalDate, fmtGoalValue, goalEnd, goalStatus, goalTitle } from '../goal-format';
import { syncNow } from '../db/sync';
import { todayLocal } from '../today';
import { WEIGHT_EVENT } from './WeightForm';

/** Lee las metas y las vuelve a leer cuando cambia `version` o se guarda un peso. */
export function useGoals(version?: unknown): {
  state: GoalsState | null;
  reached: GoalView[];
  reload: () => Promise<void>;
} {
  const [state, setState] = useState<GoalsState | null>(null);
  const [reached, setReached] = useState<GoalView[]>([]);
  async function reload() {
    try {
      const next = await loadGoals(todayLocal());
      setState(next);
      if (next.justReached.length) {
        // Dos lecturas a la vez no celebran dos veces.
        setReached((cur) => [...cur, ...next.justReached.filter((n) => !cur.some((c) => c.goal.id === n.goal.id))]);
        void syncNow().catch(() => undefined);
      }
    } catch {
      /* base local no disponible: se queda lo último leído */
    }
  }
  useEffect(() => {
    void reload();
  }, [version]);
  useEffect(() => {
    const on = () => void reload();
    window.addEventListener(WEIGHT_EVENT, on);
    window.addEventListener(DATA_PULLED_EVENT, on);
    return () => {
      window.removeEventListener(WEIGHT_EVENT, on);
      window.removeEventListener(DATA_PULLED_EVENT, on);
    };
  }, []);
  return { state, reached, reload };
}

export function GoalsReached({ goals }: { goals: GoalView[] }) {
  return (
    <div class="goals-reached" role="status">
      {goals.map((v) => (
        <p key={v.goal.id} class="status-ok">
          <span>
            <strong>¡Meta cumplida!</strong> {goalTitle(v)}
          </span>
        </p>
      ))}
    </div>
  );
}

/** Avance de una meta. `detail` añade el recorrido, la fecha y el ritmo estimado. */
export function GoalRow({ view, week, detail = false }: { view: GoalView; week: number; detail?: boolean }) {
  const { goal, progress } = view;
  const today = todayLocal();
  const title = goalTitle(view);
  return (
    <div class="goal-row">
      <strong>{title}</strong>
      <progress max={100} value={Math.round(progress.pct * 100)} aria-label={`Avance: ${title}`} />
      {detail && (
        <div class="goal-ends muted" aria-hidden="true">
          <span>{fmtGoalValue(goal.kind, goal.start_value)}</span>
          <span>{fmtGoalValue(goal.kind, goalEnd(goal))}</span>
        </div>
      )}
      <p class="muted">
        {goalStatus(view, week)}
        {goal.kind === 'weight' && progress.current !== goal.start_value ? ' (promedio de 7 días)' : ''}
      </p>
      {detail && (goal.target_date || progress.eta) && (
        <p class="muted">
          {[
            goal.target_date && `Fecha: ${fmtGoalDate(goal.target_date, today)}`,
            progress.eta && `A este ritmo: ${fmtGoalDate(progress.eta, today)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </div>
  );
}

/** Metas medibles en Hoy (`compact`: sin metas no se pinta) y en Progreso. */
export function GoalsCard({ compact = false, version }: { compact?: boolean; version?: unknown }) {
  const { state, reached } = useGoals(version);
  if (!state || (compact && !state.active.length && !reached.length)) return null;
  return (
    <section class="card goals-card" aria-label="Tus metas">
      <h2>Tus metas</h2>
      <GoalsReached goals={reached} />
      {state.active.map((v) => (
        <GoalRow key={v.goal.id} view={v} week={state.week} detail={!compact} />
      ))}
      {!state.active.length && !reached.length && (
        <p class="muted">Ponte una meta con cifra y mira cómo avanzas con lo que ya registras.</p>
      )}
      <a class="btn full" href={compact ? '/metas?desde=hoy' : '/metas'}>
        {state.active.length || state.done.length ? 'Ver y cambiar metas' : 'Crear una meta'}
      </a>
    </section>
  );
}
