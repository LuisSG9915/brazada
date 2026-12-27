import { isGentleMode } from '../gentle-mode';

type Props = {
  label: string;
  unit: string;
  consumed: number;
  target: number | null;
  small?: boolean;
  floats?: number;
  tone?: 'default' | 'water';
};

/** Progreso como corchera: N flotadores, se pintan conforme se avanza hacia la meta. */
export function MacroBar({ label, unit, consumed, target, small, floats = 20, tone = 'default' }: Props) {
  const ratio = target ? consumed / target : 0;
  const on = Math.min(floats, Math.round(Math.min(ratio, 1) * floats));
  return (
    <div class={`lane${small ? ' small' : ''}${tone === 'water' ? ' water' : ''}`}>
      <div class="lane-head">
        <span class="lane-label">{label}</span>
        <span class="num">
          {Math.round(consumed)}
          {target ? <span class="muted"> / {Math.round(target)}</span> : null} {unit}
        </span>
      </div>
      <div
        class={`lane-rope${ratio > 1 && !isGentleMode() ? ' over' : ''}`}
        style={{ '--n': floats } as any}
        role="img"
        aria-label={target ? `${label}: ${Math.round(ratio * 100)} % de la meta` : `${label}: sin meta`}
      >
        {Array.from({ length: floats }, (_, i) => (
          <span key={i} style={{ '--i': i } as any} class={i < on ? 'on' : ''} />
        ))}
      </div>
    </div>
  );
}
