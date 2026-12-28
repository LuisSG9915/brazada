/**
 * Prácticas intensas: solo adultos, con aviso y confirmación cada vez. Van aparte del catálogo a propósito, para
 * que ninguna regla de los ritmos suaves (sugerencias, enlaces, SOS, modo libre) pueda recibir una por error.
 * Los límites son criterio propio y prudente, no una indicación clínica.
 */

/** Ids guardables en `practice_logs.pattern`, además de `PATTERN_IDS`. */
export const INTENSE_IDS = ['rondas', 'apnea', 'kapalabhati', 'conectada'] as const;
export type IntenseId = (typeof INTENSE_IDS)[number];

export type IntensePractice = {
  label: string;
  description: string;
  /** Se lee antes de empezar, cada vez. */
  risk: string;
  /** La persona elige cuánto dura la retención. */
  hasHold: boolean;
};

export const INTENSE: Record<IntenseId, IntensePractice> = {
  rondas: {
    label: 'Rondas con retención',
    description: 'Tres rondas de respiración rápida y pausa sin aire.',
    risk: 'Puede hacerte perder el conocimiento, incluso sin sentir antes que te falta el aire. También puede causar mareo, hormigueo o calambres.',
    hasHold: true,
  },
  apnea: {
    label: 'Apnea en seco',
    description: 'Seis retenciones iguales con descansos cada vez más cortos.',
    risk: 'Aguantar la respiración puede hacerte perder el conocimiento sin aviso. Nunca la practiques en el agua ni después de respirar rápido.',
    hasHold: true,
  },
  kapalabhati: {
    label: 'Kapalabhati',
    description: 'Tres rondas de exhalaciones cortas y firmes con el abdomen.',
    risk: 'Puede causar mareo, subir la presión y, en casos raros, lesionar un pulmón. No la hagas con hernia.',
    hasHold: false,
  },
  conectada: {
    label: 'Respiración conectada',
    description: 'Cinco minutos de respiración continua, sin pausas.',
    risk: 'Puede causar mareo, hormigueo, calambres o emociones intensas. Si algo te asusta, para.',
    hasHold: false,
  },
};
