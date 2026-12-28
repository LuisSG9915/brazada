import type { Nutrients } from '../shared/nutrition';
import { NUTRIENT_KEYS, recipePer100, zeroNutrients } from '../shared/nutrition';
import { effectiveSource, type GramSource } from '../shared/kcal-range';
import type { FoodPortion, PortionSource } from '../shared/foods-api';
import { AI_NAME_MAX } from '../shared/entity-constants';
import { proteinAskPhrase } from '../shared/protein';
import { per100From, type EditItem, type RecipeLite } from './components/ItemEditor';
import { localDb } from './db/local';
import type { FoodLite } from './components/FoodSearch';
import { SLOT_LABEL, slotForTime, type Slot } from './slots';

/** Modelo de la pantalla de comida: tipos, helpers puros y cargas locales (sin red). */

export type Parsed = {
  name_es: string;
  food_id: string | null;
  grams: number;
  ai_grams: number;
  confidence: number;
  nutrients: Nutrients | null;
  flag?: string;
  calibrated?: boolean;
  cal_factor?: number;
  grams_source?: GramSource;
  /** Ausentes en respuestas de IA guardadas en cola antes de esta versión. */
  portion_g?: number | null;
  portion_label?: string | null;
  portion_source?: PortionSource | null;
  portions?: FoodPortion[];
  food_name?: string;
  ref?: number | null;
};
export type ParseRes = {
  items: Parsed[];
  hidden_additions: Parsed[];
  question: string | null;
  ai_run_id?: string;
  photo_key?: string;
  error?: string;
};
export type Template = {
  label: string;
  items: {
    food_id: string | null;
    recipe_id: string | null;
    grams: number;
    grams_source?: GramSource | null;
    ai_confidence?: number | null;
    cal_factor?: number | null;
    /** Alimento completo; falta en respuestas de un servidor anterior. */
    food?: FoodLite | null;
  }[];
  times: number;
};
export type MealDetail = {
  id: string;
  local_date: string;
  eaten_at: string;
  slot: Slot;
  input_mode: 'text' | 'voice' | 'photo' | 'favorite' | 'manual';
  raw_input: string | null;
  photo_key: string | null;
  cooking_method: string | null;
  ai_run_id: string | null;
  items: {
    id: string;
    food_id: string | null;
    recipe_id: string | null;
    name_es: string;
    grams: number;
    ai_grams: number | null;
    ai_confidence: number | null;
    cal_factor?: number | null;
    grams_source?: GramSource | null;
    nutrients: Nutrients;
  }[];
};
export type Tab = 'texto' | 'foto' | 'repetir' | 'frecuentes' | 'buscar';
export const METHODS = ['ninguno', 'asado', 'hervido', 'frito', 'guisado', 'crudo'] as const;

// Sin grams_source (comida vieja, cola de fotos) se deduce del modo; ese origen es el de partida y el que se guarda.
export const sourceOf = (
  i: {
    grams: number;
    ai_grams: number | null;
    ai_confidence: number | null;
    cal_factor?: number | null;
    grams_source?: GramSource | null;
  },
  mode: string,
): GramSource => effectiveSource({ ...i, kcal: 0 }, mode);

export const fromParsed = (p: Parsed, mode: string): EditItem => {
  const src = sourceOf(
    {
      grams: p.grams,
      ai_grams: p.ai_grams,
      ai_confidence: p.confidence,
      cal_factor: p.cal_factor,
      grams_source: p.grams_source,
    },
    mode,
  );
  return {
    key: crypto.randomUUID(),
    name_es: p.name_es,
    food_id: p.food_id,
    recipe_id: null,
    grams: p.grams,
    base_grams: p.grams,
    ai_grams: p.ai_grams,
    ai_confidence: p.confidence,
    cal_factor: p.cal_factor ?? null,
    grams_source: src,
    base_source: src,
    per100: per100From(p.nutrients, p.grams),
    flag: p.flag,
    portion_g: p.portion_g ?? null,
    portion_label: p.portion_label ?? null,
    portion_source: p.portion_source ?? null,
    portions: p.portions ?? [],
    food_name: p.food_name,
    ai_name: p.name_es.slice(0, AI_NAME_MAX),
    ai_food_id: p.food_id,
  };
};

export const PHOTO_NOT_UNDERSTOOD =
  'No pudimos identificar la comida en la foto. Intenta con otra toma más clara, agrega una nota o usa Buscar.';
export const TEXT_NOT_UNDERSTOOD =
  'No pudimos interpretarlo. Escríbelo con cantidades, por ejemplo "2 tortillas y 1 taza de frijoles", o usa Buscar.';
export const CALIBRATED_NOTE = 'Ajustamos algunas porciones según lo que has corregido antes. Revisa los gramos.';

export const parsedItems = (r: ParseRes): Parsed[] => [...(r.items ?? []), ...(r.hidden_additions ?? [])];
export const calibratedNote = (r: ParseRes) => (parsedItems(r).some((i) => i.calibrated) ? CALIBRATED_NOTE : '');
/** Alimento por el que pregunta Tali Fitness (no la IA); undefined si ya no está o la persona lo cambió. */
export const askedItem = (question: string | null, items: EditItem[]) =>
  items.find((i) => !i.food_picked && question === proteinAskPhrase(i.name_es));

export async function loadLocalRecipes(): Promise<RecipeLite[]> {
  const recipes = (await localDb.table('recipe').toArray()).filter((r) => !r.deleted_at);
  if (recipes.length === 0) return [];
  const recipeItems = (await localDb.table('recipe_item').toArray()).filter((ri) => !ri.deleted_at);
  const foodMap = new Map((await localDb.foods.toArray()).map((f) => [f.id, f as unknown as FoodLite]));
  return recipes.map((r) => {
    const rows = recipeItems.filter((ri) => ri.recipe_id === r.id);
    const resolved = rows.map((ri) => ({ ri, food: foodMap.get(String(ri.food_id)) }));
    const yieldG = Number(r.yield_g);
    const valid = resolved.every((x) => !!x.food);
    const per100 =
      yieldG > 0 && rows.length > 0 && valid
        ? recipePer100(
            resolved.map((x) => ({ per100: x.food!, grams: Number(x.ri.grams) })),
            yieldG,
          )
        : zeroNutrients();
    return {
      id: String(r.id),
      name: String(r.name),
      yield_g: yieldG,
      is_combo: (r.is_combo as number | null | undefined) ?? null,
      per100,
      items: resolved.map((x) => ({
        id: String(x.ri.id),
        food_id: String(x.ri.food_id),
        name_es: x.food?.name_es ?? 'Alimento',
        grams: Number(x.ri.grams),
        per100: x.food ?? undefined,
      })),
    };
  });
}

export async function loadLocalMeal(editId: string): Promise<MealDetail | null> {
  const meal = await localDb.table('meal').get(editId);
  if (!meal || meal.deleted_at) return null;
  const rawItems = (await localDb.table('meal_item').toArray()).filter((i) => i.meal_id === editId && !i.deleted_at);
  const foodMap = new Map((await localDb.foods.toArray()).map((f) => [f.id, f]));
  const recMap = new Map((await localDb.table('recipe').toArray()).map((r) => [r.id, r]));
  return {
    id: String(meal.id),
    local_date: String(meal.local_date),
    eaten_at: String(meal.eaten_at),
    slot: meal.slot as Slot,
    input_mode: (meal.input_mode as MealDetail['input_mode']) ?? 'manual',
    raw_input: (meal.raw_input as string | null) ?? null,
    photo_key: (meal.photo_key as string | null) ?? null,
    cooking_method: (meal.cooking_method as string | null) ?? null,
    ai_run_id: (meal.ai_run_id as string | null) ?? null,
    items: rawItems.map((r) => {
      const f = r.food_id ? foodMap.get(String(r.food_id)) : undefined;
      const rec = r.recipe_id ? recMap.get(String(r.recipe_id)) : undefined;
      return {
        id: String(r.id),
        food_id: (r.food_id as string | null) ?? null,
        recipe_id: (r.recipe_id as string | null) ?? null,
        name_es: String(f?.name_es ?? rec?.name ?? 'Alimento'),
        grams: Number(r.grams),
        ai_grams: (r.ai_grams as number | null) ?? null,
        ai_confidence: (r.ai_confidence as number | null) ?? null,
        cal_factor: (r.cal_factor as number | null) ?? null,
        grams_source: (r.grams_source as GramSource | null) ?? null,
        nutrients: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, Number(r[k] ?? 0)])) as Nutrients,
      };
    }),
  };
}

export function slotFromSearch(search: string): Slot | null {
  const raw = new URLSearchParams(search).get('slot')?.trim().toLowerCase();
  return raw && Object.hasOwn(SLOT_LABEL, raw) ? (raw as Slot) : null;
}

export function initialSlot(): Slot {
  if (typeof location !== 'undefined') {
    const fromUrl = slotFromSearch(location.search);
    if (fromUrl) return fromUrl;
  }
  const now = new Date();
  return slotForTime(now.getHours(), now.getMinutes());
}
