import { fold } from '../shared/food-query';
import type { EditItem } from './components/ItemEditor';

/** Alimento que devolvió la aclaración; `ref` es la posición en `sentKeys` del previo del que viene. */
export type RefinedItem = { item: EditItem; ref?: number | null };

const AMOUNT_WORDS = new Set(
  'mitad medio media doble triple tercio cuarto docena dos tres cuatro cinco seis siete ocho nueve diez mas menos'.split(' '),
);

/** true si la aclaración habla de cantidades: entonces los gramos nuevos ganan a los que ajustó la persona. */
export const mentionsAmount = (text: string): boolean =>
  /\p{N}/u.test(text) || (fold(text).match(/\p{L}+/gu) ?? []).some((w) => AMOUNT_WORDS.has(w));

const nameKey = (i: EditItem) => fold(i.name_es.trim());

function mergeItem(prev: EditItem, next: EditItem, amounts: boolean): EditItem {
  const keepFood = prev.food_picked || prev.recipe_id || (prev.food_id && nameKey(prev) === nameKey(next));
  const food = keepFood ? prev : next;
  // La IA repitió los gramos que se le enviaron: no son una estimación nueva y el servidor ya los volvió a calibrar.
  const echoed = next.ai_grams === Math.round(prev.grams) && (next.grams_source === 'foto' || next.grams_source === 'texto');
  const grams = (prev.grams_touched && !amounts) || (echoed && (prev.grams_touched || keepFood)) ? prev : next;
  return {
    ...food,
    key: prev.key, mealItemId: prev.mealItemId,
    grams: grams.grams, base_grams: grams.base_grams, ai_grams: grams.ai_grams, ai_confidence: grams.ai_confidence,
    cal_factor: grams.cal_factor, grams_source: grams.grams_source, base_source: grams.base_source,
    grams_touched: grams.grams_touched,
    // Cada aviso habla del alimento o de los gramos: se queda con la parte que lo causó.
    flag: [food, grams].map((i, n) => (i.flag === (n ? 'gramos_fuera_de_rango' : 'sin_coincidencia') ? i.flag : undefined)).find(Boolean),
    ai_name: prev.ai_name, ai_food_id: prev.ai_food_id,
  };
}

/**
 * Une la respuesta de una aclaración con lo que había en pantalla, sin perder lo que la persona eligió o ajustó.
 * Empareja por `ref` y después por nombre; cada previo se usa una sola vez.
 */
export function mergeRefined(prev: EditItem[], sentKeys: string[], next: RefinedItem[], correction: string): EditItem[] {
  const pending = new Map(prev.filter((p) => sentKeys.includes(p.key)).map((p) => [p.key, p]));
  const pairs = new Map<string, EditItem>();
  const pair = (key: string, item: EditItem) => { pairs.set(key, item); pending.delete(key); };

  const unmatched = next.filter(({ item, ref }) => {
    const key = ref == null ? undefined : sentKeys[ref];
    if (key === undefined || !pending.has(key)) return true;
    pair(key, item);
    return false;
  });
  const added = unmatched.filter(({ item }) => {
    const match = [...pending.values()].find((p) => nameKey(p) === nameKey(item));
    if (match) pair(match.key, item);
    return !match;
  });

  const amounts = mentionsAmount(correction);
  const kept = prev.flatMap((p) => {
    const item = pairs.get(p.key);
    if (item) return [mergeItem(p, item, amounts)];
    return pending.has(p.key) && !p.food_picked && !p.grams_touched && !p.recipe_id ? [] : [p];
  });
  return [...kept, ...added.map(({ item }) => item)];
}
