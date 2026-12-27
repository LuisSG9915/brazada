import { useState } from 'preact/hooks';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';

/** Con cambios sin guardar, tanto la flecha como el atrás del teléfono preguntan antes de salir. */
export function useUnsavedGuard(dirty: boolean, exit: () => void) {
  const [asking, setAsking] = useState(false);
  useBackHandler(dirty && !asking, () => setAsking(true));
  return {
    leave: () => (dirty ? setAsking(true) : exit()),
    dialog: asking && <LeaveDialog onStay={() => setAsking(false)} onExit={exit} />,
  };
}

function LeaveDialog({ onStay, onExit }: { onStay: () => void; onExit: () => void }) {
  const ref = useDialogFocus(true, onStay);
  useBackHandler(true, onStay);
  return (
    <div class="modal-backdrop" onClick={onStay}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label="¿Salir sin guardar los cambios?"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>¿Salir sin guardar los cambios?</h2>
        <button type="button" class="btn primary full" onClick={onStay}>
          Seguir editando
        </button>
        <button type="button" class="link alert" onClick={onExit}>
          Salir sin guardar
        </button>
      </div>
    </div>
  );
}
