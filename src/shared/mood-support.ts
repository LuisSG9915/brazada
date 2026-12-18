/** Ánimo bajo sostenido: al menos 5 de los últimos 7 días con ánimo ≤ 2 (de 5). */
export const LOW_MOOD_MAX = 2;
export const LOW_MOOD_DAYS = 5;
export const LOW_MOOD_WINDOW = 7;

/** `moods`: ánimo registrado por día de los últimos 7 días (null si no hubo registro). */
export function sustainedLowMood(moods: readonly (number | null | undefined)[]): boolean {
  const low = moods.slice(-LOW_MOOD_WINDOW).filter((m) => typeof m === 'number' && m <= LOW_MOOD_MAX).length;
  return low >= LOW_MOOD_DAYS;
}

/** Aviso suave de cese de periodo largo con déficit de objetivo: posible bajo aporte energético. */
export const CYCLE_ENERGY_NOTE =
  'Si tu periodo lleva mucho retraso y estás comiendo menos de lo que gastas, puede deberse a poca energía disponible. Es buena idea comentarlo con un profesional de salud. Esto no es un diagnóstico.';
