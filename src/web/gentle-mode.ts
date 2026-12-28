import { hasPregnancyOrLactation, parseConditions } from '../shared/clinical';

const KEY = 'brazada.gentle_mode';

/**
 * Modo suave: con cribado de alimentación positivo, embarazo o lactancia se ocultan racha y calorías y no se pinta "excedido" en rojo.
 * Es solo caché local derivada del perfil; el servidor manda.
 */
export function isGentleMode(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Cribado positivo, embarazo o lactancia: no se muestran calorías ni metas de peso. */
export const gentleProfile = (p: { ed_screen_positive?: unknown; conditions?: unknown }): boolean =>
  p.ed_screen_positive === 1 || p.ed_screen_positive === true || hasPregnancyOrLactation(parseConditions(p.conditions));

export function cacheGentleMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}
