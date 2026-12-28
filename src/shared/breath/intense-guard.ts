/** Quién puede abrir las prácticas intensas y cuánto falta para poder hacer Apnea. Ante la duda, no se abre. */
import type { BreathCare } from './care';

export type IntenseAccess = 'cargando' | 'no_adulto' | 'perfil' | 'sin_dato' | 'ok';

/** `adult` null: no hay fecha de nacimiento o no se pudo leer. */
export function intenseAccess(adult: boolean | null | 'loading', care: BreathCare | null): IntenseAccess {
  if (adult === 'loading') return 'cargando';
  // Sin edad y sin condiciones legibles, lo que falló es la lectura.
  if (adult === null && care?.holds === 'sin_dato') return 'sin_dato';
  if (adult !== true) return 'no_adulto';
  if (!care) return 'cargando';
  if (care.holds === 'evitar') return 'perfil';
  return care.holds === 'libre' ? 'ok' : 'sin_dato';
}

/** Respirar rápido y luego aguantar es lo más peligroso: el aviso de falta de aire llega tarde. */
export const APNEA_WAIT_MS = 1_800_000;

/** Milisegundos que faltan para poder hacer Apnea; 0 si ya se puede. */
export function apneaWaitMs(lastFastAt: number | null, now: number): number {
  if (lastFastAt === null) return 0;
  return Math.min(APNEA_WAIT_MS, Math.max(0, lastFastAt + APNEA_WAIT_MS - now));
}
