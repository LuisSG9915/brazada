import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';
import { NUTRIENT_KEYS, recipePer100, zeroNutrients, type NutrientKey } from '../../shared/nutrition';
import { addDays, localDate } from '../../shared/dates';
import { detectComboSuggestions, type LoggedMeal, type SavedRecipeSignature } from '../../shared/combos';

export const recipeRoutes = new Hono<AppEnv>();

const VALID_SLOTS = new Set(['desayuno', 'colacion_am', 'comida', 'colacion_pm', 'cena', 'post_entreno']);
const DEFAULT_TZ = 'America/Mexico_City';

type RecipeRow = { id: string; name: string; yield_g: number; notes: string | null; is_combo: number | null };
type RecipeItemRow = {
  id: string;
  recipe_id: string;
  food_id: string;
  grams: number;
  name_es: string;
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

  return c.json(
    recipes.map((r) => {
      const rows = byRecipe.get(r.id) ?? [];
      const per100 =
        r.yield_g > 0 && rows.length > 0
          ? recipePer100(
              rows.map((i) => ({ per100: i, grams: i.grams })),
              r.yield_g,
            )
          : zeroNutrients();
      return {
        id: r.id,
        name: r.name,
        yield_g: r.yield_g,
        notes: r.notes,
        is_combo: r.is_combo,
        per100,
        items: rows.map((i) => ({
          id: i.id,
          food_id: i.food_id,
          name_es: i.name_es,
          grams: i.grams,
          per100: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, i[k] ?? 0])),
        })),
      };
    }),
  );
});

type MealComboRow = {
  meal_id: string;
  slot: string;
  eaten_at: string;
  food_id: string | null;
  recipe_id: string | null;
  grams: number;
  name_es: string | null;
};

recipeRoutes.get('/suggestions', async (c) => {
  const slotParam = c.req.query('slot');
  if (slotParam != null && slotParam !== '' && !VALID_SLOTS.has(slotParam)) {
    return c.json({ error: 'datos_invalidos' }, 400);
  }
  const db = scoped(c.env.DB, c.var.userId);
  const user = await db.first<{ tz: string }>('SELECT tz FROM users WHERE id = :uid');
  const since = addDays(localDate(new Date().toISOString(), user?.tz ?? DEFAULT_TZ), -60);

  const slotClause = slotParam ? ' AND m.slot = ?' : '';
  const mealParams = slotParam ? [since, slotParam] : [since];

  const [mealRows, existingRecipeRows, existingItemRows] = await Promise.all([
    db.all<MealComboRow>(
      `SELECT m.id AS meal_id, m.slot, m.eaten_at, mi.food_id, mi.recipe_id, mi.grams, f.name_es
         FROM meals m
         JOIN meal_items mi ON mi.meal_id = m.id AND mi.user_id = :uid AND mi.deleted_at IS NULL
         LEFT JOIN foods f ON f.id = mi.food_id
        WHERE m.user_id = :uid AND m.deleted_at IS NULL AND m.local_date >= ?${slotClause}
        ORDER BY m.eaten_at DESC, m.id DESC, mi.id`,
      ...mealParams,
    ),
    db.all<{ id: string; name: string; is_combo: number | null }>(
      'SELECT id, name, is_combo FROM recipes WHERE user_id = :uid AND deleted_at IS NULL',
    ),
    db.all<{ recipe_id: string; food_id: string }>(
      'SELECT recipe_id, food_id FROM recipe_items WHERE user_id = :uid AND deleted_at IS NULL',
    ),
  ]);

  const mealMap = new Map<string, LoggedMeal>();
  for (const r of mealRows) {
    let m = mealMap.get(r.meal_id);
    if (!m) {
      m = { id: r.meal_id, slot: r.slot, eaten_at: r.eaten_at, items: [] };
      mealMap.set(r.meal_id, m);
    }
    m.items.push({
      food_id: r.food_id,
      recipe_id: r.recipe_id,
      name_es: r.name_es ?? 'Alimento',
      grams: r.grams,
    });
  }

  const foodsByRecipe = new Map<string, string[]>();
  for (const ri of existingItemRows) {
    const arr = foodsByRecipe.get(ri.recipe_id) ?? [];
    arr.push(ri.food_id);
    foodsByRecipe.set(ri.recipe_id, arr);
  }
  const existingRecipes: SavedRecipeSignature[] = existingRecipeRows.map((r) => ({
    id: r.id,
    name: r.name,
    is_combo: r.is_combo,
    food_ids: foodsByRecipe.get(r.id) ?? [],
  }));

  const suggestions = detectComboSuggestions({
    meals: [...mealMap.values()],
    existingRecipes,
  });

  return c.json(suggestions);
});
