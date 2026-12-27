import type { VitalSpec } from '../vitals';

const R = 24;
const C = 2 * Math.PI * R;

/** Un anillo de «Tu cuerpo hoy»: enlace a la pantalla completa. El arco usa atributos SVG (sin `style`, por la CSP). */
export function VitalRing({ spec }: { spec: VitalSpec }) {
  const pct = Math.max(0, Math.min(100, spec.pct));
  return (
    <a class={`vital-ring vital-ring--${spec.id}`} href={spec.href} aria-label={spec.aria}>
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">
        <circle class="vital-track" cx="32" cy="32" r={R} fill="none" stroke-width="6" />
        {pct > 0 && (
          <circle
            class="vital-arc"
            cx="32"
            cy="32"
            r={R}
            fill="none"
            stroke-width="6"
            stroke-linecap="round"
            stroke-dasharray={`${(pct / 100) * C} ${C}`}
            transform="rotate(-90 32 32)"
          />
        )}
      </svg>
      <span class="vital-value" aria-hidden="true">
        {spec.value}
      </span>
      <span class="vital-label" aria-hidden="true">
        {spec.label}
      </span>
    </a>
  );
}
