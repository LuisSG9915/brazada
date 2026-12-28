import type { PhaseType } from '../../shared/breath/phases';
import { buzz, canVibrate } from '../vibration';

/**
 * Háptica por fase para respirar con los ojos cerrados. La mayoría de navegadores de escritorio e iOS no
 * pueden vibrar y no pasa nada.
 * Cada fase se distingue al tacto: inhalar sube, retener es un doble toque, exhalar es un pulso largo y suave.
 */
export const HAPTIC_PATTERNS: Record<PhaseType, number[]> = {
  inhale: [15, 40, 25, 40, 35],
  inhale_topup: [40],
  hold: [25, 90, 25],
  exhale: [140],
};

export const hapticsSupported = canVibrate;

export function playHaptic(type: PhaseType, enabled: boolean): void {
  if (enabled) buzz(HAPTIC_PATTERNS[type]);
}
