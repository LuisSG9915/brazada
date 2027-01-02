import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useBackHandler } from '../back';

/** Hoja modal nativa; Atrás la cierra antes que la pantalla. Solo se monta mientras está abierta. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useBackHandler(true, onClose);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
  }, []);
  return (
    <dialog
      ref={ref}
      class="breath-sheet"
      aria-label={title}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      <div class="breath-sheet-inner">
        <div class="breath-sheet-head">
          <h2>{title}</h2>
          <button type="button" class="icon-btn" aria-label="Cerrar" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
