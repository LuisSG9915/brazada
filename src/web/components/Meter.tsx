import { zoneFor, ZONE_LABEL, type Range } from '../../shared/sleep';

type Props = { value: number; range: Range; min: number; max: number; label: string };

/** Medidor de tres zonas (Bajo · Estable · Alto) con marcador. Fuera de rango en ámbar, dentro en verde. */
export function Meter({ value, range, min, max, label }: Props) {
  const zone = zoneFor(value, range);
  const span = max - min || 1;
  const pos = (n: number) => Math.max(0, Math.min(1, (n - min) / span)) * 100;
  const a = pos(range.low),
    b = pos(range.high);
  return (
    <div class={`meter zone-${zone}`} role="img" aria-label={`${label}: ${ZONE_LABEL[zone]}`}>
      <div class="meter-track">
        <i class="meter-seg" style={{ left: 0, width: `${a}%` }} />
        <i class="meter-seg mid" style={{ left: `${a}%`, width: `${b - a}%` }} />
        <i class="meter-seg" style={{ left: `${b}%`, width: `${100 - b}%` }} />
        <b class="meter-dot" style={{ left: `${pos(value)}%` }} />
      </div>
      <span class="meter-label">{ZONE_LABEL[zone]}</span>
    </div>
  );
}
