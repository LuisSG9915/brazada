import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { mondayOf } from '../../shared/tdee';
import { fmtVolume } from '../../shared/units';
import {
  MAX_WEEK_GOALS,
  THRESHOLD_RANGE,
  WEEK_GOAL_TEXT_MAX,
  isFoodWeekGoal,
  type WeekGoal,
  type WeekGoalKind,
} from '../../shared/week-goals';
import { syncNow } from '../db/sync';
import {
  addWeekGoal,
  importLegacyGoals,
  loadWeekGoals,
  removeWeekGoal,
  suggestedThreshold,
  toggleWeekGoal,
  type WeekGoalInput,
  type WeekGoalView,
} from '../db/week-goals';
import { isGentleMode } from '../gentle-mode';
import { getUnits } from '../units';
import { DATA_PULLED_EVENT } from '../sync-status';
import { WEEK_GOALS_EVENT, legacyGoals, takeLegacyGoals } from '../week-notes';
import { Sheet } from './Sheet';

const sync = () => void syncNow().catch(() => undefined);
const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

export function weekGoalTitle(g: WeekGoal): string {
  const n = g.target ?? 0;
  if (g.kind === 'workouts') return many(n, 'entreno', 'entrenos');
  if (g.kind === 'complete_days') return `${many(n, 'día', 'días')} con todo lo que comes registrado`;
  if (g.kind === 'protein_days') return `${many(n, 'día', 'días')} con ${g.threshold} g de proteína`;
  if (g.kind === 'water_days')
    return `${many(n, 'día', 'días')} con ${fmtVolume(g.threshold ?? 0, getUnits())} de agua`;
  if (g.kind === 'sleep_nights') return `${many(n, 'noche', 'noches')} de ${g.threshold} h o más`;
  return g.text ?? '';
}

/** Las metas de la semana y cómo releerlas: quien acaba de cambiar algo puede esperar a verlo. */
function useWeekGoals(week: string, today: string, version?: unknown): [WeekGoalView[] | null, () => Promise<void>] {
  const [views, setViews] = useState<WeekGoalView[] | null>(null);
  // Solo vale la última lectura pedida: una anterior que tarde no la pisa.
  const asked = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const v = await loadWeekGoals(week, today);
      if (mine === asked.current) setViews(v);
    } catch {
      /* base local no disponible: se queda lo último leído */
    }
  }, [week, today]);
  useEffect(() => {
    const read = () => void reload();
    read();
    window.addEventListener(WEEK_GOALS_EVENT, read);
    window.addEventListener(DATA_PULLED_EVENT, read);
    return () => {
      asked.current++;
      window.removeEventListener(WEEK_GOALS_EVENT, read);
      window.removeEventListener(DATA_PULLED_EVENT, read);
    };
  }, [reload, version]);
  return [views, reload];
}

/** Metas que versiones anteriores guardaban solo en el teléfono. Se pregunta: pueden ser de otra persona que lo usó. */
function LegacyGoals({ today }: { today: string }) {
  const [texts, setTexts] = useState(() => legacyGoals(mondayOf(today)).flatMap((w) => w.goals.map((g) => g.text)));
  if (!texts.length) return null;
  return (
    <div class="week-legacy">
      <p>Estas metas están solo en este teléfono: {texts.join(' · ')}</p>
      <div class="goal-actions">
        <button
          type="button"
          class="btn"
          onClick={() => {
            setTexts([]);
            void importLegacyGoals(today)
              .then(sync)
              .catch(() => undefined);
          }}
        >
          Pasarlas a mi cuenta
        </button>
        <button
          type="button"
          class="btn"
          onClick={() => {
            takeLegacyGoals(mondayOf(today));
            setTexts([]);
          }}
        >
          Descartar
        </button>
      </div>
    </div>
  );
}

/** Metas de esta semana en Hoy: las medibles se cuentan solas; las de texto llevan casilla. Sin metas, no se pinta. */
export function WeekGoalsCard({ today, version }: { today: string; version?: unknown }) {
  const [views] = useWeekGoals(mondayOf(today), today, version);
  const [hasLegacy] = useState(() => legacyGoals(mondayOf(today)).length > 0);
  if (!views || (!views.length && !hasLegacy)) return null;
  const done = views.filter((v) => v.reached).length;
  return (
    <section class="card week-goals" aria-label="Tus metas de la semana">
      <h2>Tus metas de la semana</h2>
      <LegacyGoals today={today} />
      <ul class="week-goals-list">
        {views.map(({ goal, count, reached }) => (
          <li key={goal.id}>
            {count == null ? (
              <label>
                <input type="checkbox" checked={reached} onChange={() => void toggleWeekGoal(goal.id).then(sync)} />
                <span class={reached ? 'done' : ''}>{goal.text}</span>
              </label>
            ) : (
              <div class="goal-row">
                <span>{weekGoalTitle(goal)}</span>
                <progress
                  max={goal.target ?? 1}
                  value={Math.min(count, goal.target ?? 1)}
                  aria-label={`Avance: ${weekGoalTitle(goal)}`}
                />
                <p class="muted">
                  {reached ? '✓ Cumplida · ' : ''}
                  {count} de {goal.target}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {views.length > 0 && !isGentleMode() && (
        <p class="muted">
          {done} de {views.length} cumplidas
        </p>
      )}
      <a class="btn full" href="/metas?desde=hoy#semana">
        Cambiar metas de la semana
      </a>
    </section>
  );
}

const KINDS: [WeekGoalKind, string][] = [
  ['workouts', 'Entrenar'],
  ['sleep_nights', 'Dormir lo suficiente'],
  ['water_days', 'Tomar agua'],
  ['protein_days', 'Llegar a mi proteína'],
  ['complete_days', 'Registrar todo lo que como'],
  ['text', 'Otra (la marco yo)'],
];
const THRESHOLD_LABEL: Partial<Record<WeekGoalKind, string>> = {
  protein_days: 'Proteína por día (g)',
  water_days: 'Agua por día (ml)',
  sleep_nights: 'Horas por noche',
};
const DEFAULT_TARGET: Partial<Record<WeekGoalKind, string>> = {
  workouts: '3',
  sleep_nights: '5',
  water_days: '5',
  protein_days: '5',
  complete_days: '5',
};

/** Alta de una meta semanal, dentro de su hoja. */
function NewWeekGoal({ onAdd }: { onAdd: (input: WeekGoalInput) => Promise<string> }) {
  const kinds = isGentleMode() ? KINDS.filter(([k]) => !isFoodWeekGoal(k)) : KINDS;
  const [kind, setKind] = useState<WeekGoalKind>('workouts');
  const [target, setTarget] = useState('3');
  const [threshold, setThreshold] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    setThreshold('');
    setError('');
    setTarget(DEFAULT_TARGET[kind] ?? '');
    void suggestedThreshold(kind)
      .then((v) => {
        if (!off && v != null) setThreshold(String(v));
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [kind]);

  const busy = useRef(false);

  async function add(input: WeekGoalInput) {
    if (busy.current) return;
    busy.current = true;
    setError('');
    // Con éxito la hoja se cierra; con error se queda con lo escrito.
    const failed = await onAdd(input);
    if (failed) {
      setError(failed);
      busy.current = false;
    }
  }
  function submit(e: Event) {
    e.preventDefault();
    if (kind === 'text') {
      void add({ kind, text });
      return;
    }
    const n = Number(target),
      min = Number(threshold.replace(',', '.')),
      range = THRESHOLD_RANGE[kind],
      top = kind === 'workouts' ? 14 : 7;
    if (!Number.isInteger(n) || n < 1 || n > top) {
      setError(`Elige de 1 a ${top}.`);
      return;
    }
    if (range && !(threshold && min >= range.min && min <= range.max)) {
      setError(`${THRESHOLD_LABEL[kind]}: entre ${range.min} y ${range.max}.`);
      return;
    }
    void add({ kind, target: n, threshold: range ? min : null });
  }

  return (
    <form noValidate onSubmit={submit}>
      <label for="wg-kind">Meta de la semana</label>
      <select id="wg-kind" value={kind} onChange={(e) => setKind(val(e) as WeekGoalKind)}>
        {kinds.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      {kind === 'text' ? (
        <>
          <label for="wg-text">Tu propia meta</label>
          <input
            id="wg-text"
            type="text"
            maxLength={WEEK_GOAL_TEXT_MAX}
            value={text}
            onInput={(e) => setText(val(e))}
          />
        </>
      ) : (
        <>
          <label for="wg-target">
            {kind === 'workouts'
              ? 'Entrenos en la semana'
              : kind === 'sleep_nights'
                ? 'Noches en la semana'
                : 'Días en la semana'}
          </label>
          <input
            id="wg-target"
            type="number"
            inputMode="numeric"
            min={1}
            max={kind === 'workouts' ? 14 : 7}
            value={target}
            onInput={(e) => setTarget(val(e))}
          />
          {THRESHOLD_LABEL[kind] && (
            <>
              <label for="wg-min">{THRESHOLD_LABEL[kind]}</label>
              <input
                id="wg-min"
                type="number"
                inputMode="decimal"
                step="any"
                value={threshold}
                onInput={(e) => setThreshold(val(e))}
              />
            </>
          )}
        </>
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" class="btn primary full">
        Añadir meta de la semana
      </button>
    </form>
  );
}

/** Lista y alta de las metas de una semana. `suggestion`: acción que propone la revisión semanal. */
export function WeekGoalsEditor({ week, today, suggestion }: { week: string; today: string; suggestion?: string }) {
  const [views, reload] = useWeekGoals(week, today);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  /** Devuelve el mensaje de error, o '' si quedó guardada. */
  async function add(input: WeekGoalInput): Promise<string> {
    try {
      await addWeekGoal(week, input);
    } catch (e) {
      return e instanceof Error ? e.message : 'No se pudo guardar. Intenta de nuevo.';
    }
    sync();
    return '';
  }

  if (!views) return null;
  return (
    <div class="week-goals-editor">
      <LegacyGoals today={today} />
      {views.length > 0 && (
        <ul class="week-goals-list">
          {views.map(({ goal, count, reached }) => {
            const measured = count != null && today >= week;
            return (
              <li key={goal.id} class="week-goal-item">
                <span>
                  {weekGoalTitle(goal)}
                  {(reached || measured) && (
                    <span class={reached ? 'week-reached' : 'muted'}>
                      {[reached && '✓ Cumplida', measured && `${count} de ${goal.target}`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  class="btn"
                  aria-label={`Quitar: ${weekGoalTitle(goal)}`}
                  onClick={() => void removeWeekGoal(goal.id).then(sync)}
                >
                  Quitar
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {views.length >= MAX_WEEK_GOALS ? (
        <p class="muted">Máximo {MAX_WEEK_GOALS} metas por semana.</p>
      ) : (
        <>
          {suggestion && (
            <button
              type="button"
              class="btn"
              onClick={() => void add({ kind: 'text', text: suggestion }).then(setError)}
            >
              Usar la acción sugerida como meta
            </button>
          )}
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <button type="button" class="btn full" onClick={() => setAdding(true)}>
            Agregar meta de la semana
          </button>
        </>
      )}
      {adding && (
        <Sheet title="Nueva meta semanal" onClose={() => setAdding(false)}>
          <NewWeekGoal
            onAdd={async (input) => {
              const failed = await add(input);
              if (!failed) {
                await reload();
                setAdding(false);
              }
              return failed;
            }}
          />
        </Sheet>
      )}
    </div>
  );
}
