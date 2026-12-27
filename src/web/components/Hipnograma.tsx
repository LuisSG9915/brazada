import { STAGE_ORDER, STAGE_LABEL, type StageSegment, type StageTotals } from '../../shared/sleep';
import { getUserTz } from '../today';

const hhmm = (t: number, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(t),
  );
const minOf = (t: number, tz: string) => Number(hhmm(t, tz).slice(3));

const W = 320,
  TOP = 4;
const dims = (compact: boolean) => {
  const lane = compact ? 9 : 22,
    gap = compact ? 3 : 8,
    axis = compact ? 0 : 20;
  return { lane, gap, axis, h: TOP + STAGE_ORDER.length * lane + (STAGE_ORDER.length - 1) * gap + axis };
};

/** Hipnograma: un carril por fase (despierto arriba, profundo abajo) con el tiempo en el eje horizontal. */
export function Hipnograma({
  segments,
  tz = getUserTz(),
  compact = false,
}: {
  segments: StageSegment[];
  tz?: string;
  compact?: boolean;
}) {
  if (!segments.length) return null;
  const { lane: LANE, gap: GAP, h: H } = dims(compact);
  const laneY = (stage: string) => TOP + STAGE_ORDER.indexOf(stage as never) * (LANE + GAP);
  const t0 = segments[0].start,
    t1 = segments[segments.length - 1].end,
    span = t1 - t0;
  const x = (t: number) => ((t - t0) / span) * W;
  const m0 = minOf(t0, tz);
  const ticks: number[] = [];
  for (let t = compact ? t1 : m0 === 0 ? t0 : t0 + (60 - m0) * 60_000; t < t1; t += 3_600_000) {
    if (x(t) > W * 0.15 && x(t) < W * 0.85) ticks.push(t);
  }
  return (
    <figure class={`hypno${compact ? ' compact' : ''}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Hipnograma de ${hhmm(t0, tz)} a ${hhmm(t1, tz)}: ${segments.map((s) => `${STAGE_LABEL[s.stage]} ${hhmm(s.start, tz)}`).join(', ')}`}
      >
        {STAGE_ORDER.map((k) => (
          <line key={k} class="hypno-lane" x1="0" x2={W} y1={laneY(k) + LANE / 2} y2={laneY(k) + LANE / 2} />
        ))}
        {segments.slice(1).map((s, i) => {
          const prev = segments[i];
          if (prev.stage === s.stage) return null;
          const xs = x(s.start);
          return (
            <line
              key={`c${i}`}
              class="hypno-link"
              x1={xs}
              x2={xs}
              y1={laneY(prev.stage) + LANE / 2}
              y2={laneY(s.stage) + LANE / 2}
            />
          );
        })}
        {segments.map((s, i) => (
          <rect
            key={i}
            class={`hypno-seg stage-${s.stage}`}
            x={x(s.start)}
            y={laneY(s.stage)}
            width={Math.max(2, x(s.end) - x(s.start))}
            height={LANE}
            rx="4"
          />
        ))}
        {ticks.map((t) => (
          <text key={t} class="hypno-tick" x={x(t)} y={H - 4} text-anchor="middle">
            {hhmm(t, tz)}
          </text>
        ))}
        {!compact && (
          <text class="hypno-tick" x="0" y={H - 4} text-anchor="start">
            {hhmm(t0, tz)}
          </text>
        )}
        {!compact && (
          <text class="hypno-tick" x={W} y={H - 4} text-anchor="end">
            {hhmm(t1, tz)}
          </text>
        )}
      </svg>
      {!compact && (
        <figcaption class="stage-legend">
          {STAGE_ORDER.map((k) => (
            <span key={k}>
              <i class={`dot stage-${k}`} aria-hidden="true" />
              {STAGE_LABEL[k]}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/** Barra apilada con la proporción de cada fase. */
export function StageBar({ totals }: { totals: StageTotals }) {
  return (
    <div
      class="stage-bar"
      role="img"
      aria-label={STAGE_ORDER.map((k) => `${STAGE_LABEL[k]} ${totals.stages[k].pct} %`).join(', ')}
    >
      {STAGE_ORDER.filter((k) => totals.stages[k].min > 0).map((k) => (
        <span key={k} class={`stage-${k}`} style={{ flexGrow: totals.stages[k].min }} />
      ))}
    </div>
  );
}
