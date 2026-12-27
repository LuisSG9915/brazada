import { useEffect, useRef, useState } from 'preact/hooks';
import { apiJson } from '../api';
import {
  deletePendingAi,
  enqueuePendingAi,
  listPendingAi,
  localDb,
  PendingAiFullError,
  save,
  updatePendingAi,
  type PendingAiEntry,
} from '../db/local';
import { processPendingAi, syncNow } from '../db/sync';
import { syncWithin } from '../db/sync-wait';
import { startRecording, voiceSupported, type Recording } from '../voice';
import { addWater } from '../water';
import { newId } from '../../shared/ids';
import type { QuickLogDraft } from '../../worker/ai/quick-log';
import { useBackHandler } from '../back';

const ACTIVITY: Record<string, string> = {
  natacion: 'Natación',
  fuerza: 'Fuerza',
  caminata: 'Caminata',
  carrera: 'Carrera',
  bici: 'Bici',
  futbol: 'Fútbol',
  otro: 'Entreno',
};
const REGION: Record<string, string> = {
  hombro_izq: 'Hombro izquierdo',
  hombro_der: 'Hombro derecho',
  cuello: 'Cuello',
  espalda_baja: 'Espalda baja',
  rodilla_izq: 'Rodilla izquierda',
  rodilla_der: 'Rodilla derecha',
  tobillo_izq: 'Tobillo izquierdo',
  tobillo_der: 'Tobillo derecho',
  pantorrilla_izq: 'Pantorrilla izquierda',
  pantorrilla_der: 'Pantorrilla derecha',
  otro: 'Otro',
};
const KIND: Record<string, string> = { natacion: 'swim', fuerza: 'gym' };

/** Se emite tras guardar entreno o bienestar desde el dictado, con la fecha local en `detail`, para que Hoy recargue. */
export const DAY_CHANGED_EVENT = 'brazada:day-changed';

/** «Dictar entreno o agua»: una frase mezclada se vuelve borradores que se confirman de un toque. */
export function QuickLog({
  date,
  onDone,
  onBack,
}: {
  date: string;
  onDone: (msg: string) => void;
  onBack?: () => void;
}) {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<QuickLogDraft | null>(null);
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<PendingAiEntry[]>([]);
  const [active, setActive] = useState<PendingAiEntry | null>(null);
  const rec = useRef<Recording | null>(null);
  const alive = useRef(true);
  /** Un dictado guardado sin señal se registra en el día en que se dictó, no en el que se revisa. */
  const targetDate = active?.local_date ?? date;

  async function refreshPending() {
    try {
      const rows = await listPendingAi(undefined, 'quick_log');
      if (alive.current) setPending(rows);
    } catch {
      /* sin almacenamiento */
    }
  }
  useEffect(() => {
    void refreshPending()
      .then(() => processPendingAi())
      .then(() => refreshPending())
      .catch(() => undefined);
  }, []);

  async function saveForLater() {
    try {
      await enqueuePendingAi({ id: newId(), kind: 'quick_log', local_date: date, slot: '', text: text.trim() });
      setText('');
      setError('');
      onDone('Guardado: lo interpreto en cuanto vuelva la señal');
    } catch (err) {
      setError(err instanceof PendingAiFullError ? err.message : 'No se pudo guardar para después.');
    }
  }

  function review(entry: PendingAiEntry) {
    const r = entry.result as QuickLogDraft | undefined;
    if (!r) return;
    setActive(entry);
    setText(entry.text ?? '');
    setDraft(r);
    setMinutes(r.workout?.duration_min ? String(r.workout.duration_min) : '');
  }

  async function retry(entry: PendingAiEntry) {
    await updatePendingAi(entry.id, { status: 'pending', error: undefined });
    await processPendingAi().catch(() => undefined);
    await refreshPending();
  }

  async function discard(id: string) {
    await deletePendingAi(id);
    if (active?.id === id) setActive(null);
    await refreshPending();
  }
  useBackHandler(!!draft, () => {
    setDraft(null);
    setActive(null);
  });
  // Al cerrar la hoja se apaga el micrófono: si no, seguiría grabando hasta el corte automático.
  useEffect(
    () => () => {
      alive.current = false;
      rec.current?.cancel();
      rec.current = null;
    },
    [],
  );

  async function mic() {
    setError('');
    try {
      if (!rec.current) {
        const started = await startRecording(() => void mic());
        if (!alive.current) {
          started.cancel();
          return;
        }
        rec.current = started;
        setRecording(true);
        return;
      }
      const current = rec.current;
      rec.current = null;
      setRecording(false);
      setBusy(true);
      const audio = await current.stop();
      const r = await apiJson<{ text?: string }>('/api/meals/transcribe', {
        method: 'POST',
        body: JSON.stringify({ audio }),
      });
      if (r.text) setText((t) => `${t} ${r.text}`.trim());
      else setError('No te escuché bien. Escríbelo o intenta de nuevo.');
    } catch {
      setError('No se pudo usar el micrófono o no hay señal.');
    }
    setBusy(false);
  }

  async function interpret() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await saveForLater();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await apiJson<QuickLogDraft & { error?: string; crisis?: 'crisis' | 'alimentacion'; message?: string }>(
        '/api/ai/quick-log',
        { method: 'POST', body: JSON.stringify({ text }) },
      );
      if (r.crisis && r.message)
        setError(r.message + (r.crisis === 'crisis' ? ' Si estás en peligro inmediato, llama al 911.' : ''));
      else if (r.error) setError('No entendí. Prueba con: "nadé 1500 en 40 min y tomé 500 ml".');
      else {
        setDraft(r);
        setMinutes(r.workout?.duration_min ? String(r.workout.duration_min) : '');
      }
    } catch {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setBusy(false);
        await saveForLater();
        return;
      }
      setError('Necesitas señal para interpretar el dictado.');
    }
    setBusy(false);
  }

  async function confirm() {
    if (!draft) return;
    const w = draft.workout;
    const dur = Number(minutes);
    if (w && !(dur > 0)) {
      setError('Escribe cuántos minutos duró el entreno.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (w) {
        await save('workout', {
          id: newId(),
          local_date: targetDate,
          started_at: null,
          kind: KIND[w.activity] ?? 'other',
          activity: w.activity,
          stroke: w.stroke,
          duration_min: dur,
          distance_m: w.distance_m,
          rpe: w.rpe,
          source: 'manual',
        });
      }
      if (draft.water_ml) await addWater(targetDate, draft.water_ml);
      if (draft.pain.length) {
        // Baja primero lo del servidor (p. ej. sueño de Health Connect) para no pisarlo con nulls al fusionar.
        await syncWithin();
        const prev = await localDb.table('wellness').get(targetDate);
        const base = prev && !prev.deleted_at ? prev : { source: 'manual' };
        let old: { region: string; level: number }[] = [];
        try {
          old = JSON.parse(base.pain_regions ?? '[]');
        } catch {
          /* se reemplaza */
        }
        const merged = [...old.filter((o) => !draft.pain.some((p) => p.region === o.region)), ...draft.pain];
        await save('wellness', {
          ...base,
          deleted_at: null,
          local_date: targetDate,
          pain_regions: JSON.stringify(merged),
        });
      }
      if (active) await deletePendingAi(active.id).catch(() => undefined);
      void syncNow().catch(() => undefined);
      if (w || draft.pain.length) window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: targetDate }));
      onDone('Registrado');
    } catch {
      setError('No se pudo guardar. Intenta de nuevo.');
      setBusy(false);
    }
  }

  return (
    <div class="quicklog">
      {!draft ? (
        <>
          {pending.length > 0 && (
            <section aria-label="Dictados pendientes">
              <strong>Dictados pendientes</strong>
              <ul class="hits">
                {pending.map((entry) => (
                  <li key={entry.id} class="recipe-row">
                    <div>
                      <span>{entry.text}</span>
                      <div class="muted">
                        {entry.status === 'pending' && 'Pendiente de conexión'}
                        {entry.status === 'processing' && 'Interpretando…'}
                        {entry.status === 'ready' && 'Listo para confirmar'}
                        {entry.status === 'error' && (entry.error || 'No se pudo interpretar')}
                      </div>
                    </div>
                    <div class="chips">
                      {entry.status === 'ready' && (
                        <button type="button" class="btn primary" onClick={() => review(entry)}>
                          Revisar
                        </button>
                      )}
                      {entry.status === 'error' && (
                        <button type="button" class="btn" onClick={() => void retry(entry)}>
                          Reintentar
                        </button>
                      )}
                      <button type="button" class="link alert" onClick={() => void discard(entry.id)}>
                        Descartar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <label>
            Cuéntame en una frase
            <textarea
              rows={3}
              maxLength={500}
              value={text}
              placeholder="Nadé 1500 crol en 40 min moderado, tomé 500 ml y me molesta el hombro"
              onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
            />
          </label>
          {voiceSupported() && (
            <button type="button" class="btn full" disabled={busy} onClick={() => void mic()}>
              {recording ? 'Detener' : 'Dictar'}
            </button>
          )}
          <button
            type="button"
            class="btn primary full"
            disabled={busy || recording || text.trim().length < 3}
            onClick={() => void interpret()}
          >
            {busy ? 'Un momento…' : 'Interpretar'}
          </button>
          {onBack && (
            <button type="button" class="btn full" disabled={busy} onClick={onBack}>
              Volver
            </button>
          )}
        </>
      ) : (
        <>
          <ul class="quicklog-draft">
            {draft.workout && (
              <li>
                <strong>{ACTIVITY[draft.workout.activity]}</strong>
                {draft.workout.distance_m ? ` · ${draft.workout.distance_m} m` : ''}
                {draft.workout.stroke ? `${draft.workout.distance_m ? ' ' : ' · '}${draft.workout.stroke}` : ''}
                <label>
                  Minutos
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    value={minutes}
                    onInput={(e) => setMinutes((e.target as HTMLInputElement).value)}
                  />
                </label>
              </li>
            )}
            {draft.water_ml != null && (
              <li>
                <strong>Agua</strong> · {draft.water_ml} ml
              </li>
            )}
            {draft.pain.map((p) => (
              <li key={p.region}>
                <strong>{REGION[p.region]}</strong> · molestia {p.level}/10
                <button
                  type="button"
                  class="link alert"
                  onClick={() => setDraft({ ...draft, pain: draft.pain.filter((x) => x !== p) })}
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
          <button type="button" class="btn primary full" disabled={busy} onClick={() => void confirm()}>
            Guardar todo
          </button>
          <button
            type="button"
            class="btn full"
            onClick={() => {
              setDraft(null);
              setActive(null);
            }}
          >
            Corregir frase
          </button>
        </>
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
