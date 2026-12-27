import { aiConsentMessage } from '../consent-message';
import { useState } from 'preact/hooks';
import { apiJson } from '../api';
import { compressScreenshot } from '../image';
import type { CoachSet } from '../../worker/workouts/parse-screenshot';

/** Convierte la foto del pizarrón o el texto del entrenador en series editables. */
export function CoachReader({ onSets }: { onSets: (sets: CoachSet[]) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function read(body: { text?: string; image?: string }) {
    setBusy(true);
    setError('');
    try {
      const r = await apiJson<{ sets?: CoachSet[] }>('/api/workouts/parse-coach', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (r.sets) onSets(r.sets);
      else setError('No pude leer la rutina. Prueba con más luz o escríbela.');
    } catch (err) {
      setError(aiConsentMessage(err) ?? 'No se pudo leer. Revisa tu señal o el límite diario.');
    }
    setBusy(false);
  }

  return (
    <section class="card" aria-label="Rutina del entrenador">
      <h2>Rutina del entrenador</h2>
      <label>
        Foto del pizarrón
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(e) => {
            const input = e.target as HTMLInputElement;
            const file = input.files?.[0];
            input.value = ''; // permite volver a elegir la misma foto
            if (!file) return;
            setBusy(true);
            setError('');
            compressScreenshot(file)
              .then((image) => read({ image }))
              .catch(() => {
                setError('No pude abrir esa foto. Prueba con otra.');
                setBusy(false);
              });
          }}
        />
      </label>
      <label>
        o escríbela
        <textarea
          rows={3}
          maxLength={2000}
          value={text}
          placeholder="4x100 libre c/2:00, 8x50 patada d:20"
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
      </label>
      <button type="button" class="btn full" disabled={busy || !text.trim()} onClick={() => void read({ text })}>
        {busy ? 'Leyendo…' : 'Convertir en series'}
      </button>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
