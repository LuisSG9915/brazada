import type { EnergyResult } from '../../shared/energy';
import { Jargon } from './Jargon';
import { formatHours } from '../../shared/sleep';
import type { Day } from '../day-local';
import { SleepSummaryCard } from './SleepSummaryCard';
import { breathHref } from '../../shared/breath/recommender';

const LEVEL_LABEL = { alta: 'Energía alta', normal: 'Energía normal', baja: 'Energía baja' } as const;

type Props = {
  wellness: Day['wellness'];
  night: Day['sleep_night'];
  energy: EnergyResult | null;
  detail: boolean;
  suffix: string;
  /** La persona aún no reporta cómo se siente y Siguiente paso no lo está pidiendo ya. */
  askCheckin: boolean;
};

/** Pilar de descanso: sueño de anoche y energía estimada, con su explicación plegada. */
export function RestCard({ wellness, night, energy, detail, suffix, askCheckin }: Props) {
  const sleepH = wellness?.sleep_h ?? null;
  return (
    <section class="card pillar pillar-rest" aria-label="Pilar de descanso">
      <h2>Descanso</h2>
      {sleepH != null && night && (
        <SleepSummaryCard href={`/sueno${suffix}`} sleepH={sleepH} segments={night.segments} score={night.score} />
      )}
      {sleepH != null && !night && (
        <a class="sleep-card" href={`/sueno${suffix}`}>
          <p class="sleep-line">
            Anoche dormiste <span class="num">{formatHours(sleepH)}</span>
            {detail && wellness?.sleep_quality ? (
              <span class="muted"> · calidad {wellness.sleep_quality} de 7 (1 = muy bien)</span>
            ) : null}
          </p>
        </a>
      )}
      {sleepH == null && <p class="muted">Sin sueño registrado.</p>}
      {energy?.level && (
        <details class="more rest-energy">
          <summary>
            <span class="energy-level" data-level={energy.level}>
              {LEVEL_LABEL[energy.level]}
            </span>{' '}
            <span class="energy-why">· ver por qué</span>
          </summary>
          {energy.notes.length > 0 && (
            <ul class="energy-notes">
              {energy.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {energy.baseInsuficiente && (
            <p class="muted">
              Con 5 días de reloj tendrás tu base personal de <Jargon term="VFC" /> y <Jargon term="FC en reposo" />.
            </p>
          )}
          <p class="muted energy-disclaimer">Estimación de bienestar, no es un diagnóstico médico.</p>
        </details>
      )}
      {energy?.level === 'baja' && (
        <a class="btn energy-breath" href={breathHref({ patternId: 'suave', minutes: 3, trigger: 'manual' })}>
          Probar un ejercicio de respiración
        </a>
      )}
      {askCheckin && (
        <a class="link pillar-more" href={`/checkin${suffix}`}>
          Hacer check-in
        </a>
      )}
    </section>
  );
}
