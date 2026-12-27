export const NUTRIENT_KEYS = [
  'kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fiber_g',
  'sodium_mg',
  'potassium_mg',
  'magnesium_mg',
  'calcium_mg',
  'iron_mg',
] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
export type Nutrients = Record<NutrientKey, number>;

export const GRAMS_MIN = 1;
export const GRAMS_MAX = 2000;

const round1 = (n: number) => Math.round(n * 10) / 10;

function build(f: (k: NutrientKey) => number): Nutrients {
  return Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, round1(f(k))])) as Nutrients;
}

export const zeroNutrients = (): Nutrients => build(() => 0);

/** Nutrientes para `grams` de un alimento con valores por 100 g (nulos cuentan como 0). */
export function nutrientsFor(per100: Partial<Record<NutrientKey, number | null>>, grams: number): Nutrients {
  return build((k) => ((per100[k] ?? 0) * grams) / 100);
}

/** Nutrientes por 100 g de una receta: suma de ingredientes entre el peso cocinado. */
export function recipePer100(
  items: { per100: Partial<Record<NutrientKey, number | null>>; grams: number }[],
  yieldG: number,
): Nutrients {
  return build((k) => (items.reduce((s, i) => s + ((i.per100[k] ?? 0) * i.grams) / 100, 0) * 100) / yieldG);
}

export function sumNutrients(list: Nutrients[]): Nutrients {
  return build((k) => list.reduce((s, n) => s + (n[k] ?? 0), 0));
}

export function clampGrams(g: number): { grams: number; flag?: 'gramos_fuera_de_rango' } {
  if (Number.isNaN(g) || g < GRAMS_MIN) return { grams: GRAMS_MIN, flag: 'gramos_fuera_de_rango' };
  if (g > GRAMS_MAX) return { grams: GRAMS_MAX, flag: 'gramos_fuera_de_rango' };
  return { grams: g };
}
