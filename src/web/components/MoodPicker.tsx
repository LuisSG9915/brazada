import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { todayLocal } from '../today';

/** Se dispara al guardar ánimo para que la tarjeta de energía se recalcule sin recargar. */
export const MOOD_SAVED_EVENT = 'brazada:mood-saved';

export const MOODS = [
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
export function MoodPicker({ date, compact = false }: { date: string; compact?: boolean }) {
  const [mood, setMood] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState(false);
  /** Con ánimo ya elegido la tarjeta se resume; "Cambiar" reabre los cinco emojis. */
  const [editing, setEditing] = useState(false);
  const savedNote = useRef<string | null>(null);
  /** Fecha a la vista: una escritura que termina tarde no toca la nota de otro día. */
  const shownDate = useRef(date);
  shownDate.current = date;
  /** Escrituras en fila: cada una parte de lo que dejó la anterior y ninguna se descarta. */
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let alive = true;
    setMood(null);
    setNote('');
    setEditing(false);
    savedNote.current = null;
    void localDb
      .table('wellness')
      .get(date)
      .then((row) => {
        if (!alive || !row || row.deleted_at) return;
        const m = row.mood == null ? null : Number(row.mood);
        const n = typeof row.mood_note === 'string' ? row.mood_note : '';
        setMood(m != null && m >= 1 && m <= 5 ? m : null);
        setNote(n);
        savedNote.current = n;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [date]);

  /** `mood_note` es KEEP_IF_NULL: un null conserva la nota vieja, así que limpiarla manda ''. */
  function persist(patch: { mood?: number; mood_note: string }) {
    setFailed(false);
    queue.current = queue.current
      .then(async () => {
        const prev = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
        await save('wellness', {
          ...(prev ?? {}),
          local_date: date,
          ...patch,
          source: typeof prev?.source === 'string' ? prev.source : 'manual',
          deleted_at: null,
        });
        if (shownDate.current === date) savedNote.current = patch.mood_note;
        window.dispatchEvent(new CustomEvent(MOOD_SAVED_EVENT, { detail: date }));
        // Fuera de la fila: con mala señal, sincronizar no debe frenar el siguiente guardado.
        void syncNow().catch(() => undefined);
      })
      .catch((e) => {
        console.error('ánimo: no se pudo guardar', e);
        setFailed(true);
      });
  }

  const current = MOODS.find((m) => m.value === mood);
  const noteId = `mood-note-${date}`;
  return (
    <section class="card mood-card" aria-label="Ánimo del día">
      {current && !editing ? (
        <div class="mood-summary">
          <h2>
            {date === todayLocal() ? 'Hoy te sientes' : 'Te sentiste'}: <span aria-hidden="true">{current.emoji}</span>{' '}
            {current.label}
          </h2>
          <button type="button" class="btn-link" onClick={() => setEditing(true)}>
            Cambiar
          </button>
        </div>
      ) : (
        <>
          <h2>
            {date !== todayLocal()
              ? '¿Cómo te sentiste ese día?'
              : compact
                ? 'Pregunta del día: ¿cómo te sientes?'
                : '¿Cómo te sientes?'}
          </h2>
          <div class="mood-opts" role="group" aria-label="Elige cómo te sientes">
            {MOODS.map((m) => (
              <button
                key={m.value}
                type="button"
                class={mood === m.value ? 'mood-opt on' : 'mood-opt'}
                aria-pressed={mood === m.value}
                aria-label={m.label}
                onClick={() => {
                  setMood(m.value);
                  setEditing(false);
                  persist({ mood: m.value, mood_note: note.trim() });
                }}
              >
                <span class="mood-emoji" aria-hidden="true">
                  {m.emoji}
                </span>
                <span class="mood-label">{m.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {failed && (
        <p class="error" role="alert">
          No se pudo guardar en este teléfono. Vuelve a elegirlo.
        </p>
      )}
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
              if (trimmed !== savedNote.current) persist({ mood_note: trimmed });
            }}
          />
        </div>
      )}
    </section>
  );
}
