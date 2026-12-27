import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';

export const SPLASH_HOLD_MS = 600;

function vibrateShort(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(40);
    }
  } catch {
    // vibración no disponible
  }
}

/**
 * Botón anti-gotas: con `locked=false` dispara al tocar; con `locked=true`
 * ignora toques sueltos y exige mantener pulsado ~600 ms.
 */
export function HoldButton({
  locked,
  holdMs = SPLASH_HOLD_MS,
  onAction,
  class: className = '',
  'aria-label': ariaLabel,
  'aria-pressed': ariaPressed,
  children,
}: {
  locked: boolean;
  holdMs?: number;
  onAction: () => void;
  class?: string;
  'aria-label'?: string;
  'aria-pressed'?: boolean;
  children: ComponentChildren;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const cancel = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => cancel, [locked]);

  const startHold = () => {
    if (!locked) return;
    cancel();
    setHolding(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      vibrateShort();
      onActionRef.current();
    }, holdMs);
  };

  return (
    <button
      type="button"
      class={`${className}${locked ? ' is-locked' : ''}${holding ? ' is-holding' : ''}`.trim()}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      onClick={(e) => {
        if (locked) {
          e.preventDefault();
          return;
        }
        onAction();
      }}
      onPointerDown={startHold}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => {
        if (locked) e.preventDefault();
      }}
    >
      {locked && <span class="pool-hold-bar" style={{ transitionDuration: `${holdMs}ms` }} aria-hidden="true" />}
      <span class="pool-btn-label">{children}</span>
    </button>
  );
}
