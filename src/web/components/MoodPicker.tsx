import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';

/** Se dispara al guardar ánimo para que la tarjeta de energía se recalcule sin recargar. */
export const MOOD_SAVED_EVENT = 'brazada:mood-saved';

const MOODS = [
  { value: 1, emoji: '😞', label: 'Muy mal' },
  { value: 2, emoji: '🙁', label: 'Mal' },
  { value: 3, emoji: '😐', label: 'Regular' },
  { value: 4, emoji: '🙂', label: 'Bien' },
  { value: 5, emoji: '😄', label: 'Muy bien' },
];

/**
 * Cómo te sientes hoy: 5 emojis y una nota opcional.
 * Guardar solo toca ánimo y nota: el resto del día (sueño, VFC, FC en reposo, fases y
 * check-in) se manda tal cual está en la fila local y `save()` además fusiona los campos
 * `KEEP_IF_NULL`, así elegir ánimo nunca borra datos del reloj.
 */
export function MoodPicker({ date }: { date: string }) {
  const [mood, setMood] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const savedNote = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setMood(null);
    setNote('');
    savedNote.current = null;
    void localDb.table('wellness').get(date).then((row) => {
      if (!alive || !row || row.deleted_at) return;
      const m = row.mood == null ? null : Number(row.mood);
      const n = typeof row.mood_note === 'string' ? row.mood_note : '';
      setMood(m != null && m >= 1 && m <= 5 ? m : null);
      setNote(n);
      savedNote.current = n;
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [date]);

  /** `mood_note` es KEEP_IF_NULL: un null conserva la nota vieja, así que limpiarla manda ''. */
  async function persist(nextMood: number | null, nextNote: string) {
    if (saving) return;
    setSaving(true);
    try {
      const prev = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
      await save('wellness', {
        ...(prev ?? {}),
        local_date: date,
        mood: nextMood,
        mood_note: nextNote,
        source: typeof prev?.source === 'string' ? prev.source : 'manual',
        deleted_at: null,
      });
      savedNote.current = nextNote;
      window.dispatchEvent(new CustomEvent(MOOD_SAVED_EVENT, { detail: date }));
      await syncNow().catch(() => undefined);
    } finally {
      setSaving(false);
    }
  }

  const noteId = `mood-note-${date}`;
  return (
    <section class="card mood-card" aria-label="Ánimo del día">
      <h2>¿Cómo te sientes?</h2>
      <div class="mood-opts" role="group" aria-label="Elige cómo te sientes">
        {MOODS.map((m) => (
          <button
            key={m.value}
            type="button"
            class={mood === m.value ? 'mood-opt on' : 'mood-opt'}
            aria-pressed={mood === m.value}
            aria-label={m.label}
            disabled={saving}
            onClick={() => { setMood(m.value); void persist(m.value, note.trim()); }}
          >
            <span class="mood-emoji" aria-hidden="true">{m.emoji}</span>
            <span class="mood-label">{m.label}</span>
          </button>
        ))}
      </div>
      {mood != null && (
        <div class="mood-note-field">
          <label for={noteId}>Nota (opcional)</label>
          <input
            id={noteId}
            type="text"
            maxlength={2000}
            value={note}
            placeholder="¿Algo que quieres recordar del día?"
            onInput={(e) => setNote((e.target as HTMLInputElement).value)}
            onBlur={() => {
              const trimmed = note.trim();
              if (trimmed !== savedNote.current) void persist(mood, trimmed);
            }}
          />
        </div>
      )}
    </section>
  );
}
