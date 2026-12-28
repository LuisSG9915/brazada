import { useEffect, useRef } from 'preact/hooks';

/** Al cambiar de paso lleva el foco al título: sin eso el lector de pantalla se queda en el botón que ya no está. */
export function useStepFocus(step: number) {
  const root = useRef<HTMLElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const h1 = root.current?.querySelector('h1');
    if (!h1) return;
    h1.tabIndex = -1;
    h1.focus();
  }, [step]);
  return root;
}
