import { parseCsv, insertFoodSql } from './seed-lib';

export type MxRecipe = {
  slug: string;
  name_es: string;
  aliases: string;
  yield_g: number;
  portion_label: string;
  ingredients: { food: string; grams: number }[];
};

/** Fecha fija de las filas nuevas: la migración generada debe ser idéntica en cada corrida. */
export const MX_UPDATED_AT = '2026-12-15T00:00:00Z';

const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;
// sodium_mg se omite a propósito: la receta no conoce la sal añadida.
const MICROS = ['fiber_g', 'potassium_mg', 'magnesium_mg', 'calcium_mg', 'iron_mg'] as const;

/** `Nombre:gramos; Nombre:gramos` → lista. Corta en el último `:` para tolerar nombres con `:`. */
function parseIngredients(text: string): MxRecipe['ingredients'] {
  return text
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const i = p.lastIndexOf(':');
      const grams = Number(p.slice(i + 1));
      if (i < 0 || !(grams > 0)) throw new Error(`ingrediente mal formado: "${p}"`);
      return { food: p.slice(0, i).trim(), grams };
    });
}

export function parseRecipes(csv: string): MxRecipe[] {
  return parseCsv(csv).map((r) => ({
    slug: r.slug,
    name_es: r.name_es,
    aliases: r.aliases,
    yield_g: Number(r.yield_g),
    portion_label: r.portion_label,
    ingredients: parseIngredients(r.ingredients),
  }));
}

const round2 = (n: number) => String(Math.round(n * 100) / 100);

/** Valores por 100 g del platillo terminado: suma de ingredientes ÷ rendimiento. `foods` se indexa por name_es. */
export function composeDish(recipe: MxRecipe, foods: Map<string, Record<string, string>>): Record<string, string> {
  const total: Record<string, number> = {};
  for (const k of [...MACROS, ...MICROS]) total[k] = 0;
  for (const ing of recipe.ingredients) {
    const f = foods.get(ing.food);
    if (!f) throw new Error(`receta ${recipe.slug}: ingrediente inexistente "${ing.food}"`);
    for (const k of MACROS) total[k] += (Number(f[k]) * ing.grams) / 100;
    for (const k of MICROS) {
      if (f[k] === '' || f[k] === undefined) total[k] = NaN;
      else total[k] += (Number(f[k]) * ing.grams) / 100;
    }
  }
  const per100 = (k: string) => (Number.isNaN(total[k]) ? '' : round2((total[k] * 100) / recipe.yield_g));
  return {
    id: `mx_${recipe.slug}`,
    name_es: recipe.name_es,
    aliases: recipe.aliases,
    source: 'usda',
    source_ref: `receta:${recipe.slug}`,
    kcal: per100('kcal'),
    protein_g: per100('protein_g'),
    carbs_g: per100('carbs_g'),
    fat_g: per100('fat_g'),
    fiber_g: per100('fiber_g'),
    sodium_mg: '',
    potassium_mg: per100('potassium_mg'),
    magnesium_mg: per100('magnesium_mg'),
    calcium_mg: per100('calcium_mg'),
    iron_mg: per100('iron_mg'),
    default_portion_g: String(recipe.yield_g),
    portion_label: recipe.portion_label,
  };
}

/**
 * Alias de alimentos existentes (texto completo: lo que no esté aquí se pierde).
 * Las enchiladas ceden `enmoladas entomatadas` a los platillos calculados; frijoles, huevo y cerdo refuerzan
 * su nombre genérico para ser el primer resultado, que es el que usa la IA.
 */
const ALIAS_FIXES: Record<string, string> = {
  usda_2708568: 'enchiladas',
  usda_173735: 'frijol negro frijoles de olla negros frijoles',
  usda_173424: 'huevo duro huevo hervido huevos huevos cocidos',
  usda_167820: 'cerdo puerco lomo puerco',
};

export function buildMxSql(
  recipesCsv: string,
  seedCsv: string,
  opts: { source?: string; aliasFixes?: Record<string, string>; estimated?: boolean } = {},
): string {
  const foods = new Map(parseCsv(seedCsv).map((r) => [r.name_es, r]));
  const lines = [
    `-- Generado por scripts/build-mx-recipes.ts desde ${opts.source ?? 'data/mx-recipes.csv'}. No editar a mano.`,
  ];
  for (const [id, aliases] of Object.entries(opts.aliasFixes ?? ALIAS_FIXES)) {
    lines.push(
      `UPDATE foods SET aliases = '${aliases}', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = '${id}';`,
    );
  }
  for (const recipe of parseRecipes(recipesCsv))
    lines.push(insertFoodSql(composeDish(recipe, foods), MX_UPDATED_AT, { estimated: opts.estimated }));
  return lines.join('\n') + '\n';
}
