import { useEffect, useState } from 'preact/hooks';
import { dayStatusId } from '../../shared/entity-constants';
import { localDb, remove, save } from '../db/local';
import { syncNow } from '../db/sync';
import { IconCheck } from './Icons';
import { DAY_CHANGED_EVENT } from './QuickLog';

/** Marca explícita de que ya se registró todo lo comido en `date`. Funciona sin conexión. */
export function DayCompleteToggle({
  date,
  refreshKey,
  disabled = false,
}: {
  date: string;
  refreshKey?: unknown;
  disabled?: boolean;
}) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    localDb
      .table('day_status')
      .get(dayStatusId(date))
      .then((row) => {
        if (!off) setDone(!!row && !row.deleted_at);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [date, refreshKey]);

  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      if (done) await remove('day_status', dayStatusId(date));
      else await save('day_status', { id: dayStatusId(date), local_date: date });
      setDone(!done);
    } catch {
      setFailed(true);
      return;
    } finally {
      setBusy(false);
    }
    void syncNow().catch(() => undefined);
    window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: date }));
  }

  return (
    <div class="day-complete">
      <button
        type="button"
        class="btn full"
        aria-pressed={done}
        disabled={busy || (disabled && !done)}
        onClick={() => void toggle()}
      >
        {done ? (
          <>
            <IconCheck size={16} /> Día completo · Deshacer
          </>
        ) : (
          'Ya registré todo'
        )}
      </button>
      <p class="muted planned-note">Solo los días completos ajustan tus metas.</p>
      {failed && (
        <p class="error" role="alert">
          No se pudo guardar. Intenta de nuevo.
        </p>
      )}
    </div>
  );
}
