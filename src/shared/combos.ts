export type LoggedMealItem = {
  food_id: string | null;
  recipe_id?: string | null;
  name_es: string;
  grams: number;
};

export type LoggedMeal = {
  id: string;
  slot: string;
  eaten_at: string;
  items: LoggedMealItem[];
};

export type SavedRecipeSignature = {
  id: string;
  name: string;
  is_combo?: number | null;
  food_ids: string[];
};

export type ComboSuggestionItem = {
  food_id: string;
  name_es: string;
  grams: number;
};

export type ComboSuggestion = {
  /** Clave determinista: `${slot}::${foodIdsOrdenados}`. */
  key: string;
  slot: string;
  /** Nombre corto sugerido para guardar el combo en 1 toque. */
  suggested_name: string;
  /** Veces que se registró esta combinación en este horario. */
  count: number;
  /** Fecha/hora del último registro. */
  last_eaten_at: string;
  /** Alimentos con gramos medianos redondeados. */
  items: ComboSuggestionItem[];
};

export type DetectComboInput = {
  meals: LoggedMeal[];
  existingRecipes: SavedRecipeSignature[];
  minCount?: number;
  minItems?: number;
  maxItems?: number;
  maxSuggestions?: number;
};

/** Firma canónica (independiente del orden) de un conjunto de food_ids. */
export function comboFoodSignature(foodIds: readonly string[]): string {
  return [...new Set(foodIds.filter((id) => typeof id === 'string' && id.length > 0))].sort().join('|');
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function shortFoodName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Alimento';
  const beforeComma = trimmed.split(',')[0]?.trim() || trimmed;
  return beforeComma.length > 24 ? `${beforeComma.slice(0, 23).trimEnd()}…` : beforeComma;
}

function buildComboName(items: ComboSuggestionItem[]): string {
  const joined = items.map((i) => shortFoodName(i.name_es)).join(' + ');
  if (joined.length <= 64) return joined;
  return `${joined.slice(0, 63).trimEnd()}…`;
}

/**
 * Detector determinista de combos: encuentra combinaciones de 2 a 4 alimentos
 * registradas juntas >= 3 veces en el mismo horario que aún no existen como
 * receta o combo guardado.
 */
export function detectComboSuggestions(input: DetectComboInput): ComboSuggestion[] {
  const minCount = Math.max(2, Math.round(input.minCount ?? 3));
  const minItems = Math.max(2, Math.round(input.minItems ?? 2));
  const maxItems = Math.max(minItems, Math.round(input.maxItems ?? 4));
  const maxSuggestions = Math.max(1, Math.round(input.maxSuggestions ?? 5));

  const savedSignatures = new Set<string>();
  for (const r of input.existingRecipes) {
    const sig = comboFoodSignature(r.food_ids);
    if (sig) savedSignatures.add(sig);
  }

  type GroupAcc = {
    key: string;
    slot: string;
    count: number;
    lastEatenAt: string;
    gramsByFood: Map<string, number[]>;
    nameByFood: Map<string, string>;
  };

  const groups = new Map<string, GroupAcc>();

  for (const meal of input.meals) {
    if (!meal.slot) continue;
    // Ignorar comidas que ya usan una receta/combo o mezclan ingredientes sin food_id.
    const foodItems = meal.items.filter((i) => !i.recipe_id && typeof i.food_id === 'string' && i.food_id.length > 0);
    if (foodItems.length !== meal.items.length) continue;

    // Agrupar gramos si un mismo alimento aparece duplicado dentro de la misma comida.
    const perFoodGrams = new Map<string, { grams: number; name_es: string }>();
    for (const it of foodItems) {
      const fid = it.food_id!;
      const grams = Number.isFinite(it.grams) && it.grams > 0 ? it.grams : 0;
      if (grams <= 0) continue;
      const cur = perFoodGrams.get(fid);
      if (cur) cur.grams += grams;
      else perFoodGrams.set(fid, { grams, name_es: it.name_es || 'Alimento' });
    }

    const distinctIds = [...perFoodGrams.keys()];
    if (distinctIds.length < minItems || distinctIds.length > maxItems) continue;

    const foodSig = comboFoodSignature(distinctIds);
    if (savedSignatures.has(foodSig)) continue;

    const groupKey = `${meal.slot}::${foodSig}`;
    let acc = groups.get(groupKey);
    if (!acc) {
      acc = {
        key: groupKey,
        slot: meal.slot,
        count: 0,
        lastEatenAt: meal.eaten_at,
        gramsByFood: new Map(),
        nameByFood: new Map(),
      };
      groups.set(groupKey, acc);
    }

    acc.count += 1;
    if (meal.eaten_at > acc.lastEatenAt) acc.lastEatenAt = meal.eaten_at;
    for (const [fid, info] of perFoodGrams.entries()) {
      const arr = acc.gramsByFood.get(fid) ?? [];
      arr.push(info.grams);
      acc.gramsByFood.set(fid, arr);
      if (!acc.nameByFood.has(fid) || (info.name_es && acc.nameByFood.get(fid) === 'Alimento')) {
        acc.nameByFood.set(fid, info.name_es);
      }
    }
  }

  const candidates: ComboSuggestion[] = [];
  for (const acc of groups.values()) {
    if (acc.count < minCount) continue;
    const items: ComboSuggestionItem[] = [...acc.gramsByFood.entries()]
      .map(([food_id, gramsList]) => ({
        food_id,
        name_es: acc.nameByFood.get(food_id) ?? 'Alimento',
        grams: Math.max(1, Math.round(median(gramsList))),
      }))
      .sort((a, b) => b.grams - a.grams || a.name_es.localeCompare(b.name_es) || a.food_id.localeCompare(b.food_id));

    candidates.push({
      key: acc.key,
      slot: acc.slot,
      suggested_name: buildComboName(items),
      count: acc.count,
      last_eaten_at: acc.lastEatenAt,
      items,
    });
  }

  return candidates
    .sort((a, b) => b.count - a.count || b.last_eaten_at.localeCompare(a.last_eaten_at) || a.key.localeCompare(b.key))
    .slice(0, maxSuggestions);
}
