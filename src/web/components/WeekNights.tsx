import { formatHours, scoreBand, type SleepScore } from '../../shared/sleep';
import { formatShortDateEs } from '../../shared/dates';

/** 7.2 → "7:12" */
const hm = (h: number) => {
  const t = Math.round(h * 60);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
export type WeekNight = { date: string; sleep_h: number | null; score: SleepScore | null };

/** Calendario semanal (lunes a domingo): una burbuja por noche con duración y puntuación; cada día enlaza a su pantalla. */
export function WeekNights({ nights, selected, today }: { nights: WeekNight[]; selected: string; today: string }) {
  return (
    <section class="card week-nights" aria-label="Calendario de la semana">
      <h2>Esta semana</h2>
      <ul>
        {nights.map((n, i) => {
          const future = n.date > today;
          const band = n.score ? scoreBand(n.score.score) : null;
          const label = `${formatShortDateEs(n.date)}: ${n.sleep_h != null ? formatHours(n.sleep_h) : 'sin datos'}${n.score ? `, puntuación ${n.score.score}` : ''}`;
          const body = (
            <>
              <span class="wn-dow muted">{DOW[i]}</span>
              <span class="wn-day num">{Number(n.date.slice(8))}</span>
              <span class="wn-hours num">{n.sleep_h != null ? hm(n.sleep_h) : '–'}</span>
              <span class={`wn-score num${band ? ` band-${band}` : ''}`}>{n.score ? n.score.score : '–'}</span>
            </>
          );
          return (
            <li key={n.date}>
              {future ? (
                <span class="wn-cell future" aria-label={label}>
                  {body}
                </span>
              ) : (
                <a
                  class={`wn-cell${n.date === selected ? ' sel' : ''}${n.date === today ? ' today' : ''}`}
                  href={`/sueno?date=${n.date}`}
                  aria-label={label}
                  aria-current={n.date === selected ? 'date' : undefined}
                >
                  {body}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
