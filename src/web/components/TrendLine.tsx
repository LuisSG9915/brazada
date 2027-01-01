import type { TrendView } from '../../shared/sleep-trends';
import { labelOf } from './TrendBars';

const W = 320,
  H = 110,
  AXIS = 16,
  PAD_L = 30,
  TOP = 8;

type Props = {
  title: string;
  view: TrendView;
  buckets: { key: string; value: number | null }[];
  fmt: (v: number) => string;
  color: string;
  /** Etiqueta del eje; por defecto, la de `view`. */
  label?: (key: string, i: number) => string | null;
};

/** Línea con puntos por día o mes. Escala el eje a los datos (no desde cero) y corta la línea donde faltan valores. */
export function TrendLine({ title, view, buckets, fmt, color, label }: Props) {
  const vals = buckets.map((b) => b.value).filter((v): v is number => v != null);
  if (!vals.length) return null;
  const lo = Math.min(...vals),
    hi = Math.max(...vals),
    mid = (lo + hi) / 2;
  const span = Math.max(hi - lo, Math.abs(mid) * 0.1, 1) * 1.3;
  const max = mid + span / 2;
  // Con datos sin negativos (minutos, kcal), el eje no baja de cero.
  const min = lo >= 0 ? Math.max(0, mid - span / 2) : mid - span / 2;
  const n = buckets.length,
    slot = (W - PAD_L) / n;
  const x = (i: number) => PAD_L + i * slot + slot / 2;
  const y = (v: number) => TOP + (H - TOP) * (1 - (v - min) / (max - min));
  const axis = (v: number) => (span >= 6 ? Math.round(v) : Math.round(v * 10) / 10);
  // Tramos continuos: un null corta la línea.
  const runs: [number, number][][] = [];
  buckets.forEach((b, i) => {
    if (b.value == null) {
      runs.push([]);
      return;
    }
    if (!runs.length) runs.push([]);
    runs[runs.length - 1].push([x(i), y(b.value)]);
  });
  const tick = label ?? ((key: string) => labelOf(view, key));
  const dot = view === 'month' ? 2 : 3.2;
  return (
    <figure class="trend-line">
      <figcaption>
        <strong>{title}</strong>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H + AXIS}`}
        role="img"
        aria-label={`${title}: ${buckets
          .filter((b) => b.value != null)
          .map((b) => `${b.key} ${fmt(b.value as number)}`)
          .join(', ')}`}
      >
        {[max, (min + max) / 2, min].map((v, i) => (
          <g key={i}>
            <line class="trend-grid" x1={PAD_L} x2={W} y1={y(v)} y2={y(v)} />
            <text class="trend-tick" x={PAD_L - 4} y={y(v) + 3} text-anchor="end">
              {axis(v)}
            </text>
          </g>
        ))}
        {runs
          .filter((r) => r.length > 1)
          .map((r, i) => (
            <polyline
              key={i}
              points={r.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ')}
              fill="none"
              stroke={color}
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          ))}
        {buckets.map((b, i) => (
          <g key={b.key}>
            {b.value != null && <circle cx={x(i)} cy={y(b.value)} r={dot} fill={color} />}
            {tick(b.key, i) && (
              <text class="trend-tick" x={x(i)} y={H + 12} text-anchor="middle">
                {tick(b.key, i)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </figure>
  );
}
