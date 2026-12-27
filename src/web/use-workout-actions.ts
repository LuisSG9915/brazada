import { useRef } from 'preact/hooks';
import { useOwnStart } from './components/EmpezarPropia';
import type { WorkoutActions } from './components/WorkoutSets';
import { removeWorkout } from './db/workout-edit';
import { saveRoutine } from './db/routines';
import { buildRepeat, routineFromWorkout } from './own-routine';

/** Lo que se puede hacer con un entreno guardado, igual en Hoy y en Historial. */
export function useWorkoutActions(show: (msg: string, undo?: () => void) => void) {
  const own = useOwnStart(show);
  const saving = useRef(false);
  const actions: WorkoutActions = {
    onRepeat: (id) => void own.repeat(() => buildRepeat(id)),
    onSaveRoutine: (id) => {
      if (saving.current) return;
      saving.current = true;
      void (async () => {
        const r = await routineFromWorkout(id);
        if (!r) throw new Error('No se pudo leer ese entreno.');
        await saveRoutine(r, { rename: true });
        show('Guardada en Mis rutinas, en Ejercicio › Pesas.');
      })()
        .catch((e) => show(e instanceof Error && e.message ? e.message : 'No se pudo guardar la rutina.'))
        .finally(() => {
          saving.current = false;
        });
    },
  };
  /** Quita sin preguntar y ofrece deshacer. `changed` vuelve a leer la pantalla. */
  async function drop(id: string, label: string, changed: () => unknown, undone: () => unknown = changed) {
    const undo = await removeWorkout(id);
    show(
      `Se quitó: ${label}`,
      () =>
        void (async () => {
          if (await undo().catch(() => false)) await undone();
          else show('No se pudo deshacer. Vuelve a registrarlo.');
        })(),
    );
    await changed();
  }
  return { actions, drop, dialog: own.dialog };
}
