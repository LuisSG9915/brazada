import { addDays } from '../shared/dates';
import { weekKey } from './week-notes';

const KEY = 'brazada.week_review_seen';

/** Semana que se revisa en `today`: el domingo es la que termina y el lunes, la que acaba de terminar. */
const reviewedWeek = (today: string) => weekKey(addDays(today, -1));

/** Solo domingo o lunes: el resto de la semana la clave sería la de la revisión que aún no llega. */
const isReviewDay = (today: string) => new Date(`${today}T00:00:00Z`).getUTCDay() <= 1;

export function markWeekReviewSeen(today: string): void {
  if (!isReviewDay(today)) return;
  try {
    localStorage.setItem(KEY, reviewedWeek(today));
  } catch {
    /* sin almacenamiento */
  }
}

/** Domingo o lunes, si todavía no abrió la revisión de esa semana. */
export function weekReviewDue(today: string): boolean {
  if (!isReviewDay(today)) return false;
  try {
    return localStorage.getItem(KEY) !== reviewedWeek(today);
  } catch {
    return true;
  }
}
