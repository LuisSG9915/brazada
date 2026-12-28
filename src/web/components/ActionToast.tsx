import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtVolume } from '../../shared/units';
import { getUnits } from '../units';
import { isGentleMode } from '../gentle-mode';
import { celebrationText } from '../celebrate';
import { addWater } from '../water';
import { remove } from '../db/local';
import { DAY_CHANGED_EVENT } from './QuickLog';

/** 4 s (WCAG 2.2.1): con 1.5 s no daba tiempo de leer ni de deshacer un toque por error. */
const TOAST_MS = 4000;
/** Con «Deshacer» hace falta más: leer, decidir y llegar al botón. */
const UNDO_TOAST_MS = 8000;

/** Aviso breve compartido por la barra inferior, los accesos directos y Hoy; con `undo` ofrece deshacer. */
export function useActionToast() {
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function show(msg: string, undo?: () => void) {
    setToast({ msg, undo });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), undo ? UNDO_TOAST_MS : TOAST_MS);
  }

  async function logWater(date: string) {
    let added;
    try {
      added = await addWater(date, 250);
    } catch {
      show('No se pudo guardar el agua. Inténtalo de nuevo.');
      return;
    }
    show(
      isGentleMode() ? celebrationText('water', true) : `+${fmtVolume(250, getUnits())} de agua`,
      () => void undoWater({ id: added.id, date }),
    );
  }

  async function undoWater(water: { id: string; date: string }) {
    await remove('water_log', water.id);
    window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: water.date }));
  }

  const undo = toast?.undo;
  const node = toast && (
    <div class="tab-toast" role="status">
      {toast.msg}
      {undo && (
        <button
          type="button"
          class="link"
          onClick={() => {
            setToast(null);
            undo();
          }}
        >
          Deshacer
        </button>
      )}
    </div>
  );
  return { node, show, logWater };
}
