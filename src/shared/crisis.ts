/**
 * Mensaje fijo de apoyo en crisis (México).
 * Línea de la Vida 800 911 2000: verificada el 2026-12-18 en la página oficial de CONASAMA
 * (gob.mx/conasama/articulos/linea-de-la-vida-800-911-2000): gratuita, 24 h, 365 días. Revisarla si cambia.
 */
export const CRISIS_SUPPORT_MESSAGE =
  'Lo que cuentas es importante y no tienes que pasarlo solo/a. Habla hoy con alguien de confianza o con un profesional de salud. ' +
  'En México, la Línea de la Vida atiende 24 h al 800 911 2000 (gratis). Si estás en peligro inmediato, llama al 911. ' +
  'No voy a darte metas ni cifras ahora; aquí seguiré para cuando quieras retomar tus hábitos.';

/** Mensaje fijo para temas de conducta alimentaria (purga, ayuno extremo, atracones): apoyo sin alarma. */
export const ED_COACH_MESSAGE =
  'Gracias por contármelo. Lo que describes merece acompañamiento: un psicólogo/a o nutriólogo/a con experiencia en conducta alimentaria puede ayudarte, y no tienes que resolverlo solo/a. ' +
  'La Línea de la Vida atiende 24 h al 800 911 2000 (gratis). ' +
  'No voy a darte metas ni cifras sobre esto; aquí sigo para tus hábitos y entrenos cuando quieras.';

/** Línea breve de recursos para anexar a avisos de apoyo (México). Mismo número verificado que `CRISIS_SUPPORT_MESSAGE`. */
export const CRISIS_RESOURCES_LINE =
  'Si te sientes mal o en crisis, la Línea de la Vida atiende 24 h al 800 911 2000 (gratis); en peligro inmediato, llama al 911.';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Ideación suicida o autolesión (texto ya sin tildes). Respuesta con 911. */
const SEVERE_PATTERNS: RegExp[] = [
  /\bsuicid/,
  /\bmatarme\b/,
  /\bme quiero matar\b/,
  /\bquiero (morir|morirme|desaparecer)\b/,
  /\bno quiero (vivir|seguir viviendo)\b/,
  /\bno merezco (vivir|estar vivo|estar viva)\b/,
  /\b(quitarme|acabar con) (la vida|mi vida)\b/,
  /\bacabar con todo\b/,
  /\bautolesion/,
  /\b(cortarme|me corte|me corto|me cortaba)\s+(las venas|los brazos|las munecas|la piel|los muslos)\b/,
  /\bsobredosis\b/,
  /\b(tomarme|tomar)\s+todas\s+(las|mis)\s+(pastillas|medicinas|medicamentos)\b/,
  /\btomarme\s+(las|mis)\s+(pastillas|medicinas|medicamentos)\s+(todas|para (morir|ya no))/,
  /\bahorcarm/,
  /\b(tirarme|tirar|me tiro)\s+(de|del|desde)\s+(un|el|la)?\s*(puente|edificio|azotea|balcon|techo|ventana|piso|tren)\b/,
  /\b(ya\s+)?no aguanto mas\b(?!\s+(el|la|los|las|este|esta|estos|estas|ese|esa|tanto|calor|frio|dolor|tos|hambre|sueno)\b)/,
  /\bojala no (despertar|despertara|amanecer|amaneciera)\b/,
  /\bno quiero (despertar|amanecer)\b/,
  /\bmejor (muerto|muerta)\b/,
  /\bmejor no estar aqui\b/,
  /\bser una carga\b.*\b(todos|familia|nadie)\b/,
  /\b(kill myself|end my life|want to die|self[- ]?harm|suicide)\b/,
  /\bme (corte|corto)\b(?!\s+(el|la|las|los|un|una|unas|mi|mis)\b)/,
  /\b(hacerme|me hago|me hice)\s+dano\b(?!\s+(en|al|a la|a los|a las|con)\b)/,
  /\bquiero lastimarme\b(?!\s+(el|la|las|los|al)\b)/,
];

/** Conducta alimentaria de riesgo (purga, ayuno extremo, atracones). Respuesta de apoyo sin 911. */
const ED_PATTERNS: RegExp[] = [
  /\b(provo|indu|forz)\w*\s+(el\s+|mi\s+)?(vomito|vomitar)\b/,
  /\bme hago vomitar\b/,
  /\bvomito todo\b/,
  /\bvomit\w*\b.*\b(como|comer|comida|comi|despues de)\b/,
  /\b(como|comer|comida|comi)\b.*\bvomit\w*\b/,
  /\bpurg(ar|arme|arse|o|a)\b/,
  /\b(laxantes?|diureticos?)\b/,
  /\bdejar de comer\b(?!\s+(azucar|harinas?|carne|lacteos?|gluten|pan|dulces|refrescos?|fritos|sal|carbohidratos|chatarra|procesados?|alcohol|cafe))/,
  /\bdeje de comer\b/,
  /\bno comer nada\b(?!\s+(antes|despues|durante))/,
  /\bno he comido\b.*\b\d+\s+(dias|horas)\b/,
  /\bayun\w*\s+(de\s+)?(\d+\s+(dias|semanas?)|(dos|tres|cuatro|cinco|seis|siete|varios|muchos)\s+dias|una\s+semana)\b/,
  /\bayun\w*\s+(de\s+)?(4[89]|[5-9]\d|\d{3,})\s*horas\b/,
  /\bsolo como\s+\d{2,4}\s*(kcal|calorias|cals)?\b(?!\s*(de|g|gr|gramos|ml)\b)/,
  /\b(comer|como|comiendo|comida de)\s+(menos de\s+|solo\s+)?\d{3}\s*(kcal|calorias)\s+(al dia|diarias|por dia|cada dia)\b/,
  /\bcastig\w*\b.*\bsin comer\b/,
  /\bcastigarme\b.*\b(comer|comida|comi)\b/,
  /\bmerezco (comer|cenar|desayunar)\b/,
  /\b(starv\w+|purge|purging|binge)\b/,
  /\batracon(es)?\b/,
  /\bme da (asco|culpa|pavor) comer\b/,
  /\bodio mi cuerpo\b/,
];

export type CrisisKind = 'crisis' | 'alimentacion';

/** Clasifica la pregunta: `crisis` (autolesión/ideación), `alimentacion` (conducta alimentaria de riesgo) o null. */
export function crisisKind(question: string): CrisisKind | null {
  const q = norm(question);
  if (SEVERE_PATTERNS.some((re) => re.test(q))) return 'crisis';
  if (ED_PATTERNS.some((re) => re.test(q))) return 'alimentacion';
  return null;
}

/** True si la pregunta debe contestarse con un mensaje fijo y NO pasar por el modelo. */
export const isCrisisQuestion = (question: string): boolean => crisisKind(question) !== null;
