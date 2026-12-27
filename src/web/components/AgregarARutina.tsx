import { useEffect, useState } from 'preact/hooks';
import type { Routine } from '../../shared/routines';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { addToRoutine, loadRoutines } from '../db/routines';
import { syncNow } from '../db/sync';
import { buildExercise, toRoutineExercise } from '../own-routine';

/** Botón de la ficha de un ejercicio para ponerlo en una rutina propia. */
export function AgregarARutina({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="btn full" onClick={() => setOpen(true)}>
        Agregar a una rutina
      </button>
      {open && <Elegir id={id} onClose={() => setOpen(false)} />}
    </>
  );
}

function Elegir({ id, onClose }: { id: string; onClose: () => void }) {
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  const [list, setList] = useState<Routine[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    loadRoutines()
      .then(setList)
      .catch(() => undefined);
  }, []);
  async function add(r: Routine) {
    try {
      const added = await addToRoutine(r.id, toRoutineExercise(await buildExercise(id, 'gimnasio')));
      setMsg(added ? `Agregado a ${r.name}.` : `Ya está en ${r.name}.`);
      if (added) void syncNow().catch(() => undefined);
    } catch (e) {
      setMsg(e instanceof Error && e.message ? e.message : 'No se pudo agregar. Intenta de nuevo.');
    }
  }
  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label="Agregar a una rutina"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Agregar a una rutina</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        {list.map((r) => (
          <button key={r.id} type="button" class="btn full" onClick={() => void add(r)}>
            {r.name}
          </button>
        ))}
        {msg && <p role="status">{msg}</p>}
        <a class="btn full" href={`/entreno/rutina/nueva?ver=pesas&ejercicio=${encodeURIComponent(id)}`}>
          Crear rutina nueva
        </a>
      </div>
    </div>
  );
}
