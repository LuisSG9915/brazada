/** Límites de estatura y peso para una persona adulta: fuera de ellos casi siempre es un error de dedo. */
const HEIGHT_CM = [120, 230] as const;
const WEIGHT_KG = [30, 250] as const;

/** Mensaje si la estatura o el peso no son posibles; '' si están bien. Un valor vacío (null) no se revisa. */
export function bodyRangeError(heightCm: number | null, weightKg: number | null, imperial = false): string {
  if (heightCm != null && !(heightCm >= HEIGHT_CM[0] && heightCm <= HEIGHT_CM[1]))
    return imperial
      ? 'La estatura va de 3 pies 11 pulgadas a 7 pies 7 pulgadas.'
      : `La estatura va de ${HEIGHT_CM[0]} a ${HEIGHT_CM[1]} cm.`;
  if (weightKg != null && !(weightKg >= WEIGHT_KG[0] && weightKg <= WEIGHT_KG[1]))
    return imperial ? 'El peso va de 66 a 551 lb.' : `El peso va de ${WEIGHT_KG[0]} a ${WEIGHT_KG[1]} kg.`;
  return '';
}
