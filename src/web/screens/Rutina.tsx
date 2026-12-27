import { useEffect, useRef, useState } from 'preact/hooks';
import { isTimedExercise } from '../../shared/progression';
import {
  MAX_ROUTINE_EXERCISES,
  ROUTINE_NAME_MAX,
  moveExercise,
  parseRoutineExercises,
  removeExercise,
  routineTotals,
  togglePair,
  type Routine,
  type RoutineExercise,
} from '../../shared/routines';
import { exerciseHomeFor, navigateBack } from '../back';
import { BuscarEjercicio } from '../components/BuscarEjercicio';
import { IconBack } from '../components/Icons';
import { useUnsavedGuard } from '../components/SalirSinGuardar';
import { localDb } from '../db/local';
import { saveRoutine } from '../db/routines';
import { syncNow } from '../db/sync';
import { buildExercise, toRoutineExercise } from '../own-routine';

const RESTS = [30, 45, 60, 90, 120, 180];
const restLabel = (s: number) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);

/** Crear (`id` = nueva) o editar una rutina propia. Nada se guarda hasta tocar «Guardar rutina». */
export function Rutina({ id }: { id: string }) {
  const isNew = id === 'nueva';
  const [name, setName] = useState('');
  const [list, setList] = useState<RoutineExercise[]>([]);
  const [status, setStatus] = useState<'cargando' | 'lista' | 'no_existe'>('cargando');
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const working = useRef(false);
  const back = exerciseHomeFor(location.search);

  const change = (next: RoutineExercise[]) => {
    setList(next);
    setDirty(true);
    setError('');
  };
  const patch = (i: number, p: Partial<RoutineExercise>) => change(list.map((e, k) => (k === i ? { ...e, ...p } : e)));

  async function add(exerciseId: string) {
    setSearching(false);
    try {
      const e = toRoutineExercise(await buildExercise(exerciseId, 'gimnasio'));
      setList((l) => (l.some((x) => x.exercise_id === e.exercise_id) ? l : [...l, e]));
      setDirty(true);
      setError('');
    } catch {
      setError('No se pudo agregar el ejercicio. Intenta de nuevo.');
    }
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      if (isNew) {
        const picked = new URLSearchParams(location.search).get('ejercicio');
        if (picked) await add(picked);
        if (active) setStatus('lista');
        return;
      }
      const r = (await localDb.table('routine').get(id)) as Routine | undefined;
      const items = r && !r.deleted_at ? parseRoutineExercises(r.exercises) : null;
      if (!active) return;
      if (!r || !items) {
        setStatus('no_existe');
        return;
      }
      setName(r.name);
      setList(items);
      setStatus('lista');
    })().catch(() => {
      if (active) setStatus('no_existe');
    });
    return () => {
      active = false;
    };
  }, []);

  const { leave, dialog } = useUnsavedGuard(dirty, () => navigateBack(back));

  async function submit(e: Event) {
    e.preventDefault();
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await saveRoutine({ ...(isNew ? {} : { id }), name, exercises: list });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'No se pudo guardar la rutina. Intenta de nuevo.');
      setBusy(false);
      working.current = false;
      return;
    }
    void syncNow().catch(() => undefined);
    navigateBack(back);
  }

  const totals = routineTotals(list);
  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={leave} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>{isNew ? 'Nueva rutina' : 'Editar rutina'}</h1>
        </div>
      </header>
      {status === 'no_existe' && (
        <p>
          No encontramos esa rutina.{' '}
          <a class="link" href="/entreno/sugerido?ver=pesas">
            Ver mis rutinas
          </a>
        </p>
      )}
      {dialog}
      {searching && (
        <BuscarEjercicio
          exclude={list.map((e) => e.exercise_id)}
          onPick={(x) => void add(x.id)}
          onClose={() => setSearching(false)}
        />
      )}
      {status === 'lista' && (
        <form onSubmit={submit} noValidate>
          <section class="card">
            <label for="ru-name">Nombre de la rutina</label>
            <input
              id="ru-name"
              value={name}
              maxLength={ROUTINE_NAME_MAX}
              placeholder="Pecho y tríceps"
              onInput={(e) => {
                setName((e.target as HTMLInputElement).value);
                setDirty(true);
                setError('');
              }}
            />
          </section>
          <section class="card" aria-label="Ejercicios">
            {list.map((e, i) => {
              const timed = isTimedExercise({ id: e.exercise_id, name: e.name });
              const next = list[i + 1];
              const inPair = Boolean(list[i - 1]?.superset_next);
              const canPair = next && !inPair && !next.superset_next;
              const field = (label: string, f: 'sets' | 'reps') => (
                <div>
                  <label for={`ru-${f}-${i}`}>{label}</label>
                  <input
                    id={`ru-${f}-${i}`}
                    aria-label={`${label} de ${e.name}`}
                    type="number"
                    inputMode="numeric"
                    value={Number.isFinite(e[f]) && e[f] !== 0 ? e[f] : ''}
                    onInput={(ev) => patch(i, { [f]: Number((ev.target as HTMLInputElement).value) })}
                  />
                </div>
              );
              return (
                <fieldset key={e.exercise_id} class="set">
                  <legend>{e.name}</legend>
                  {inPair && <p class="muted">En superserie con {list[i - 1]!.name}</p>}
                  <div class="grid3">
                    {field('Series', 'sets')}
                    {field(timed ? 'Segundos' : 'Reps', 'reps')}
                    <div>
                      <label for={`ru-rest-${i}`}>Descanso</label>
                      <select
                        id={`ru-rest-${i}`}
                        aria-label={`Descanso de ${e.name}`}
                        value={String(e.rest_s)}
                        onChange={(ev) => patch(i, { rest_s: Number((ev.target as HTMLSelectElement).value) })}
                      >
                        {[...new Set([...RESTS, e.rest_s])]
                          .sort((a, b) => a - b)
                          .map((s) => (
                            <option key={s} value={String(s)}>
                              {restLabel(s)}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                  <div class="goal-actions">
                    <button
                      type="button"
                      class="btn"
                      aria-label={`Subir ${e.name}`}
                      disabled={i === 0}
                      onClick={() => change(moveExercise(list, i, -1))}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      class="btn"
                      aria-label={`Bajar ${e.name}`}
                      disabled={!next}
                      onClick={() => change(moveExercise(list, i, 1))}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      class="btn"
                      aria-label={`Quitar ${e.name}`}
                      onClick={() => change(removeExercise(list, i))}
                    >
                      Quitar
                    </button>
                  </div>
                  {canPair && (
                    <button type="button" class="link" onClick={() => change(togglePair(list, i))}>
                      {e.superset_next ? `Separar de ${next.name}` : `Hacer en superserie con ${next.name}`}
                    </button>
                  )}
                </fieldset>
              );
            })}
            {list.length > 0 && (
              <p class="total num">
                {totals.exercises} {totals.exercises === 1 ? 'ejercicio' : 'ejercicios'} · {totals.sets || 0} series
              </p>
            )}
            {list.length < MAX_ROUTINE_EXERCISES && (
              <button type="button" class="btn full" onClick={() => setSearching(true)}>
                Agregar ejercicio
              </button>
            )}
          </section>
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <button class="btn primary full" disabled={busy}>
            Guardar rutina
          </button>
        </form>
      )}
    </main>
  );
}
