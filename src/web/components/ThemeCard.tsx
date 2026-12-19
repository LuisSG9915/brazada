import { useState } from 'preact/hooks';
import { getThemePref, setThemePref, type ThemePref } from '../theme';

const OPTS: { v: ThemePref; label: string }[] = [
  { v: 'auto', label: 'Automático' },
  { v: 'light', label: 'Claro' },
  { v: 'dark', label: 'Oscuro' },
];

/** Apariencia: sigue al teléfono o se fija en claro u oscuro. */
export function ThemeCard() {
  const [pref, setPref] = useState<ThemePref>(() => getThemePref());
  return (
    <section class="card" aria-label="Apariencia">
      <h2>Apariencia</h2>
      <div class="theme-opts" role="group" aria-label="Tema">
        {OPTS.map((o) => (
          <button key={o.v} type="button" class="btn" aria-pressed={pref === o.v}
            onClick={() => { setThemePref(o.v); setPref(o.v); }}>{o.label}</button>
        ))}
      </div>
      <p class="muted">Automático sigue el modo claro u oscuro de tu teléfono.</p>
    </section>
  );
}
