import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { addDays } from '../../shared/dates';
import type { PracticeHistoryRow } from '../../shared/breath/history';
import type { PatternId } from '../../shared/breath/patterns';
import { MOOD_LOW } from '../../shared/breath/recommender';
import { PROGRESS_WINDOW_DAYS, shouldOfferFive } from '../../shared/breath/progress';
import { localDb } from '../db/local';
import { hourInTz } from '../today';
import { loadProgress, setAsked } from './progress-store';

/**
 * Pregunta del resumen para pasar de 3 a 5 minutos. Mostrarla ya cuenta como hecha: ignorarla también espera
 * 30 días. Si el ánimo final la retira, la marca vuelve a como estaba. Usar con `key` por sesión.
 */
export function FiveMinutesOffer({
  session,
  patternId: id,
  label,
  moodAfter,
  onAccept,
}: {
  session: PracticeHistoryRow;
  /** El ritmo de `session`. */
  patternId: PatternId;
  label: string;
  /** Lo elegido ahora mismo: retira la pregunta sin esperar a que se guarde. */
  moodAfter: number | null;
  onAccept: () => void;
}) {
  const [before] = useState(loadProgress);
  const [hour] = useState(() => hourInTz());
  const [offer, setOffer] = useState(false);
  const [answer, setAnswer] = useState<'si' | 'no' | null>(null);
  const marked = useRef(false);
  const done = useRef<HTMLParagraphElement>(null);
  const askedOn = before.asked[id] ?? null;

  useEffect(() => {
    let alive = true;
    void localDb
      .table('practice_log')
      .where('local_date')
      .aboveOrEqual(addDays(session.local_date, -(PROGRESS_WINDOW_DAYS - 1)))
      .toArray()
      .catch(() => [])
      .then((rows: PracticeHistoryRow[]) => {
        if (!alive) return;
        setOffer(shouldOfferFive({ session, rows, hour, acceptedMinutes: before.minutes[id] ?? null, askedOn }));
      });
    return () => {
      alive = false;
    };
  }, [session]);

  const endedLow = moodAfter !== null && (moodAfter <= MOOD_LOW || moodAfter < (session.mood_before ?? 0));
  const shown = offer && !endedLow;

  // Con el mismo cuadro que la muestra: salir enseguida también cuenta.
  useLayoutEffect(() => {
    if (answer) return;
    if (shown) {
      marked.current = true;
      setAsked(id, session.local_date);
    } else if (marked.current) {
      marked.current = false;
      setAsked(id, askedOn);
    }
  }, [shown, answer]);

  // Los botones desaparecen al responder: el foco pasa al texto y el lector lo lee.
  useLayoutEffect(() => {
    if (answer) done.current?.focus();
  }, [answer]);

  if (answer)
    return (
      <p ref={done} class="breath-offer-done" tabIndex={-1}>
        {answer === 'si' ? `Listo: ${label} empezará en 5 minutos.` : 'Seguimos con 3 minutos.'}
      </p>
    );
  if (!shown) return null;
  return (
    <div class="breath-offer" role="group" aria-labelledby="breath-offer-title">
      <p id="breath-offer-title">¿Probamos 5 minutos la próxima vez?</p>
      <div class="row">
        <button
          type="button"
          class="btn"
          onClick={() => {
            setAnswer('si');
            onAccept();
          }}
        >
          Sí, 5 minutos
        </button>
        <button type="button" class="btn" onClick={() => setAnswer('no')}>
          Así está bien
        </button>
      </div>
    </div>
  );
}
