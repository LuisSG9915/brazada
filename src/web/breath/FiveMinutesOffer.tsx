import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { addDays } from '../../shared/dates';
import type { PracticeHistoryRow } from '../../shared/breath/history';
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
  label,
  onAccept,
}: {
  session: PracticeHistoryRow;
  label: string;
  onAccept: () => void;
}) {
  const [before] = useState(loadProgress);
  const [hour] = useState(() => hourInTz());
  const [offer, setOffer] = useState(false);
  const [answer, setAnswer] = useState<'si' | 'no' | null>(null);
  const marked = useRef(false);
  const id = session.pattern;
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

  // Con el mismo cuadro que la muestra: salir enseguida también cuenta.
  useLayoutEffect(() => {
    if (answer) return;
    if (offer) {
      marked.current = true;
      setAsked(id, session.local_date);
    } else if (marked.current) {
      marked.current = false;
      setAsked(id, askedOn);
    }
  }, [offer, answer]);

  if (answer)
    return (
      <p class="breath-offer-done" role="status">
        {answer === 'si' ? `Listo: ${label} empezará en 5 minutos.` : 'Seguimos con 3 minutos.'}
      </p>
    );
  if (!offer) return null;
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
