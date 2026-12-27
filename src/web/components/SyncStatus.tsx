import { useEffect, useState } from 'preact/hooks';
import { SYNC_STATUS_EVENT, getSyncStatus, setSyncStatus } from '../sync-status';
import { localDb } from '../db/local';
import { syncNow } from '../db/sync';

/** Chip discreto: solo aparece cuando hay algo que contar (pendientes, sin red o error). */
export function SyncStatus() {
  const [s, setS] = useState(getSyncStatus());
  useEffect(() => {
    void localDb.outbox
      .count()
      .then((n) => {
        if (getSyncStatus().state === 'idle') setSyncStatus({ pending: n });
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const on = () => setS({ ...getSyncStatus() });
    window.addEventListener(SYNC_STATUS_EVENT, on);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, on);
  }, []);

  if (s.state === 'syncing')
    return (
      <p class="sync-chip" role="status">
        Sincronizando…
      </p>
    );
  if (s.state === 'offline') {
    return (
      <p class="sync-chip" role="status">
        Sin conexión{s.pending > 0 ? ` · ${s.pending} por enviar` : ''}. Se envía al volver la señal.
      </p>
    );
  }
  if (s.state === 'error') {
    return (
      <p class="sync-chip warn" role="status">
        No se pudo sincronizar.{' '}
        <button type="button" class="link" onClick={() => void syncNow().catch(() => undefined)}>
          Reintentar
        </button>
      </p>
    );
  }
  if (s.pending > 0)
    return (
      <p class="sync-chip" role="status">
        {s.pending === 1 ? '1 cambio por enviar' : `${s.pending} cambios por enviar`}
      </p>
    );
  return null;
}
