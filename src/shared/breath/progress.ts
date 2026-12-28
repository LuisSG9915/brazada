/** Progresión: ofrecer, una vez cada 30 días como mucho, pasar de 3 a 5 minutos en un ritmo ya practicado. */
import { addDays } from '../dates';
import type { PracticeHistoryRow } from './history';
import type { PatternId } from './patterns';
import { isNightHour, MOOD_LOW, type Suggestion } from './recommender';

export const NEXT_MINUTES = 5;
export type AcceptedMinutes = Partial<Record<PatternId, typeof NEXT_MINUTES>>;

/** Coherente ya empieza en 5 minutos; los demás que faltan son cortos a propósito o propios de la persona. */
const GROWS: readonly PatternId[] = ['suave', 'caja', '478', 'bajar'];
const MIN_SESSIONS = 3;
export const PROGRESS_WINDOW_DAYS = 14;
const ASK_AGAIN_DAYS = 30;
const SECONDS = { min: 160, max: 240 };

export type ProgressInput = {
  /** La que acaba de terminar, ya guardada. */
  session: PracticeHistoryRow;
  /** Historial reciente; puede incluir la actual. */
  rows: readonly PracticeHistoryRow[];
  /** Hora local, 0–23. */
  hour: number;
  acceptedMinutes: number | null;
  /** Fecha local de la última vez que se preguntó por este ritmo. */
  askedOn: string | null;
};

const moodFell = (r: PracticeHistoryRow): boolean =>
  typeof r.mood_before === 'number' && typeof r.mood_after === 'number' && r.mood_after < r.mood_before;

export function shouldOfferFive({ session, rows, hour, acceptedMinutes, askedOn }: ProgressInput): boolean {
  const today = session.local_date;
  if (!GROWS.some((id) => id === session.pattern) || acceptedMinutes !== null) return false;
  if (session.trigger_context === 'sos' || session.trigger_context === 'night' || isNightHour(hour)) return false;
  if (typeof session.mood_after === 'number' && session.mood_after <= MOOD_LOW) return false;
  if (askedOn !== null && addDays(askedOn, ASK_AGAIN_DAYS) > today) return false;

  const from = addDays(today, -(PROGRESS_WINDOW_DAYS - 1));
  const counts = (r: PracticeHistoryRow) =>
    r.kind === 'respiracion' &&
    !r.deleted_at &&
    r.pattern === session.pattern &&
    (r.custom_phases ?? null) === (session.custom_phases ?? null) &&
    r.local_date >= from &&
    r.local_date <= today &&
    typeof r.duration_sec === 'number' &&
    r.duration_sec >= SECONDS.min &&
    r.duration_sec <= SECONDS.max;
  if (!counts(session)) return false;
  const practiced = [session, ...rows.filter((r) => r.id !== session.id && counts(r))];
  return practiced.length >= MIN_SESSIONS && !practiced.some(moodFell);
}

/** La duración aceptada manda sobre la de la regla. SOS y Suspiro siempre duran 90 s. */
export function withAcceptedMinutes<T extends Suggestion>(s: T, accepted: AcceptedMinutes): T {
  const minutes = s.trigger === 'sos' || s.patternId === 'suspiro' ? undefined : accepted[s.patternId];
  return minutes === undefined ? s : { ...s, minutes };
}
