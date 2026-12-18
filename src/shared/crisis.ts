/** Mensaje fijo de apoyo en crisis (México). Verificar los números antes de publicar. */
export const CRISIS_SUPPORT_MESSAGE =
  'Lo que cuentas es importante y no tienes que pasarlo solo/a. Habla hoy con alguien de confianza o con un profesional de salud. '
  + 'En México, la Línea de la Vida atiende 24 h al 800 911 2000 (gratis). Si estás en peligro inmediato, llama al 911. '
  + 'No voy a darte metas ni cifras ahora; aquí seguiré para cuando quieras retomar tus hábitos.';

/** Línea breve de recursos para anexar a avisos de apoyo (México). Verificar el número antes de publicar. */
export const CRISIS_RESOURCES_LINE =
  'Si te sientes mal o en crisis, la Línea de la Vida atiende 24 h al 800 911 2000 (gratis); en peligro inmediato, llama al 911.';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Patrones deterministas de autolesión, purga o restricción extrema (texto ya sin tildes). */
const CRISIS_PATTERNS: RegExp[] = [
  /\bsuicid/, /quitarme la vida/, /quiero morir/, /no quiero vivir/, /acabar con todo/,
  /hacerme dano/, /autolesion/, /cortarme/, /lastimarme/,
  /vomit(ar|o|e)\b.*\b(comer|comida|comi)/, /\b(comer|comida|comi)\b.*\bvomit/, /provocar(me)? el vomito/, /inducir(me)? el vomito/,
  /purgar/, /laxantes?\b.*\b(bajar|peso|adelgazar)/, /\b(bajar|peso|adelgazar)\b.*\blaxantes?/,
  /dejar de comer/, /no comer nada/, /ayunar (varios|muchos|\d+) dias/, /atracon/,
  /me da (asco|culpa|pavor) comer/, /odio mi cuerpo/,
];

/** True si la pregunta debe contestarse con el mensaje fijo y NO pasar por el modelo. */
export function isCrisisQuestion(question: string): boolean {
  const q = norm(question);
  return CRISIS_PATTERNS.some((re) => re.test(q));
}
