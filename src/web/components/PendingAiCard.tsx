import type { PendingAiEntry } from '../db/local';
import { SLOT_LABEL, type Slot } from '../slots';

/** Comida dictada o fotografiada sin señal: se analiza en cuanto vuelva la conexión. */
export function PendingAiCard({
  entries,
  onReview,
  onRetry,
  onDiscard,
}: {
  entries: PendingAiEntry[];
  onReview: (entry: PendingAiEntry) => void;
  onRetry: (entry: PendingAiEntry) => void;
  onDiscard: (id: string) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <section class="card" aria-label="Pendientes de análisis">
      <div class="section-head">
        <h2>Pendientes de análisis</h2>
      </div>
      <ul class="hits">
        {entries.map((entry) => (
          <li key={entry.id} class="recipe-row">
            <div>
              <strong>{entry.text || 'Foto de comida'}</strong>{' '}
              <span class="muted">· {SLOT_LABEL[entry.slot as Slot] ?? entry.slot}</span>
              <div class="muted">
                {entry.status === 'pending' && 'Pendiente de conexión'}
                {entry.status === 'processing' && 'Analizando…'}
                {entry.status === 'ready' && 'Lista para confirmar'}
                {entry.status === 'error' && (entry.error || 'No se pudo analizar')}
              </div>
            </div>
            <div class="chips">
              {entry.status === 'ready' && (
                <button type="button" class="btn primary" onClick={() => onReview(entry)}>
                  Revisar y guardar
                </button>
              )}
              {entry.status === 'error' && (
                <button type="button" class="btn" onClick={() => onRetry(entry)}>
                  Reintentar
                </button>
              )}
              <button type="button" class="link alert" onClick={() => onDiscard(entry.id)}>
                Descartar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
