/*
 * Límites de lo que se escribe a mano en un entreno: los mismos del esquema de sincronización. El servidor rechaza lo que
 * se sale, y el rechazo llega cuando la pantalla ya se cerró; por eso se dice antes de guardar.
 */
const MAX_MIN = 1440;
export const MAX_REPS = 1000;

/** `empty`: qué decir si falta la duración. */
export function durationError(min: number, empty = 'Escribe cuántos minutos duró el entreno.'): string {
  if (!Number.isFinite(min) || min <= 0) return empty;
  return min > MAX_MIN ? `Escribe una duración de hasta ${MAX_MIN} minutos.` : '';
}

export const validReps = (reps: number): boolean => Number.isInteger(reps) && reps >= 1 && reps <= MAX_REPS;

export function measuresError(m: {
  hr?: number | null;
  swolf?: number | null;
  kcal?: number | null;
  meters?: number | null;
}): string {
  if (m.hr != null && !(Number.isInteger(m.hr) && m.hr >= 30 && m.hr <= 250))
    return 'La frecuencia cardiaca va de 30 a 250 latidos por minuto, sin decimales.';
  if (m.swolf != null && !(m.swolf > 0 && m.swolf <= 200)) return 'El SWOLF va de 1 a 200.';
  if (m.kcal != null && !(m.kcal >= 0 && m.kcal <= 15_000)) return 'Las calorías del reloj van de 0 a 15 000.';
  if (m.meters != null && !(m.meters >= 0 && m.meters <= 500_000)) return 'Revisa la distancia: es demasiado larga.';
  return '';
}
