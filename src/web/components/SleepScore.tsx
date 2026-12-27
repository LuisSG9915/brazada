import { Jargon } from './Jargon';
import { SCORE_WEIGHTS, SCORE_BAND_LABEL, scoreBand, type SleepScore } from '../../shared/sleep';

const R = 52,
  C = 2 * Math.PI * R;
const PARTS: { key: keyof typeof SCORE_WEIGHTS; label: string }[] = [
  { key: 'duration', label: 'Duración' },
  { key: 'deep', label: 'Profundo' },
  { key: 'rem', label: 'REM' },
  { key: 'continuity', label: 'Continuidad' },
  { key: 'regularity', label: 'Regularidad' },
];

/** Anillo con la puntuación 0–100, comparación con el promedio y desglose por componente. */
export function SleepScoreCard({ result, avg }: { result: SleepScore; avg: number | null }) {
  const band = scoreBand(result.score);
  const delta = avg == null ? null : result.score - avg;
  return (
    <section class="card score-card" aria-label="Puntuación de sueño">
      <div class="score-top">
        <div class={`score-ring band-${band}`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r={R} fill="none" class="score-track" stroke-width="12" />
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              class="score-arc"
              stroke-width="12"
              stroke-linecap="round"
              transform="rotate(-90 60 60)"
              stroke-dasharray={C}
              stroke-dashoffset={C * (1 - result.score / 100)}
            />
          </svg>
          <span class="score-num num" role="img" aria-label={`Puntuación ${result.score} de 100`}>
            {result.score}
          </span>
        </div>
        <div class="score-text">
          <h2>{SCORE_BAND_LABEL[band]}</h2>
          <p class="muted">
            <Jargon term="Puntuación de sueño" />
          </p>
          {delta != null && (
            <p class={`score-delta${delta === 0 ? '' : delta > 0 ? ' up' : ' down'}`}>
              {delta === 0 ? (
                'Igual que tu promedio'
              ) : (
                <>
                  <span class="num">
                    {delta > 0 ? '+' : '−'}
                    {Math.abs(delta)}
                  </span>{' '}
                  vs tu promedio ({avg})
                </>
              )}
            </p>
          )}
        </div>
      </div>
      <ul class="score-parts">
        {PARTS.filter((x) => result.parts[x.key] != null).map((x) => (
          <li key={x.key}>
            <span>{x.label}</span>
            <span class="score-bar" aria-hidden="true">
              <i style={{ width: `${Math.round((result.parts[x.key] as number) * 100)}%` }} />
            </span>
            <span class="num">{Math.round((result.parts[x.key] as number) * 100)}</span>
          </li>
        ))}
      </ul>
      <p class="muted field-hint">Puntuación propia de Tali Fitness, no es un diagnóstico.</p>
    </section>
  );
}
