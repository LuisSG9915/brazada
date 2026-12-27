import { useEffect, useRef } from 'preact/hooks';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Diálogo modal accesible: mueve el foco al abrir, lo atrapa con Tab, cierra con Escape
 * y devuelve el foco al elemento anterior al cerrar.
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(
  active: boolean,
  onClose: () => void,
  initialSelector = '',
) {
  const ref = useRef<T | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    const previous = document.activeElement as HTMLElement | null;

    const focusInitial = () => {
      const preferred = initialSelector ? root?.querySelector<HTMLElement>(initialSelector) : null;
      const first = root?.querySelector<HTMLElement>(FOCUSABLE);
      const target = preferred ?? first ?? root;
      target?.focus?.();
    };
    const timer = setTimeout(focusInitial, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !root) return;
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.hidden && el.getAttribute('aria-hidden') !== 'true',
      );
      if (items.length === 0) {
        e.preventDefault();
        root.focus?.();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || current === root)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      if (previous && previous !== document.body && typeof previous.focus === 'function') previous.focus();
    };
  }, [active, initialSelector]);

  return ref;
}

const APP_NAME = 'Tali Fitness';

/**
 * Al cambiar de pantalla: pone el título de la pestaña con el h1 y mueve el foco a él,
 * para que el lector de pantalla anuncie la nueva pantalla (las pantallas cargan perezosas: reintenta unos ms).
 */
export function useRouteAnnouncer(path: string): void {
  const first = useRef(true);
  useEffect(() => {
    const isFirst = first.current;
    first.current = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const apply = () => {
      const h1 = document.querySelector<HTMLElement>('main h1, #contenido h1');
      if (!h1) {
        if (++tries < 10) timer = setTimeout(apply, 100);
        return;
      }
      const name = h1.textContent?.trim();
      document.title = name && name !== APP_NAME ? `${name} · ${APP_NAME}` : APP_NAME;
      if (!isFirst) {
        if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
        h1.focus({ preventScroll: true });
      }
    };
    timer = setTimeout(apply, 50);
    return () => clearTimeout(timer);
  }, [path]);
}
