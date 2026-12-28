import { Capacitor, registerPlugin } from '@capacitor/core';

interface VibrationPlugin {
  vibrate(options: { pattern: number[] }): Promise<void>;
}
const Native = registerPlugin<VibrationPlugin>('Vibration');

/**
 * `navigator.vibrate` dentro de la app cuenta para Android como respuesta al tacto: no se siente si la persona apagó la
 * vibración al tocar o tiene el timbre en silencio. El plugin vibra aparte de esos ajustes. Los APK hasta 1.10 no lo traen.
 */
const hasNative = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Vibration');
const hasWeb = (): boolean => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export const canVibrate = (): boolean => hasNative() || hasWeb();

/** Vibra con un patrón como el de `navigator.vibrate` (vibra, espera, vibra…); 0 corta lo que esté vibrando. */
export function buzz(pattern: number | number[]): void {
  try {
    if (hasNative()) {
      void Native.vibrate({ pattern: Array.isArray(pattern) ? pattern : [pattern] }).catch(() => undefined);
    } else if (hasWeb()) navigator.vibrate(pattern);
  } catch {
    // vibración no disponible
  }
}
