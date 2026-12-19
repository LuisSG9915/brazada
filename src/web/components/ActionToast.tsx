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

/** Aviso breve compartido por la barra inferior y los accesos directos; el de agua se puede deshacer. */
export function useActionToast() {
  const [toast, setToast] = useState<{ msg: string; water?: { id: string; date: string } } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function show(msg: string, water?: { id: string; date: string }) {
    setToast({ msg, water });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  async function logWater(date: string) {
    const added = await addWater(date, 250);
    show(isGentleMode() ? celebrationText('water', true) : `+${fmtVolume(250, getUnits())} de agua`, { id: added.id, date });
  }

  async function undoWater(water: { id: string; date: string }) {
    setToast(null);
    await remove('water_log', water.id);
    window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: water.date }));
  }

  const water = toast?.water;
  const node = toast && (
    <div class="tab-toast" role="status">
      {toast.msg}
      {water && <button type="button" class="link" onClick={() => void undoWater(water)}>Deshacer</button>}
    </div>
  );
  return { node, show, logWater };
}
