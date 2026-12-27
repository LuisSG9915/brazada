import type { ComboSuggestion } from '../../shared/combos';
import { SLOT_LABEL, type Slot } from '../slots';

/** Sugerencia de combo: esta combinación la repites seguido en este horario. */
export function ComboSuggestionCard({
  suggestion,
  slot,
  savingKey,
  onSave,
  onDismiss,
}: {
  suggestion: ComboSuggestion;
  slot: Slot;
  savingKey: string | null;
  onSave: (s: ComboSuggestion) => void;
  onDismiss: (key: string) => void;
}) {
  return (
    <section class="card" aria-label="Combo sugerido">
      <div class="recipe-row">
        <div>
          <strong>{suggestion.suggested_name}</strong>{' '}
          <span class="muted">
            · {suggestion.count} veces en {SLOT_LABEL[slot].toLowerCase()}
          </span>
        </div>
        <div class="chips">
          <button type="button" class="btn" disabled={savingKey !== null} onClick={() => onSave(suggestion)}>
            {savingKey === suggestion.key ? 'Guardando…' : 'Guardar como combo'}
          </button>
          <button type="button" class="link" onClick={() => onDismiss(suggestion.key)}>
            Ahora no
          </button>
        </div>
      </div>
    </section>
  );
}
