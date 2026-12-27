import type { PhaseType } from '../../shared/breath/phases';

/**
 * Háptica por fase para respirar con los ojos cerrados. Usa `navigator.vibrate` (Android con permiso
 * VIBRATE; la mayoría de navegadores de escritorio e iOS no lo tienen y no pasa nada).
 * Cada fase se distingue al tacto: inhalar sube, retener es un doble toque, exhalar es un pulso largo y suave.
 */
export const HAPTIC_PATTERNS: Record<PhaseType, number[]> = {
  inhale: [15, 40, 25, 40, 35],
  inhale_topup: [40],
  hold: [25, 90, 25],
  exhale: [140],
};

export function hapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function playHaptic(type: PhaseType, enabled: boolean): void {
  if (!enabled || !hapticsSupported()) return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[type]);
  } catch {
    /* sin háptica */
  }
}
