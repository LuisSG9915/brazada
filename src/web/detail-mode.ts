const KEY = 'brazada.detail_mode';

/** Modo detalle: muestra los números técnicos (RPE, calidad de sueño, Hooper, ACWR, datos del reloj). Apagado por defecto. */
export function isDetailMode(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setDetailMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY);
  } catch { /* sin almacenamiento */ }
}
