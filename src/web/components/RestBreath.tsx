import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  REST_RHYTHMS,
  guideAt,
  planRest,
  replan,
  restFitsGuide,
  type Guide,
  type RestRhythm,
} from '../../shared/breath/rest-guide';
import { PHASE_TEXT } from '../breath/BreathSessionView';
import { playHaptic } from '../breath/haptics';
import { StageRing, reducedMotion } from './RhythmStage';

export const REST_BREATH_KEY = 'brazada.rest_breath';
const LABEL: Record<RestRhythm, string> = {
  bajar: 'Recuperar',
  suave: 'Suave',
  suspiro: 'Suspiro',
  off: 'Sin guía',
};
const TICK_MS = 100;

function loadRhythm(): RestRhythm {
  try {
    const v = localStorage.getItem(REST_BREATH_KEY);
    return REST_RHYTHMS.find((r) => r === v) ?? 'bajar';
  } catch {
    return 'bajar';
  }
}

/** Lo que cambia en pantalla; el tamaño del círculo va por referencia. */
const textOf = (g: Guide | null): string =>
  !g
    ? ''
    : g.kind === 'settle'
      ? 'Recupera el aire'
      : g.kind === 'ready'
        ? 'Prepárate'
        : `${PHASE_TEXT[g.phase]} ${g.left}`;

/** Círculo del descanso con su reloj dentro: marca una respiración tranquila mientras queda tiempo. */
export function RestBreath({
  part,
  totalMs,
  leftMs,
  paused,
  vibrates,
  enabled,
  children,
}: {
  part: number;
  totalMs: number;
  /** Lo que falta ahora mismo, sin redondear. */
  leftMs: () => number;
  paused: boolean;
  vibrates: boolean;
  /** Falso en un cambio de superserie o si ya no sigue nada. */
  enabled: boolean;
  children: ComponentChildren;
}) {
  const [rhythm, setRhythm] = useState(loadRhythm);
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const dot = useRef<HTMLSpanElement>(null);
  const plan = useRef(planRest(rhythm, totalMs));
  const felt = useRef(-1);
  const left = useRef(leftMs);
  left.current = leftMs;
  const buzz = useRef(vibrates);
  buzz.current = vibrates;

  useEffect(() => {
    const still = reducedMotion();
    const tick = () => {
      const elapsed = Math.max(0, totalMs - left.current());
      plan.current = replan(plan.current, { rhythm, totalMs }, elapsed);
      const g = enabled ? guideAt(plan.current, elapsed) : null;
      setText(textOf(g));
      setHint(g?.kind === 'breathe' ? g.hint : null);
      if (dot.current && !still)
        dot.current.style.transform = `scale(${g?.kind === 'breathe' ? 0.68 + 0.32 * g.level : 0.68})`;
      // Al reanudar el reloj puede volver un segundo atrás: la misma fase no se avisa dos veces.
      if (g?.kind === 'breathe' && !paused && g.since > felt.current && document.visibilityState === 'visible') {
        felt.current = g.since;
        playHaptic(g.phase, buzz.current);
      }
    };
    tick();
    if (paused || !enabled) return;
    const t = setInterval(tick, TICK_MS);
    return () => clearInterval(t);
  }, [rhythm, totalMs, paused, enabled]);

  function pick(r: RestRhythm) {
    setRhythm(r);
    try {
      localStorage.setItem(REST_BREATH_KEY, r);
    } catch {
      /* sin almacenamiento */
    }
  }

  return (
    <>
      <StageRing tone="rest" part={part}>
        <span ref={dot} class="breath-dot" aria-hidden="true" />
        {children}
      </StageRing>
      {/* Un lector de pantalla leería cada fase encima del descanso: para eso está la pantalla de Respiración. */}
      {text && (
        <p class="rest-breath" aria-hidden="true">
          <strong>{text}</strong>
          {hint && <span class="muted">{hint}</span>}
        </p>
      )}
      {enabled && restFitsGuide(totalMs) && (
        <details class="rest-rhythm">
          <summary>
            Respiración: {LABEL[rhythm]} <span class="link">Cambiar</span>
          </summary>
          <div class="chips" role="group" aria-label="Respiración en el descanso">
            {REST_RHYTHMS.map((r) => (
              <button
                key={r}
                type="button"
                class={r === rhythm ? 'chip on' : 'chip'}
                aria-pressed={r === rhythm}
                onClick={() => pick(r)}
              >
                {LABEL[r]}
              </button>
            ))}
          </div>
          <p class="muted field-hint">Si te mareas, respira normal.</p>
        </details>
      )}
    </>
  );
}
