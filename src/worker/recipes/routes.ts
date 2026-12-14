import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';
import { NUTRIENT_KEYS, recipePer100, zeroNutrients, type NutrientKey } from '../../shared/nutrition';

export const recipeRoutes = new Hono<AppEnv>();

type RecipeRow = { id: string; name: string; yield_g: number; notes: string | null; is_combo: number | null };
type RecipeItemRow = {
  id: string; recipe_id: string; food_id: string; grams: number; name_es: string;
} & Partial<Record<NutrientKey, number | null>>;

recipeRoutes.get('/', async (c) => {
  const db = scoped(c.env.DB, c.var.userId);
  const recipes = await db.all<RecipeRow>(
    'SELECT id, name, yield_g, notes, is_combo FROM recipes WHERE user_id = :uid AND deleted_at IS NULL ORDER BY updated_at DESC, id',
  );
  if (recipes.length === 0) return c.json([]);

  const foodCols = NUTRIENT_KEYS.map((k) => `f.${k} AS ${k}`).join(', ');
  const itemRows = await db.all<RecipeItemRow>(
    `SELECT ri.id, ri.recipe_id, ri.food_id, ri.grams, f.name_es, ${foodCols}
       FROM recipe_items ri
       JOIN foods f ON f.id = ri.food_id
      WHERE ri.user_id = :uid AND ri.deleted_at IS NULL
      ORDER BY ri.id`,
  );

  const byRecipe = new Map<string, RecipeItemRow[]>();
  for (const r of itemRows) {
    const list = byRecipe.get(r.recipe_id) ?? [];
    list.push(r);
    byRecipe.set(r.recipe_id, list);
  }

  return c.json(recipes.map((r) => {
    const rows = byRecipe.get(r.id) ?? [];
    const per100 = r.yield_g > 0 && rows.length > 0
      ? recipePer100(rows.map((i) => ({ per100: i, grams: i.grams })), r.yield_g)
      : zeroNutrients();
    return {
      id: r.id,
      name: r.name,
      yield_g: r.yield_g,
      notes: r.notes,
      is_combo: r.is_combo,
      per100,
      items: rows.map((i) => ({
        id: i.id, food_id: i.food_id, name_es: i.name_es, grams: i.grams,
        per100: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, i[k] ?? 0])),
      })),
    };
  }));
});
