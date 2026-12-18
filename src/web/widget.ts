import { Capacitor, registerPlugin } from '@capacitor/core';
import { widgetJson, type WidgetPayload } from '../shared/widget';

interface WidgetPlugin {
  update(options: { payload: string }): Promise<void>;
  clear(): Promise<void>;
}

const Widget = registerPlugin<WidgetPlugin>('Widget');

/**
 * Manda el estado del día al widget nativo (SharedPreferences + refresco del AppWidgetProvider).
 * En la web es un no-op; cualquier fallo nativo se ignora: el widget es un espejo de lectura.
 */
export async function updateWidget(payload: WidgetPayload): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Widget.update({ payload: widgetJson(payload) });
  } catch { /* best-effort */ }
}

/** Borra lo que muestra el widget (cerrar sesión o eliminar la cuenta). No-op en la web. */
export async function clearWidget(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Widget.clear();
  } catch { /* best-effort */ }
}
