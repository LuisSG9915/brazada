import { useEffect, useState } from 'preact/hooks';
import { parseRoutineExercises, routineTotals, type Routine } from '../../shared/routines';
import { deleteRoutine, loadRoutines, restoreRoutine } from '../db/routines';
import { syncNow } from '../db/sync';
import { buildFromRoutine } from '../own-routine';
import { useActionToast } from './ActionToast';
import { useOwnStart } from './EmpezarPropia';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Rutinas que armó la persona: empezar, registrar, editar o quitar. */
export function MisRutinas({ date }: { date: string }) {
  const [list, setList] = useState<Routine[] | null>(null);
  const toast = useActionToast();
  const own = useOwnStart(toast.show);
  const load = () =>
    loadRoutines()
      .then(setList)
      .catch(() => setList([]));
  useEffect(() => {
    void load();
  }, []);

  async function drop(r: Routine) {
    try {
      await deleteRoutine(r.id);
      toast.show(
        `Se quitó: ${r.name}`,
        () =>
          void restoreRoutine(r.id)
            .catch(() => false)
            .then((ok) => {
              if (!ok) toast.show('No se pudo deshacer.');
              void syncNow().catch(() => undefined);
              return load();
            }),
      );
    } catch {
      toast.show('No se pudo quitar. Intenta de nuevo.');
    }
    void syncNow().catch(() => undefined);
    await load();
  }

  if (!list) return null;
  return (
    <section class="card" aria-labelledby="mis-rutinas">
      <h2 id="mis-rutinas">Mis rutinas</h2>
      {list.length === 0 && <p class="muted">Arma tu propia rutina y empiézala cuando quieras.</p>}
      <ul class="workouts">
        {list.map((r) => {
          const items = parseRoutineExercises(r.exercises);
          const t = items && routineTotals(items);
          return (
            <li key={r.id} class="workout-row">
              <strong>{r.name}</strong>
              {t ? (
                <div class="muted num">
                  {plural(t.exercises, 'ejercicio', 'ejercicios')} · {plural(t.sets, 'serie', 'series')}
                </div>
              ) : (
                <div class="muted">No se pudo leer esta rutina.</div>
              )}
              <div class="goal-actions">
                {t && (
                  <button
                    type="button"
                    class="btn primary"
                    aria-label={`Empezar ${r.name}`}
                    onClick={() => void own.start((place) => buildFromRoutine(r, place))}
                  >
                    Empezar
                  </button>
                )}
                {t && (
                  <a class="btn" href={`/entreno/rutina/${r.id}?ver=pesas`} aria-label={`Editar ${r.name}`}>
                    Editar
                  </a>
                )}
              </div>
              <div class="item-row">
                {t && (
                  <button
                    type="button"
                    class="link"
                    aria-label={`Ya hice ${r.name}, registrar`}
                    onClick={() => void own.register((place) => buildFromRoutine(r, place), date)}
                  >
                    Ya la hice, registrar
                  </button>
                )}
                <button type="button" class="link alert" aria-label={`Quitar ${r.name}`} onClick={() => void drop(r)}>
                  Quitar
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <a class="btn full" href="/entreno/rutina/nueva?ver=pesas">
        Crear rutina
      </a>
      {own.dialog}
      {toast.node}
    </section>
  );
}
