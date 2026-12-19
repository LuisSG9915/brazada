/** Términos técnicos con su explicación en lenguaje llano. Una sola fuente para toda la app. */
export const GLOSSARY = {
  VFC: 'Variabilidad de la frecuencia cardíaca: cuánto cambia el tiempo entre latidos. Más alta suele indicar mejor recuperación. Compárala solo contigo.',
  'FC en reposo': 'Tus latidos por minuto en reposo. Si sube varios días seguidos, puede ser cansancio o estrés.',
  RPE: 'Esfuerzo percibido del 1 (muy suave) al 10 (máximo). Sin reloj: ¿cuánto podías hablar?',
  RIR: 'Repeticiones en reserva: cuántas repeticiones más podías hacer antes de no poder más.',
  SWOLF: 'Brazadas más segundos que tardas en una piscina. Más bajo con el mismo esfuerzo significa que nadas más eficiente.',
  CSS: 'Velocidad crítica de nado: el ritmo que puedes sostener mucho rato. Se mide con una prueba de 200 m y 400 m.',
  TDEE: 'Las calorías que gastas al día en total, contando el movimiento.',
  Hooper: 'Un puntaje de 4 preguntas (sueño, cansancio, estrés, dolor muscular) que resume cómo llegas al entreno.',
} as const;

export type JargonTerm = keyof typeof GLOSSARY;
