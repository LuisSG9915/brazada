export type RingSpec = {
  key: string;
  label: string;
  unit: string;
  consumed: number;
  target: number | null;
  color: string;
};

const RADII = [86, 64, 42];
const STROKE = 15;

/** Anillos concéntricos del día (el primero es el principal). El valor exacto va en el pie, no en el trazo. */
export function DayRing({ rings, centerValue, centerLabel }: { rings: RingSpec[]; centerValue: string; centerLabel: string }) {
  return (
    <div class="day-ring">
      <svg viewBox="0 0 200 200" role="img"
        aria-label={rings.map((r) => r.target ? `${r.label}: ${Math.round(Math.min(r.consumed / r.target, 9.99) * 100)} % de la meta` : `${r.label}: sin meta`).join('. ')}>
        {rings.slice(0, RADII.length).map((r, i) => {
          const rad = RADII[i];
          const c = 2 * Math.PI * rad;
          const ratio = r.target ? Math.min(r.consumed / r.target, 1) : 0;
          const done = !!r.target && r.consumed >= r.target;
          return (
            <g key={r.key} transform="rotate(-90 100 100)">
              <circle cx="100" cy="100" r={rad} fill="none" stroke={r.color} stroke-opacity="0.16" stroke-width={STROKE} />
              <circle class={`ring-arc${done ? ' done' : ''}`} cx="100" cy="100" r={rad} fill="none"
                stroke={done ? 'var(--ok)' : r.color} stroke-width={STROKE} stroke-linecap="round"
                stroke-dasharray={c} stroke-dashoffset={c * (1 - ratio)} style={{ opacity: ratio > 0 ? 1 : 0 }} />
            </g>
          );
        })}
      </svg>
      <div class="ring-center">
        {/* El «≈2200» no cabe en el hueco del anillo con la letra de siempre. */}
        <span class={centerValue.startsWith('≈') ? 'ring-value ring-value-range num' : 'ring-value num'}>{centerValue}</span>
        <span class="ring-caption">{centerLabel}</span>
      </div>
    </div>
  );
}
