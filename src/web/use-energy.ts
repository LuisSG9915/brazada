import { useEffect, useState } from 'preact/hooks';
import { localDb } from './db/local';
import { addDays } from '../shared/dates';
import { energyFor, ENERGY_BASE_DAYS, type EnergyDay, type EnergyResult } from '../shared/energy';
import { MOOD_SAVED_EVENT } from './components/MoodPicker';
import { DAY_CHANGED_EVENT } from './components/QuickLog';

/**
 * Energía del día desde el historial de `wellness` en la base local (28 días), sin red.
 * Es una estimación de bienestar, no un diagnóstico. `refresh` fuerza el recálculo cuando
 * la sincronización trae datos nuevos. Nunca devuelve el resultado de otra fecha.
 */
export function useEnergy(date: string, refresh?: unknown): EnergyResult | null {
  const [entry, setEntry] = useState<{ date: string; result: EnergyResult } | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      const rows = await localDb
        .table('wellness')
        .where('local_date')
        .between(addDays(date, -ENERGY_BASE_DAYS), date, true, true)
        .toArray();
      if (!alive) return;
      const live = rows.filter((r) => !r.deleted_at) as EnergyDay[];
      const today = live.find((r) => r.local_date === date) ?? null;
      setEntry({
        date,
        result: energyFor(
          today,
          live.filter((r) => r.local_date !== date),
        ),
      });
    }
    const reload = () =>
      void load().catch(() => {
        if (alive) setEntry(null);
      });
    reload();
    // Se recalcula al guardar ánimo o al cambiar el día (check-in, dictado, ingesta).
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === date) reload();
    };
    window.addEventListener(MOOD_SAVED_EVENT, onChange);
    window.addEventListener(DAY_CHANGED_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(MOOD_SAVED_EVENT, onChange);
      window.removeEventListener(DAY_CHANGED_EVENT, onChange);
    };
  }, [date, refresh]);

  return entry?.date === date ? entry.result : null;
}
