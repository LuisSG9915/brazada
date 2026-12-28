import { useEffect, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { cacheGentleMode, gentleProfile } from '../gentle-mode';
import type { ProfileData } from '../../shared/entities';
import {
  ED_SCREEN_QUESTIONS,
  ED_SUPPORT_MESSAGE,
  edPositiveLocked,
  edRescreenDue,
  edScreenPositive,
} from '../../shared/safety';

type Props = {
  /** En Hoy solo aparece cuando toca repetirlo; en Perfil siempre está disponible. */
  onlyWhenDue?: boolean;
  onResult?: (positive: boolean) => void;
};

/** Recribado de alimentación (SCOFF): se sugiere cada 6 meses. No se guardan las respuestas, solo el resultado. */
export function ReCribado({ onlyWhenDue, onResult }: Props) {
  const [due, setDue] = useState<boolean | null>(null);
  const [answers, setAnswers] = useState<(boolean | null)[]>(() => ED_SCREEN_QUESTIONS.map(() => null));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [kept, setKept] = useState(false);

  useEffect(() => {
    void localDb
      .table('profile')
      .get('profile')
      .then((row) => {
        // Sin perfil local aún (onboarding sin terminar) no se ofrece nada.
        setDue(row ? edRescreenDue(typeof row.ed_screen_at === 'string' ? row.ed_screen_at : null, new Date()) : false);
      })
      .catch(() => setDue(false));
  }, []);

  if (due === null || (onlyWhenDue && !due && result === null)) return null;
  const complete = answers.every((a) => a !== null);

  async function submit() {
    if (!complete) {
      setError('Responde las 5 preguntas.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const positive = edScreenPositive(answers);
      const prev: ProfileData = (await localDb.table('profile').get('profile')) ?? {};
      if (!positive && prev.ed_screen_positive === 1 && edPositiveLocked(prev.ed_screen_at, new Date())) {
        // Se conserva el resultado anterior (el servidor hace lo mismo): sin dar la vuelta a las protecciones.
        setKept(true);
        setDue(false);
        return;
      }
      await save('profile', { ...prev, ed_screen_positive: positive ? 1 : 0, ed_screen_at: new Date().toISOString() });
      cacheGentleMode(gentleProfile({ ...prev, ed_screen_positive: positive }));
      setResult(positive);
      setDue(false);
      onResult?.(positive);
      void syncNow().catch(() => undefined);
    } catch {
      setError('No se pudo guardar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (kept) {
    return (
      <section class="card" aria-label="Resultado del cuestionario" role="status">
        <p>
          Mantenemos tu resultado anterior por ahora: conviene dejar pasar unas semanas antes de repetirlo. Si algo
          cambió, hablarlo con un profesional de salud ayuda más que el cuestionario. {ED_SUPPORT_MESSAGE}
        </p>
      </section>
    );
  }

  if (result !== null) {
    return (
      <section class="card" aria-label="Resultado del cuestionario" role="status">
        <p>{result ? ED_SUPPORT_MESSAGE : 'Gracias por responder. Seguimos con tus metas.'}</p>
      </section>
    );
  }

  return (
    <section class="card" aria-label="Cómo te sientes con la comida">
      <details class="more" open={onlyWhenDue ? false : undefined}>
        <summary>{due ? 'Toca revisar cómo te sientes con la comida' : 'Cómo te sientes con la comida'}</summary>
        <p class="muted">Son 5 preguntas, cada 6 meses. No se guardan tus respuestas, solo el resultado.</p>
        {ED_SCREEN_QUESTIONS.map((q, i) => (
          <div key={i}>
            <p id={`rc-q-${i}`}>{q}</p>
            <div class="quick-opts n2" role="radiogroup" aria-labelledby={`rc-q-${i}`}>
              {([true, false] as const).map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  role="radio"
                  aria-checked={answers[i] === v}
                  class={answers[i] === v ? 'quick-opt on' : 'quick-opt'}
                  onClick={() => {
                    setError('');
                    setAnswers((cur) => cur.map((a, j) => (j === i ? v : a)));
                  }}
                >
                  {v ? 'Sí' : 'No'}
                </button>
              ))}
            </div>
          </div>
        ))}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <button type="button" class="btn primary full" disabled={busy} onClick={() => void submit()}>
          Guardar respuestas
        </button>
      </details>
    </section>
  );
}
