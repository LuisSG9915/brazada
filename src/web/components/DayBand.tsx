import type { EnergyResult } from '../../shared/energy';
import type { KcalRange } from '../../shared/kcal-range';
import { kcalBand } from '../../shared/scene';
import { isGentleMode } from '../gentle-mode';

type Props = {
  energy: EnergyResult | null;
  proteinG: number;
  proteinTargetG: number | null;
  kcal: number;
  kcalTarget: number | null;
  kcalRange: KcalRange | null;
};

/** Las tres cifras del día. Sin dato se muestra "—"; la acción la ofrece Siguiente paso. */
export function DayBand({ energy, proteinG, proteinTargetG, kcal, kcalTarget, kcalRange }: Props) {
  const k = kcalBand(kcal, kcalTarget, kcalRange);
  const gentle = isGentleMode();
  return (
    <dl class="day-band" aria-label="Resumen del día">
      <div>
        <dt>Energía</dt>
        <dd class="num band-energy">{energy?.score ?? '—'}</dd>
        <dd class="band-note">{energy?.score != null ? 'de 100' : 'sin datos'}</dd>
      </div>
      <div>
        <dt>Proteína</dt>
        <dd class="num band-protein">
          {Math.round(proteinG)}
          <small> g</small>
        </dd>
        <dd class="band-note">{proteinTargetG != null ? `de ${Math.round(proteinTargetG)} g` : 'sin meta'}</dd>
      </div>
      {!gentle && (
        <div>
          <dt>Calorías</dt>
          <dd class="num band-kcal">{k.value}</dd>
          <dd class="band-note">{k.label}</dd>
        </div>
      )}
    </dl>
  );
}
