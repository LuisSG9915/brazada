import { formatHours, scoreBand, stageTotals, STAGE_ORDER, STAGE_LABEL, type StageSegment } from '../../shared/sleep';
import { Hipnograma } from './Hipnograma';
import { IconMoon } from './Icons';

type Props = { href: string; sleepH: number; segments: StageSegment[]; score: number | null };

/** Tarjeta de sueño de Hoy: duración, puntuación, mini-hipnograma y % por fase. Enlaza a la pantalla de Sueño. */
export function SleepSummaryCard({ href, sleepH, segments, score }: Props) {
  const t = stageTotals(segments);
  return (
    <a
      class="card sleep-card sleep-summary"
      href={href}
      aria-label={`Sueño de anoche: ${formatHours(sleepH)}${score != null ? `, puntuación ${score}` : ''}. Ver detalle`}
    >
      <div class="ss-head">
        <span class="sleep-icon">
          <IconMoon size={18} />
        </span>
        <div class="ss-title">
          <p class="muted">Anoche dormiste</p>
          <p class="ss-hours num">{formatHours(sleepH)}</p>
        </div>
        {score != null && (
          <span class={`ss-score num band-${scoreBand(score)}`} aria-hidden="true">
            {score}
          </span>
        )}
      </div>
      <Hipnograma segments={segments} compact />
      <ul class="ss-phases">
        {STAGE_ORDER.map((k) => (
          <li key={k}>
            <i class={`dot stage-${k}`} aria-hidden="true" />
            <span class="muted">{STAGE_LABEL[k]}</span> <b class="num">{t.stages[k].pct}%</b>
          </li>
        ))}
      </ul>
    </a>
  );
}
