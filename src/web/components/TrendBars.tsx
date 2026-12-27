import type { Range } from '../../shared/sleep';
import type { TrendView } from '../../shared/sleep-trends';

const W = 320,
  H = 110,
  AXIS = 16;
const DOW = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const MONTHS = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function labelOf(view: TrendView, key: string): string | null {
  if (view === 'week') return DOW[new Date(`${key}T00:00:00Z`).getUTCDay()];
  if (view === 'year') return MONTHS[Number(key.slice(5)) - 1];
  const d = Number(key.slice(8));
  return d === 1 || d % 5 === 0 ? String(d) : null;
}

type Props = {
  title: string;
  view: TrendView;
  buckets: { key: string; value: number | null }[];
  max: number;
  fmt: (v: number) => string;
  target?: Range;
  bandOf?: (v: number) => string;
};

/** Barras por día (semana y mes) o por mes (año). Con `target`, sombrea el rango recomendado; con `bandOf`, colorea por nivel. */
export function TrendBars({ title, view, buckets, max, fmt, target, bandOf }: Props) {
  const n = buckets.length,
    slot = W / n,
    bw = Math.max(2, slot * (view === 'month' ? 0.64 : 0.62));
  const y = (v: number) => H - (Math.min(v, max) / max) * H;
  const has = buckets.some((b) => b.value != null);
  return (
    <figure class="trend-bars">
      <figcaption>
        <strong>{title}</strong>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H + AXIS}`}
        role="img"
        aria-label={`${title}: ${
          has
            ? buckets
                .filter((b) => b.value != null)
                .map((b) => `${b.key} ${fmt(b.value as number)}`)
                .join(', ')
            : 'sin datos'
        }`}
      >
        {target && (
          <rect
            class="trend-target"
            x="0"
            width={W}
            y={y(target.high)}
            height={Math.max(0, y(target.low) - y(target.high))}
          />
        )}
        {buckets.map((b, i) => {
          const x = i * slot + (slot - bw) / 2;
          const l = labelOf(view, b.key);
          return (
            <g key={b.key}>
              {b.value != null && b.value > 0 && (
                <rect
                  class={`trend-bar${bandOf ? ` band-${bandOf(b.value)}` : ''}`}
                  x={x}
                  width={bw}
                  y={y(b.value)}
                  height={H - y(b.value)}
                  rx={Math.min(4, bw / 2)}
                />
              )}
              {l && (
                <text class="trend-tick" x={x + bw / 2} y={H + 12} text-anchor="middle">
                  {l}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {!has && <p class="muted trend-empty">Sin noches registradas en este periodo.</p>}
    </figure>
  );
}
