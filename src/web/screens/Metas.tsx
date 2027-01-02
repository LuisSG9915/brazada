import { useEffect, useRef, useState } from 'preact/hooks';
import { MEASURES } from '../../shared/body-measures';
import { parseMmSs } from '../../shared/css';
import { addDays, formatShortDateEs, localDate } from '../../shared/dates';
import { MAX_ACTIVE_GOALS, isBodyGoal, type GoalKind } from '../../shared/goals';
import { isTimedExercise } from '../../shared/progression';
import { lengthIn, lengthUnit, weightIn, weightUnit } from '../../shared/units';
import { parentRouteFor, navigateBack } from '../back';
import { GoalRow, GoalsReached, useGoals } from '../components/GoalsCard';
import { WeekGoalsEditor } from '../components/WeekGoalsCard';
import { mondayOf } from '../../shared/tdee';
import { IconBack } from '../components/Icons';
import { Sheet } from '../components/Sheet';
import { createGoal, moveGoalDate, previewStart, type GoalInput, type GoalView } from '../db/goals';
import { localDb, remove } from '../db/local';
import { syncNow } from '../db/sync';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { isGentleMode } from '../gentle-mode';
import { fmtGoalValue, goalTitle, paceIn } from '../goal-format';
import { getUserTz, todayLocal } from '../today';
import { getUnits, swimToM, swimUnit } from '../units';

const KINDS: [GoalKind, string][] = [
  ['strength', 'Fuerza en un ejercicio'],
  ['weekly', 'Entrenos por semana'],
  ['swim_distance', 'Distancia nadando'],
  ['swim_pace', 'Ritmo nadando'],
  ['weight', 'Peso corporal'],
  ['measure', 'Medida corporal'],
];

const num = (s: string) => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() && Number.isFinite(n) ? n : null;
};
const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
const sync = () => void syncNow().catch(() => undefined);

/** Texto escrito → cifra guardada (kg, cm, m, s/100 m), o null. */
function toStored(kind: GoalKind, text: string): number | null {
  if (kind === 'swim_pace') {
    const s = parseMmSs(text);
    return s == null ? null : Math.round(paceIn(s) * 10) / 10;
  }
  const n = num(text);
  if (n == null) return null;
  if (kind === 'weight' || kind === 'strength') return weightIn(n, getUnits());
  if (kind === 'measure') return lengthIn(n, getUnits());
  return kind === 'swim_distance' ? swimToM(n) : n;
}

function NewGoal({ onCreated }: { onCreated: () => Promise<void> }) {
  const units = getUnits();
  const kinds = isGentleMode() ? KINDS.filter(([k]) => !isBodyGoal(k)) : KINDS;
  const [kind, setKind] = useState<GoalKind>('strength');
  const [metric, setMetric] = useState<string>(MEASURES[0].key);
  const [exercise, setExercise] = useState('');
  const [exercises, setExercises] = useState<{
    mine: { id: string; name: string }[];
    rest: { id: string; name: string }[];
  }>({ mine: [], rest: [] });
  const [value, setValue] = useState('');
  const [reps, setReps] = useState('5');
  const [weeks, setWeeks] = useState('4');
  const [date, setDate] = useState('');
  const [start, setStart] = useState<string>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // El estado llega tarde para un segundo toque seguido.
  const sending = useRef(false);

  useEffect(() => {
    let off = false;
    const read = async () => {
      const [list, sets] = await Promise.all([localDb.exercises.toArray(), localDb.table('gym_set').toArray()]);
      const used = new Set(sets.filter((s) => !s.deleted_at && s.weight_kg).map((s) => s.exercise_id));
      const items = list
        .filter((x) => !x.archived)
        .map((x) => ({ id: x.id, name: String(x.name) }))
        .filter((x) => !isTimedExercise(x))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
      if (!off) setExercises({ mine: items.filter((x) => used.has(x.id)), rest: items.filter((x) => !used.has(x.id)) });
    };
    void read()
      .then(() => refreshExerciseCatalog())
      .then(read)
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, []);

  const target = toStored(kind, value);
  const input: GoalInput = {
    kind,
    target_value: target ?? 0,
    target_date: date || null,
    metric: kind === 'measure' ? metric : null,
    exercise_id: kind === 'strength' ? exercise : null,
    target_reps: kind === 'strength' ? num(reps) : null,
    target_weeks: kind === 'weekly' ? num(weeks) : null,
  };

  // Punto de partida a la vista antes de crear.
  useEffect(() => {
    let off = false;
    setStart('');
    if (kind === 'weekly' || (kind === 'strength' && !exercise)) return;
    void previewStart({ ...input, target_value: target ?? 1000 }, todayLocal())
      .then((v) => {
        if (off) return;
        setStart(
          v == null
            ? 'Aún no hay un registro de partida.'
            : v === 0
              ? 'Sin registros en los últimos 90 días: partes de cero.'
              : `Partes de ${fmtGoalValue(kind, v)}${isBodyGoal(kind) ? ', tu último registro' : ', tu mejor marca de los últimos 90 días'}.`,
        );
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [kind, metric, exercise, reps]);

  async function submit(e: Event) {
    e.preventDefault();
    if (sending.current) return;
    setError('');
    if (kind === 'strength' && !exercise) {
      setError('Elige un ejercicio.');
      return;
    }
    if (target == null) {
      setError(kind === 'swim_pace' ? 'Escribe el ritmo como 2:05.' : 'Escribe la cifra de tu meta.');
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      await createGoal(input, todayLocal());
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
      sending.current = false;
      setBusy(false);
    }
  }

  const valueLabel: Record<GoalKind, string> = {
    strength: `Peso (${weightUnit(units)})`,
    weight: `Peso (${weightUnit(units)})`,
    measure: `Medida (${lengthUnit(units)})`,
    swim_distance: `Distancia en una sesión (${swimUnit()})`,
    swim_pace: `Ritmo por 100 ${swimUnit()} (min:s)`,
    weekly: 'Entrenos por semana',
  };
  const options = (list: { id: string; name: string }[]) =>
    list.map((x) => (
      <option key={x.id} value={x.id}>
        {x.name}
      </option>
    ));

  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <label for="goal-kind">Qué quieres lograr</label>
      <select
        id="goal-kind"
        value={kind}
        onChange={(e) => {
          setKind(val(e) as GoalKind);
          setValue('');
          setError('');
        }}
      >
        {kinds.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      {kind === 'measure' && (
        <>
          <label for="goal-metric">Medida</label>
          <select id="goal-metric" value={metric} onChange={(e) => setMetric(val(e))}>
            {MEASURES.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </>
      )}
      {kind === 'strength' && (
        <>
          <label for="goal-exercise">Ejercicio</label>
          <select id="goal-exercise" value={exercise} onChange={(e) => setExercise(val(e))}>
            <option value="">Elige un ejercicio</option>
            {exercises.mine.length > 0 && <optgroup label="Los que ya registras">{options(exercises.mine)}</optgroup>}
            <optgroup label={exercises.mine.length ? 'Los demás' : 'Ejercicios'}>{options(exercises.rest)}</optgroup>
          </select>
        </>
      )}
      <label for="goal-value">{valueLabel[kind]}</label>
      <input
        id="goal-value"
        type="text"
        inputMode={kind === 'swim_pace' ? 'text' : 'decimal'}
        autocomplete="off"
        value={value}
        placeholder={kind === 'swim_pace' ? '2:05' : undefined}
        onInput={(e) => setValue(val(e))}
      />
      {kind === 'strength' && (
        <>
          <label for="goal-reps">Repeticiones seguidas</label>
          <input
            id="goal-reps"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={reps}
            onInput={(e) => setReps(val(e))}
          />
        </>
      )}
      {kind === 'weekly' && (
        <>
          <label for="goal-weeks">Durante cuántas semanas</label>
          <input
            id="goal-weeks"
            type="number"
            inputMode="numeric"
            min={1}
            max={52}
            value={weeks}
            onInput={(e) => setWeeks(val(e))}
          />
        </>
      )}
      {start && <p class="muted">{start}</p>}
      <label for="goal-date">Fecha (opcional)</label>
      <input id="goal-date" type="date" min={addDays(todayLocal(), 1)} value={date} onInput={(e) => setDate(val(e))} />
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" class="btn primary full" disabled={busy}>
        Crear meta
      </button>
    </form>
  );
}

function ActiveGoal({ view, week, onChange }: { view: GoalView; week: number; onChange: () => void }) {
  const { goal, progress } = view;
  const [mode, setMode] = useState<'' | 'date' | 'remove'>('');
  const [date, setDate] = useState(goal.target_date ?? '');
  const [error, setError] = useState('');
  const id = `goal-date-${goal.id}`;

  async function saveDate(e: Event) {
    e.preventDefault();
    setError('');
    try {
      await moveGoalDate(goal.id, date || null, todayLocal());
      setMode('');
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
    }
  }

  return (
    <section class="card" aria-label={goalTitle(view)}>
      <GoalRow view={view} week={week} detail />
      {progress.late && mode === '' && <p class="muted">Puede que necesites más tiempo. Si quieres, mueve la fecha.</p>}
      {mode === 'date' && (
        <form noValidate onSubmit={(e) => void saveDate(e)}>
          <label for={id}>Nueva fecha (vacía: sin fecha)</label>
          <input id={id} type="date" min={addDays(todayLocal(), 1)} value={date} onInput={(e) => setDate(val(e))} />
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <div class="goal-actions">
            <button type="submit" class="btn primary">
              Guardar fecha
            </button>
            <button
              type="button"
              class="btn"
              onClick={() => {
                setMode('');
                setError('');
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
      {mode === 'remove' && (
        <div class="goal-actions" role="group" aria-label="Confirmar">
          <button type="button" class="btn" onClick={() => void remove('goal', goal.id).then(onChange)}>
            Sí, quitar meta
          </button>
          <button type="button" class="btn" onClick={() => setMode('')}>
            Conservar
          </button>
        </div>
      )}
      {mode === '' && (
        <div class="goal-actions">
          <button type="button" class="btn" onClick={() => setMode('date')}>
            {goal.target_date ? 'Mover la fecha' : 'Poner fecha'}
          </button>
          <button type="button" class="btn" onClick={() => setMode('remove')}>
            Quitar
          </button>
        </div>
      )}
    </section>
  );
}

/** Crear, ajustar y revisar metas medibles. El avance sale de los registros (shared/goals.ts). */
export function Metas() {
  const { state, reached, reload } = useGoals();
  // Trae primero lo que haya en la cuenta (otro teléfono pudo crear o cumplir una meta).
  useEffect(() => {
    void syncNow()
      .then(reload)
      .catch(() => undefined);
  }, []);
  // Hoy enlaza a /metas#semana.
  const ready = state !== null;
  useEffect(() => {
    if (ready && location.hash === '#semana') document.getElementById('semana')?.scrollIntoView?.({ block: 'start' });
  }, [ready]);
  const [creating, setCreating] = useState(false);
  const changed = () => {
    void reload();
    sync();
  };
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href={parentRouteFor('/metas', location.search)}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack(parentRouteFor('/metas', location.search));
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Tus metas</h1>
        </div>
      </header>
      <GoalsReached goals={reached} />
      {state && (
        <>
          {!state.active.length && (
            <p class="card muted">Aún no tienes metas activas. Ponte una con cifra y mira cómo avanzas.</p>
          )}
          {state.active.map((v) => (
            <ActiveGoal key={v.goal.id} view={v} week={state.week} onChange={changed} />
          ))}
          {state.active.length < MAX_ACTIVE_GOALS ? (
            <button type="button" class="btn primary full" onClick={() => setCreating(true)}>
              Nueva meta
            </button>
          ) : (
            <p class="card muted">
              Tienes {MAX_ACTIVE_GOALS} metas activas, el máximo. Quita una o cúmplela para crear otra.
            </p>
          )}
          <section id="semana" class="card" aria-label="Metas de esta semana">
            <h2>Esta semana</h2>
            <WeekGoalsEditor week={mondayOf(todayLocal())} today={todayLocal()} />
          </section>
          {state.done.length > 0 && (
            <section class="card" aria-label="Metas cumplidas">
              <h2>Cumplidas</h2>
              <ul class="goals-done">
                {state.done.map((v) => (
                  <li key={v.goal.id}>
                    ✓ {goalTitle(v)}{' '}
                    <span class="muted">· {formatShortDateEs(localDate(v.goal.completed_at!, getUserTz()))}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {creating && (
            <Sheet title="Nueva meta" onClose={() => setCreating(false)}>
              <NewGoal
                onCreated={async () => {
                  await reload();
                  sync();
                  setCreating(false);
                }}
              />
            </Sheet>
          )}
        </>
      )}
    </main>
  );
}
