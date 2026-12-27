import { patchProfile } from './db/preferences';
export const DEFAULT_MASCOT_NAME = 'Tali';
/** Nombre predeterminado de la mascota anterior: quien lo tiene guardado nunca lo personalizó. */
const OLD_DEFAULT_NAME = 'Braza';
const KEY = 'brazada.mascot_name';

export function normalizeMascotName(name: string | null | undefined): string {
  const clean = (name ?? '').trim().slice(0, 20);
  return clean && clean !== OLD_DEFAULT_NAME ? clean : DEFAULT_MASCOT_NAME;
}

export function getMascotName(): string {
  try {
    return normalizeMascotName(typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null);
  } catch {
    return DEFAULT_MASCOT_NAME;
  }
}

/** Solo caché local (p. ej. al recibir el perfil del servidor). */
export function cacheMascotName(name: string): void {
  const clean = normalizeMascotName(name);
  try {
    if (clean !== DEFAULT_MASCOT_NAME) localStorage.setItem(KEY, clean);
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}

export function setMascotName(name: string): void {
  cacheMascotName(name);
  void patchProfile({ mascot_name: name.trim().slice(0, 20) || DEFAULT_MASCOT_NAME });
}
