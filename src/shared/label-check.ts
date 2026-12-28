/**
 * Calorías que darían los macros (4/4/9) si no se parecen a las escritas; null si cuadran. La fibra y los polialcoholes
 * bajan la cuenta y el alcohol la sube, así que es un aviso para revisar, no un error.
 */
export function kcalMismatch(v: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }): number | null {
  const expected = v.protein_g * 4 + v.carbs_g * 4 + v.fat_g * 9;
  const diff = Math.abs(v.kcal - expected);
  return diff > 40 && diff > 0.25 * Math.max(v.kcal, expected) ? Math.round(expected) : null;
}
