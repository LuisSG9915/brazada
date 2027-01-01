import { finishedDays, type ProgressDay } from '../../shared/progress';

import { todayLocal } from '../today';

const DOW = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
export const dowLabel = (date: string) => DOW[new Date(`${date}T00:00:00Z`).getUTCDay()];

type Props = {
  title: string;
  unit: string;
  days: ProgressDay[];
  pick: (d: ProgressDay) => number;
  target: number | null;
  color: string;
};

/** Barras de los últimos 7 días contra la meta (línea punteada). El promedio va en texto, sin el día en curso. */
export function WeekBars({ title, unit, days, pick, target, color }: Props) {
  const week = days.slice(-7);
  const values = week.map(pick);
  const max = Math.max(target ?? 0, ...values, 1) * 1.12;
  const logged = week.filter((d) => d.meals > 0);
  // Con datos guardados de otro día, el último ya terminó y sí cuenta.
  const today = todayLocal();
  const averaged = finishedDays(logged, (d) => d.date === today);
  const avg = averaged.length ? Math.round(averaged.reduce((s, d) => s + pick(d), 0) / averaged.length) : 0;
  const W = 280,
    H = 110,
    gap = 10,
    bw = (W - gap * 6) / 7;
  const y = (v: number) => H - (v / max) * H;
  return (
    <figure class="week-bars">
      <figcaption>
        <strong>{title}</strong>
        <span class="muted">
          {logged.length ? (
            <>
              promedio{averaged.length < logged.length ? ' sin hoy' : ''} <span class="num">{avg}</span> {unit}
            </>
          ) : (
            'sin registros esta semana'
          )}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H + 18}`}
        role="img"
        aria-label={`${title}, últimos 7 días: ${week.map((d, i) => `${dowLabel(d.date)} ${Math.round(values[i])}`).join(', ')} ${unit}${target ? `. Meta ${Math.round(target)} ${unit}` : ''}`}
      >
        {week.map((d, i) => {
          const x = i * (bw + gap),
            h = Math.max(values[i] > 0 ? 3 : 0, H - y(values[i]));
          return (
            <g key={d.date}>
              <rect x={x} y={H - h} width={bw} height={h} rx="5" fill={color} opacity={d.meals > 0 ? 1 : 0.3} />
              <text x={x + bw / 2} y={H + 14} text-anchor="middle" font-size="11" fill="currentColor" class="muted">
                {dowLabel(d.date)}
              </text>
            </g>
          );
        })}
        {target ? (
          <line
            x1="0"
            x2={W}
            y1={y(target)}
            y2={y(target)}
            stroke="var(--ink-2)"
            stroke-width="1.5"
            stroke-dasharray="4 4"
          />
        ) : null}
      </svg>
    </figure>
  );
}
