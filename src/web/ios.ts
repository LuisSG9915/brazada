import { Capacitor } from '@capacitor/core';

/** iPhone o iPad en el navegador. iPadOS se anuncia como Mac: se distingue por la pantalla táctil. */
export function isIos(): boolean {
  if (typeof navigator === 'undefined' || Capacitor.isNativePlatform()) return false;
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.platform ?? '') && navigator.maxTouchPoints > 1)
  );
}

/** Abierta desde el ícono de la pantalla de inicio. */
export const isInstalled = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches === true;
