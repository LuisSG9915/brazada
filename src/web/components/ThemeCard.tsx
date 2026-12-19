import { useState } from 'preact/hooks';
import { getThemePref, setThemePref, type ThemePref } from '../theme';
import { getUnits, setUnits } from '../units';
import type { UnitSystem } from '../../shared/units';

const OPTS: { v: ThemePref; label: string }[] = [
  { v: 'auto', label: 'Automático' },
  { v: 'light', label: 'Claro' },
  { v: 'dark', label: 'Oscuro' },
];

/** Apariencia: sigue al teléfono o se fija en claro u oscuro. */
export function ThemeCard() {
  const [pref, setPref] = useState<ThemePref>(() => getThemePref());
  const [units, setUnitsState] = useState<UnitSystem>(() => getUnits());
  return (
    <section id="apariencia" tabIndex={-1} class="card" aria-label="Apariencia y unidades">
      <h2>Apariencia y unidades</h2>
      <div class="theme-opts" role="group" aria-label="Tema">
        {OPTS.map((o) => (
          <button key={o.v} type="button" class="btn" aria-pressed={pref === o.v}
            onClick={() => { setThemePref(o.v); setPref(o.v); }}>{o.label}</button>
        ))}
      </div>
      <p class="muted">Automático sigue el modo claro u oscuro de tu teléfono.</p>
      <h3>Unidades</h3>
      <div class="theme-opts" role="group" aria-label="Unidades">
        {([['metric', 'Métricas (kg, cm)'], ['imperial', 'Imperiales (lb, pies)']] as const).map(([v, label]) => (
          <button key={v} type="button" class="btn" aria-pressed={units === v}
            onClick={() => { setUnits(v); setUnitsState(v); }}>{label}</button>
        ))}
      </div>
      <p class="muted">Cambia cómo se muestran y capturan peso, estatura, medidas, pesas y agua. Lo guardado no cambia. Vale para este dispositivo; recarga las pantallas abiertas para verlo.</p>
    </section>
  );
}
