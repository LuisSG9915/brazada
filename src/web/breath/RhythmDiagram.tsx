import type { Phase, PhaseType } from '../../shared/breath/phases';

type Segment = {
  kind: 'inhale' | 'hold' | 'exhale';
  ms: number;
  label: string;
  topupPct?: number;
  ariaText: string;
};

const fmtSec = (ms: number): string => {
  const sec = ms / 1000;
  return Number.isInteger(sec) ? String(sec) : String(Math.round(sec * 10) / 10);
};

const ARIA_PHASE: Record<PhaseType, string> = {
  inhale: 'inhala',
  inhale_topup: 'sorbo extra',
  hold: 'sostén',
  exhale: 'exhala',
};

function buildSegments(phases: readonly Phase[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i];
    const next = phases[i + 1];
    if (p.type === 'inhale' && next?.type === 'inhale_topup') {
      const total = p.ms + next.ms;
      out.push({
        kind: 'inhale',
        ms: total,
        label: `${fmtSec(p.ms)}+${fmtSec(next.ms)}`,
        topupPct: (p.ms / total) * 100,
        ariaText: `inhala ${fmtSec(p.ms)} s y sorbo extra ${fmtSec(next.ms)} s`,
      });
      i += 1;
      continue;
    }
    const kind: Segment['kind'] =
      p.type === 'exhale' ? 'exhale' : p.type === 'hold' ? 'hold' : 'inhale';
    out.push({
      kind,
      ms: p.ms,
      label: fmtSec(p.ms),
      ariaText: `${ARIA_PHASE[p.type]} ${fmtSec(p.ms)} s`,
    });
  }
  return out;
}

/**
 * Diagrama visual proporcional de las fases de respiración (`4 · 4 · 4 · 4`, `2+1 · 6`, `5.5 · 5.5`).
 * La doble inhalación se funde en un segmento con muesca interna para reflejar la subida continua.
 * Las etiquetas numéricas van debajo de la barra para que fases cortas (`0.5 s`) no se recorten.
 */
export function RhythmDiagram({ phases, compact = false }: { phases: readonly Phase[]; compact?: boolean }) {
  const segments = buildSegments(phases);
  const total = segments.reduce((sum, s) => sum + s.ms, 0);
  if (total <= 0) return null;
  const aria = `Ritmo: ${segments.map((s) => s.ariaText).join(', ')}`;

  return (
    <div class={compact ? 'breath-diagram compact' : 'breath-diagram'} role="img" aria-label={aria}>
      <div class="breath-diagram-bars" aria-hidden="true">
        {segments.map((s, idx) => (
          <span
            key={idx}
            class={`breath-seg breath-seg-${s.kind}`}
            style={{ flexGrow: s.ms }}
          >
            {s.topupPct !== undefined && (
              <span class="breath-seg-notch" style={{ left: `${s.topupPct}%` }} />
            )}
          </span>
        ))}
      </div>
      <div class="breath-diagram-labels num" aria-hidden="true">
        {segments.map((s) => s.label).join(' · ')}
      </div>
    </div>
  );
}
