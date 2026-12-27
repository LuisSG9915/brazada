import { Capacitor } from '@capacitor/core';
import { localDay } from './day-local';
import { isGentleMode } from './gentle-mode';
import { localStreak } from './streak';
import { todayLocal } from './today';
import { lastWidgetPayload, updateWidget } from './widget';
import { widgetPayload } from '../shared/widget';

/**
 * Refresca las cifras del widget (comida, agua, racha) desde los datos locales sin abrir Hoy.
 * Conserva ánimo, energía, nivel y accesorios del último payload que mandó Hoy. Si el último
 * payload no es de hoy no hace nada: el widget nativo ya muestra "Abre Tali para ver hoy".
 */
export async function refreshWidgetFromLocal(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const last = lastWidgetPayload();
    const today = todayLocal();
    if (!last || last.date !== today) return;
    const [{ day }, streak] = await Promise.all([localDay(today), localStreak(today)]);
    await updateWidget(
      widgetPayload({
        date: today,
        tz: last.tz,
        kcalRemaining: day.remaining?.kcal ?? last.kcal_remaining,
        proteinRemainingG: day.remaining?.protein_g ?? last.protein_remaining_g,
        waterMl: day.water_ml,
        waterTargetMl: last.water_target_ml,
        streak,
        mascotLevel: last.level,
        energyScore: last.energy,
        energyLevel: last.energy_level,
        kcalTarget: last.kcal_target,
        proteinTargetG: last.protein_target_g,
        mood: last.mood,
        gear: last.gear,
        gentle: isGentleMode(),
      }),
    );
  } catch {
    /* el widget es un espejo de lectura: sin refresco queda lo anterior */
  }
}

/** Refresca al abrir, al volver y al salir de la app (así el widget queda al día al ir a la pantalla de inicio). */
export function installWidgetRefresh(): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  const on = () => {
    void refreshWidgetFromLocal();
  };
  document.addEventListener('visibilitychange', on);
  window.addEventListener('pagehide', on);
  on();
  return () => {
    document.removeEventListener('visibilitychange', on);
    window.removeEventListener('pagehide', on);
  };
}
