const KEY = 'brazada.gentle_mode';

/**
 * Modo suave: con cribado de alimentación positivo se ocultan racha y calorías y no se pinta "excedido" en rojo.
 * Es solo caché local derivada de `ed_screen_positive`; el servidor manda.
 */
export function isGentleMode(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function cacheGentleMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}
