import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

/** Lo que muestra la notificación de la rutina. Los textos van desde la web para poder cambiarlos sin publicar un APK. */
export type RestTimerState = {
  /**
   * `rest` cuenta hacia atrás; `paused` y `work` dejan un texto fijo. Solo `rest` arranca el servicio y retiene la CPU,
   * así que la carrera por tramos también lo usa, con lo que falta para terminarla.
   */
  state: 'rest' | 'paused' | 'work';
  remainingMs: number;
  title: string;
  text: string;
  endTitle: string;
  endText: string;
  /** false: la web se encarga del final (tramos seguidos que arrancan solos). */
  alert: boolean;
  mute: boolean;
  /** Los APK hasta 1.9 no lo leen: ahí el aviso vibra solo si no está en silencio. */
  vibrate: boolean;
};

interface RestTimerPlugin {
  sync(options: RestTimerState): Promise<{ active: boolean; canAlert: boolean }>;
  stop(): Promise<void>;
}

const RestTimer = registerPlugin<RestTimerPlugin>('RestTimer');

/** Los APK anteriores a 1.8 no traen el plugin: ahí y en el navegador todo sigue sonando desde la web. */
export const hasRestTimer = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('RestTimer');

/** Devuelve true si el aviso de fin de descanso lo dará Android con la app oculta. */
export async function syncRestTimer(s: RestTimerState): Promise<boolean> {
  if (!hasRestTimer()) return false;
  try {
    const r = await RestTimer.sync(s);
    return s.alert && r.active && r.canAlert;
  } catch {
    return false;
  }
}

export async function stopRestTimer(): Promise<void> {
  if (!hasRestTimer()) return;
  try {
    await RestTimer.stop();
  } catch {
    /* el servicio ya no está */
  }
}

/** Todavía se puede pedir el permiso de notificaciones (ni concedido ni rechazado para siempre). */
export async function canAskRestAlerts(): Promise<boolean> {
  if (!hasRestTimer()) return false;
  try {
    return (await LocalNotifications.checkPermissions()).display.startsWith('prompt');
  } catch {
    return false;
  }
}
