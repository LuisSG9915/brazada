/** Términos técnicos con su explicación en lenguaje llano. Una sola fuente para toda la app. */
export const GLOSSARY = {
  VFC: 'Variabilidad de la frecuencia cardíaca: cuánto cambia el tiempo entre latidos. Más alta suele indicar mejor recuperación. Compárala solo contigo.',
  'FC en reposo':
    'Tus latidos por minuto en reposo. Si tu reloj no comparte ese dato, se estima con tus latidos al dormir. Si sube varios días seguidos, puede ser cansancio o estrés.',
  RPE: 'Esfuerzo percibido del 1 (muy suave) al 10 (máximo). Sin reloj: ¿cuánto podías hablar?',
  RIR: 'Repeticiones en reserva: cuántas repeticiones más podías hacer antes de no poder más.',
  SWOLF:
    'Brazadas más segundos que tardas en un largo de la alberca. Más bajo con el mismo esfuerzo significa que nadas más eficiente.',
  CSS: 'Velocidad crítica de nado: el ritmo que puedes sostener mucho rato en la alberca. Se mide con una prueba de 400 m y otra de 200 m.',
  TDEE: 'Las calorías que gastas al día en total, contando el movimiento.',
  'Colchón semanal':
    'Un pequeño margen de calorías que se reparte en la semana: si un día comes más o menos, los días siguientes se ajustan poco a poco para equilibrarla.',
  Travesía:
    'Tus metros nadados se suman como si hicieras un viaje: cada meta (1 km, 5 km, cruzar de Cozumel a Playa del Carmen…) se completa al juntar esa distancia.',
  'Niveles de Tali':
    'Tali sube de nivel (Chispa, Brote, Constante, En Ritmo, Sólido y Leyenda) con la experiencia (XP) que ganas al registrar días, entrenos y metros nadados. Cada nivel desbloquea accesorios.',
  'Puntuación de sueño':
    'Número del 0 al 100 que resume duración, sueño profundo, REM, continuidad y regularidad de tu noche. Es orientativa para ver tendencias; no es un dato médico.',
  Hooper: 'Un puntaje de 4 preguntas (sueño, cansancio, estrés, dolor muscular) que resume cómo llegas al entreno.',
} as const;

export type JargonTerm = keyof typeof GLOSSARY;
