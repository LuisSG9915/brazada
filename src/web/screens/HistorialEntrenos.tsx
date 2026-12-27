import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import { groupByMonth, sportOf, workoutName, type HistorySport, type WorkoutRow } from '../../shared/exercise-library';
import { ACTIVITY_LABEL } from '../../shared/workout-metrics';
import { navigateBack } from '../back';
import { useActionToast } from '../components/ActionToast';
import { IconBack } from '../components/Icons';
import { MismoEntreno, useWatchQuestions } from '../components/MismoEntreno';
import { WorkoutSets } from '../components/WorkoutSets';
import { syncNow } from '../db/sync';
import { loadWorkouts } from '../picked-session';
import { useWorkoutActions } from '../use-workout-actions';
import { distanceLabel } from '../units';
import { ChipGroup } from './Ejercicio';

const KIND: Record<string, string> = { swim: 'Natación', gym: 'Ejercicios' };
const FILTERS: [HistorySport | '', string][] = [
  ['', 'Todos'],
  ['alberca', 'Alberca'],
  ['pesas', 'Pesas'],
  ['cardio', 'Cardio'],
];
const MONTHS = 3;

export function monthLabel(month: string): string {
  const s = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-15T00:00:00Z`),
  );
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function HistorialEntrenos() {
  const [rows, setRows] = useState<WorkoutRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sport, setSport] = useState<HistorySport | ''>('');
  const [shown, setShown] = useState(MONTHS);
  const toast = useActionToast();
  const { actions, drop, dialog } = useWorkoutActions(toast.show);
  const load = () =>
    loadWorkouts()
      .then(setRows)
      .catch(() => setFailed(true));
  const changed = () => {
    void syncNow().catch(() => undefined);
    return load();
  };
  useEffect(() => {
    void load();
  }, []);
  const sameAs = useWatchQuestions(rows);
  const months = groupByMonth(rows ?? [], sport || null);

  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack('/entreno/sugerido')} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Historial</h1>
        </div>
      </header>
      <ChipGroup
        label="Deporte"
        options={FILTERS}
        value={sport}
        onPick={(v) => {
          setSport(v);
          setShown(MONTHS);
        }}
      />
      {months.length > MONTHS && (
        <div>
          <label for="hist-mes">Ir a un mes</label>
          <select
            id="hist-mes"
            value=""
            onChange={(e) => {
              const i = months.findIndex((m) => m.month === (e.target as HTMLSelectElement).value);
              if (i < 0) return;
              setShown((n) => Math.max(n, i + 1));
              requestAnimationFrame(() =>
                document.getElementById(`m-${months[i]!.month}`)?.scrollIntoView({ block: 'start' }),
              );
            }}
          >
            <option value="">Elegir…</option>
            {months.map((m) => (
              <option key={m.month} value={m.month}>
                {monthLabel(m.month)}
              </option>
            ))}
          </select>
        </div>
      )}
      {failed && (
        <p class="error" role="alert">
          No se pudo leer tu historial. Cierra la app y vuelve a abrirla.
        </p>
      )}
      {rows && months.length === 0 && (
        <p class="muted" role="status">
          Aún no hay entrenos aquí.{' '}
          <a class="link" href="/entreno/nuevo">
            Registrar entreno
          </a>
        </p>
      )}
      {months.slice(0, shown).map((m) => (
        <section key={m.month} aria-labelledby={`m-${m.month}`}>
          <div class="section-head">
            <h2 id={`m-${m.month}`}>{monthLabel(m.month)}</h2>
            <span class="muted num">
              {m.totals.sessions} {m.totals.sessions === 1 ? 'sesión' : 'sesiones'} ·{' '}
              {m.totals.minutes.toLocaleString('es-MX')} min
            </span>
          </div>
          <ul class="workouts">
            {m.rows.map((w) => {
              const label = workoutName(w) ?? ((w.activity && ACTIVITY_LABEL[w.activity]) || KIND[w.kind] || 'Entreno');
              return (
                <li key={w.id} class="workout-row">
                  <strong>{label}</strong>
                  <div class="muted num">
                    {[
                      formatShortDateEs(w.local_date),
                      w.distance_m ? distanceLabel(w.distance_m, sportOf(w) === 'alberca') : null,
                      `${Math.round(w.duration_min)} min`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {sameAs.has(w.id) && (
                    <MismoEntreno
                      id={w.id}
                      label={label}
                      watches={sameAs.get(w.id)!}
                      onChange={changed}
                      show={toast.show}
                    />
                  )}
                  <WorkoutSets workoutId={w.id} actions={actions} />
                  <div class="item-row">
                    <a
                      class="link"
                      href={`/entreno/editar/${w.id}?desde=historial`}
                      aria-label={`Corregir ${label}, ${formatShortDateEs(w.local_date)}`}
                    >
                      Corregir
                    </a>
                    <button
                      type="button"
                      class="link alert"
                      aria-label={`Quitar ${label}, ${formatShortDateEs(w.local_date)}`}
                      onClick={() =>
                        void drop(w.id, label, changed).catch(() => toast.show('No se pudo quitar. Intenta de nuevo.'))
                      }
                    >
                      Quitar
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {months.length > shown && (
        <button type="button" class="btn full" onClick={() => setShown(shown + MONTHS)}>
          Ver meses anteriores
        </button>
      )}
      {dialog}
      {toast.node}
    </main>
  );
}
