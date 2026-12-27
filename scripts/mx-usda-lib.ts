import { parseCsv, insertFoodSql } from './seed-lib';

export type SurveyFood = {
  fdcId: number;
  description: string;
  foodNutrients: { nutrient: { number: string }; amount: number }[];
  foodPortions: { portionDescription: string; gramWeight: number }[];
};

/** Misma fecha fija que las recetas: la migración generada debe ser idéntica en cada corrida. */
export const MX_USDA_UPDATED_AT = '2026-12-15T00:00:00Z';

/** nutrient.number del FNDDS → columna de foods. A diferencia de los platillos calculados, aquí el sodio SÍ es real. */
const NUTRIENTS: Record<string, string> = {
  '208': 'kcal',
  '203': 'protein_g',
  '205': 'carbs_g',
  '204': 'fat_g',
  '291': 'fiber_g',
  '307': 'sodium_mg',
  '306': 'potassium_mg',
  '304': 'magnesium_mg',
  '301': 'calcium_mg',
  '303': 'iron_mg',
};

/** Los taco con queso ya existentes ceden los alias de "taco de bistec" etc. al taco sin queso. */
const ALIAS_FIXES: Record<string, string> = {
  usda_2708515: 'taco de res con queso taco de asada con queso',
  usda_2708517: 'taco de cerdo con queso gringa taco de carnitas con queso',
  usda_2708519: 'taco de pollo con queso tacos de tinga con queso',
};

const round2 = (n: number) => String(Math.round(n * 100) / 100);

export const parseUsdaMap = (csv: string) => parseCsv(csv);

/** Gramos de la medida casera exacta del USDA × factor. Sin esa medida falla: no se inventa un peso. */
export function pickPortion(food: SurveyFood, usdaPortion: string, factor: number): number {
  const p = food.foodPortions.find((x) => x.portionDescription === usdaPortion);
  if (!p) throw new Error(`fdcId ${food.fdcId}: no tiene la medida "${usdaPortion}"`);
  return Math.round(p.gramWeight * factor * 100) / 100;
}

export function buildUsdaRow(food: SurveyFood, map: Record<string, string>): Record<string, string> {
  const row: Record<string, string> = {
    id: `usda_${food.fdcId}`,
    name_es: map.name_es,
    aliases: map.aliases,
    source: 'usda',
    source_ref: String(food.fdcId),
    kcal: '',
    protein_g: '',
    carbs_g: '',
    fat_g: '',
    fiber_g: '',
    sodium_mg: '',
    potassium_mg: '',
    magnesium_mg: '',
    calcium_mg: '',
    iron_mg: '',
    default_portion_g: String(pickPortion(food, map.usda_portion, Number(map.factor))),
    portion_label: map.portion_label,
  };
  for (const n of food.foodNutrients) {
    const col = NUTRIENTS[n.nutrient.number];
    if (col && typeof n.amount === 'number') row[col] = round2(n.amount);
  }
  return row;
}

export function buildMxUsdaSql(mapCsv: string, foods: SurveyFood[]): string {
  const byId = new Map(foods.map((f) => [String(f.fdcId), f]));
  const lines = ['-- Generado por scripts/build-mx-usda.ts desde data/mx-usda-map.csv. No editar a mano.'];
  for (const [id, aliases] of Object.entries(ALIAS_FIXES)) {
    lines.push(
      `UPDATE foods SET aliases = '${aliases}', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = '${id}';`,
    );
  }
  for (const m of parseUsdaMap(mapCsv)) {
    const food = byId.get(m.fdc_id);
    if (!food) throw new Error(`fdcId ${m.fdc_id}: no está en el JSON del USDA`);
    lines.push(insertFoodSql(buildUsdaRow(food, m), MX_USDA_UPDATED_AT));
  }
  return lines.join('\n') + '\n';
}
