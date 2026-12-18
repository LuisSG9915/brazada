import { useEffect, useState } from 'preact/hooks';
import { localDb } from '../db/local';
import { addDays } from '../../shared/dates';
import { energyFor, ENERGY_BASE_DAYS, type EnergyDay, type EnergyResult } from '../../shared/energy';
import { MOOD_SAVED_EVENT } from './MoodPicker';
import { DAY_CHANGED_EVENT } from './QuickLog';

const LEVEL_LABEL: Record<string, string> = { alta: 'Energía alta', normal: 'Energía normal', baja: 'Energía baja' };

/** Se dispara con el resultado de energía del día para que Hoy alimente el widget nativo. */
export const ENERGY_EVENT = 'brazada:energy';

/**
 * Tarjeta de energía del día en Hoy: lee el historial de `wellness` en la base local
 * (últimos 28 días) y calcula el puntaje sin red. Es una estimación de bienestar,
 * no un diagnóstico médico.
 */
export function EnergyCard({ date }: { date: string }) {
  const [result, setResult] = useState<EnergyResult | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      const rows = await localDb.table('wellness').where('local_date').between(addDays(date, -ENERGY_BASE_DAYS), date, true, true).toArray();
      if (!alive) return;
      const live = rows.filter((r) => !r.deleted_at) as EnergyDay[];
      const today = live.find((r) => r.local_date === date) ?? null;
      const result = energyFor(today, live.filter((r) => r.local_date !== date));
      setResult(result);
      window.dispatchEvent(new CustomEvent(ENERGY_EVENT, {
        detail: { date, score: result.score, level: result.level },
      }));
    }
    void load().catch(() => setResult(null));
    // Se recalcula al guardar ánimo o al cambiar el día (check-in, dictado, ingesta).
    const onMood = (e: Event) => { if ((e as CustomEvent<string>).detail === date) void load(); };
    const onDay = (e: Event) => { if ((e as CustomEvent<string>).detail === date) void load(); };
    window.addEventListener(MOOD_SAVED_EVENT, onMood);
    window.addEventListener(DAY_CHANGED_EVENT, onDay);
    return () => {
      alive = false;
      window.removeEventListener(MOOD_SAVED_EVENT, onMood);
      window.removeEventListener(DAY_CHANGED_EVENT, onDay);
    };
  }, [date]);

  if (!result || !result.hasData) return null;
  const isLow = result.level === 'baja';

  return (
    <section class="card energy-card" aria-label="Energía del día">
      <div class="energy-head">
        <h2>Energía</h2>
        <span class="energy-score num" aria-label={`Puntaje ${result.score} de 100`}>{result.score}</span>
      </div>
      <p class="energy-level" data-level={result.level ?? undefined}>{LEVEL_LABEL[result.level ?? 'normal']}</p>
      {result.notes.length > 0 && (
        <ul class="energy-notes">
          {result.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      {result.baseInsuficiente && (
        <p class="muted">Con 5 días de reloj tendrás tu base personal de VFC y FC en reposo.</p>
      )}
      {isLow && (
        <a class="btn energy-breath" href="/respiracion">Probar un ejercicio de respiración</a>
      )}
      <p class="muted energy-disclaimer">Estimación de bienestar, no es un diagnóstico médico.</p>
    </section>
  );
}
