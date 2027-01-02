import { useEffect, useState } from 'preact/hooks';
import { isMinorProfile } from './consent-gate';
import { MEDS_EVENT, activeMeds, takenIds } from './meds';
import { DATA_PULLED_EVENT } from './sync-status';

/** Tomas sin marcar de `date`; null mientras se leen. A menores no se les cuentan. */
export function usePendingMeds(date: string): number | null {
  const [state, setState] = useState<{ date: string; n: number } | null>(null);
  useEffect(() => {
    let off = false;
    const read = () =>
      void Promise.all([activeMeds(), takenIds(date), isMinorProfile()])
        .then(([meds, taken, minor]) => {
          if (!off) setState({ date, n: minor ? 0 : meds.filter((m) => !taken.has(m.id)).length });
        })
        .catch(() => undefined);
    read();
    window.addEventListener(MEDS_EVENT, read);
    window.addEventListener(DATA_PULLED_EVENT, read);
    return () => {
      off = true;
      window.removeEventListener(MEDS_EVENT, read);
      window.removeEventListener(DATA_PULLED_EVENT, read);
    };
  }, [date]);
  return state?.date === date ? state.n : null;
}
