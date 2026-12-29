/** Momentos en que cabe una frase de ánimo durante una rutina guiada. */
export type Moment = 'arranque' | 'esfuerzo' | 'descanso' | 'cierre';

/**
 * Las mismas frases que MOTIVATION en scripts/voz/generar.py. Ninguna habla de peso, calorías, cuerpo ni culpa, y
 * ninguna usa género.
 */
export const MOTIVATION: Record<Moment, readonly string[]> = {
  arranque: [
    'Qué bueno que estás aquí.',
    'Vamos a empezar con calma.',
    'Hoy también cuenta.',
    'Este rato es para ti.',
    'Vamos, a tu ritmo.',
  ],
  esfuerzo: ['Vas bien.', 'Sigue así.', 'Con control.', 'Tú puedes.', 'Eso es.', 'Ánimo.'],
  descanso: [
    'Buen trabajo.',
    'Vas muy bien.',
    'Una serie a la vez.',
    'Respira y suelta los hombros.',
    'Vas a tu ritmo.',
    'Ya falta menos.',
    'Toma aire con calma.',
  ],
  cierre: ['Lo lograste.', 'Qué buena sesión.', 'Gracias por darte este tiempo.', 'Bien hecho. Ahora, a descansar.'],
};

/** Lo que puede durar cada clip, en segundos. La de esfuerzo tiene que caber entre dos números. */
export const MOTIVATION_MAX_S: Record<Moment, number> = { arranque: 3.5, esfuerzo: 1.2, descanso: 3.5, cierre: 3.5 };

/** Entre una frase de esfuerzo o descanso y la siguiente. */
export const MOTIVATION_GAP_MS = 60_000;

/** Hacia el 40 %: ya cuesta, y todavía faltan «dos más» y el cambio de lado. */
const EFFORT_AT = 0.4;

/**
 * Repetición tras la que cabe una frase; null si no cabe en la serie.
 * `namesNext`: si en la repetición que sigue a esa la voz nombra el movimiento.
 */
export function effortRep(o: {
  target: number;
  repSeconds: number;
  namesNext: (rep: number) => boolean;
}): number | null {
  if (o.target < 8 || o.repSeconds < 3) return null;
  const rep = Math.max(3, Math.round(o.target * EFFORT_AT));
  return o.namesNext(rep) ? null : rep;
}

/** Segundo de una meta por tiempo en que cabe una frase; null con menos de 30 s. */
export const effortSecond = (goalS: number): number | null =>
  Number.isFinite(goalS) && goalS >= 30 ? Math.floor(goalS * EFFORT_AT) : null;

/** El principio es para «Descansa… Sigue…» y el final, para la cuenta. */
export const restAllows = (o: { totalS: number; leftS: number }): boolean =>
  o.totalS >= 30 && o.totalS - o.leftS >= 8 && o.leftS > 10;

/** Una frase del momento que no sea la anterior. `random`: de 0 a 1. */
export function pickPhrase(moment: Moment, last: string | null, random: number): string {
  const options = MOTIVATION[moment].filter((p) => p !== last);
  return options[Math.floor(random * options.length)]!;
}
