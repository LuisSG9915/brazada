import { fold, IGNORED, singular } from '../shared/food-query';
import { clampGrams } from '../shared/nutrition';
import type { EditItem } from './components/ItemEditor';

/** Alimento que devolvió la aclaración; `ref` es la posición en `sentKeys` del previo del que viene. */
export type RefinedItem = { item: EditItem; ref?: number | null };

const AMOUNT_WORDS = new Set(
  'mitad medio media doble triple tercio cuarto docena dos tres cuatro cinco seis siete ocho nueve diez'.split(' '),
);

/** true si el texto habla de cantidades. */
export const mentionsAmount = (text: string): boolean =>
  /\p{N}/u.test(text) || (fold(text).match(/\p{L}+/gu) ?? []).some((w) => AMOUNT_WORDS.has(w));

/** Palabras que dicen qué alimento es, sin acentos y en singular. */
const foodWords = (text: string): string[] =>
  (fold(text).match(/\p{L}{3,}/gu) ?? [])
    .filter((w) => !IGNORED.has(w) && !AMOUNT_WORDS.has(w) && w !== 'sin')
    .map(singular);

/** Palabras que en una aclaración no nombran alimentos: coplas, cantidad, tamaño y muletillas. */
const NON_FOOD_WORDS = new Set([
  ...IGNORED,
  ...AMOUNT_WORDS,
  'es',
  'era',
  'eran',
  'son',
  'fue',
  'fueron',
  'esta',
  'estan',
  'estaba',
  'estaban',
  'fui',
  'iba',
  'mas',
  'menos',
  'grande',
  'grandes',
  'chico',
  'chica',
  'chicos',
  'chicas',
  'pequeno',
  'pequena',
  'aproximadamente',
  'alrededor',
  'cerca',
  'como',
  'quizas',
  'creo',
  'creia',
  'vale',
  'bien',
  'mal',
  'mucho',
  'mucha',
  'muchos',
  'muchas',
  'poco',
  'poca',
  'todo',
  'toda',
  'todos',
  'todas',
  'solo',
  'solamente',
  'nada',
  'total',
  'quedo',
  'quedaron',
  'por',
  'para',
  'hasta',
  'desde',
  'hay',
]);

/**
 * ¿La aclaración puede nombrar un alimento? Si menciona algo que no es medida, cantidad,
 * copla ni tamaño, y no está ya en la lista, la foto ayuda a estimarlo o re-identificarlo.
 * Una corrección solo de cantidad ("la mitad", "eran 200 g", "más grande") no la necesita
 * y evita reenviar la imagen al modelo.
 */
export function correctionNeedsPhoto(correction: string, itemNames: string[]): boolean {
  const known = new Set(itemNames.flatMap(foodWords));
  return (fold(correction).match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => {
    if (!/\p{L}{3,}/u.test(w)) return false; // números y letras sueltas no nombran alimentos
    if (NON_FOOD_WORDS.has(w)) return false;
    return !known.has(singular(w));
  });
}

/** "2 tortillas" o "un cuarto de pan": una cantidad de algo. "150 g", "medio plato" o "la mitad" no. */
const countsFood = (text: string): boolean =>
  [
    ...fold(text).matchAll(
      /(?:\p{N}|\b(?:una?|medi[oa]|cuarto|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez))(?=\s+(?:de\s+)?(\p{L}+))/gu,
    ),
  ].some(([, w]) => !IGNORED.has(w!) && !AMOUNT_WORDS.has(w!));

/**
 * Qué alimentos cambian de cantidad según la aclaración. Cada parte con una cantidad habla de lo que nombra
 * ("la mitad del arroz"); si no nombra nada, de lo que nombra el resto ("es atún, eran 150 g") o de toda la lista.
 */
function amountTargets(correction: string, names: string[]): (itemNames: string[]) => boolean {
  const known = new Set(names.flatMap(foodWords));
  const named = (text: string) => foodWords(text).filter((w) => known.has(w));
  const targets = new Set<string>();
  let all = false;
  for (const part of correction.split(/[;:]|[.,](?!\p{N})|\sy\s|^y\s/iu)) {
    if (!mentionsAmount(part)) continue;
    let words = named(part);
    // Cuenta un alimento que no está en la lista: no cambia los que sí están.
    if (!words.length && countsFood(part)) continue;
    if (!words.length) words = named(correction);
    if (!words.length) all = true;
    words.forEach((w) => targets.add(w));
  }
  return (itemNames) => all || itemNames.flatMap(foodWords).some((w) => targets.has(w));
}

const nameKey = (i: EditItem) => fold(i.name_es.trim());

/** Gramos nuevos de un alimento que sigue siendo el mismo. */
function newGrams(prev: EditItem, next: EditItem): EditItem {
  if (next.ai_grams == null || next.cal_factor == null) return next;
  // La IA partió de los gramos en pantalla, que ya traían el factor aprendido: no se aplica otra vez.
  const { grams, flag } = clampGrams(next.ai_grams);
  const cal_factor = prev.cal_factor ?? null;
  // `ai_grams` queda sin el factor, como en el primer análisis: así no parece una corrección de la persona.
  return { ...next, grams, base_grams: grams, flag, cal_factor, ai_grams: next.ai_grams / (cal_factor ?? 1) };
}

function mergeItem(prev: EditItem, next: EditItem, amounts: boolean): EditItem {
  const keepFood = prev.food_picked || prev.recipe_id || (prev.food_id && nameKey(prev) === nameKey(next));
  const sameFood = keepFood || (prev.food_id && prev.food_id === next.food_id);
  const food = keepFood ? prev : next;
  // La IA repitió los gramos que se le enviaron: no son una estimación nueva.
  const echoed =
    next.ai_grams === Math.round(prev.grams) && (next.grams_source === 'foto' || next.grams_source === 'texto');
  const keepGrams = (prev.grams_touched && !amounts) || (echoed && (prev.grams_touched || sameFood));
  const grams = keepGrams ? prev : sameFood ? newGrams(prev, next) : next;
  // Lo que agregó la persona no lo estimó la IA: no debe contar para las porciones aprendidas.
  const manual = prev.ai_name == null && prev.ai_grams == null;
  return {
    ...food,
    key: prev.key,
    mealItemId: prev.mealItemId,
    grams: grams.grams,
    base_grams: grams.base_grams,
    ai_confidence: grams.ai_confidence,
    ai_grams: manual ? null : grams.ai_grams,
    cal_factor: manual ? null : grams.cal_factor,
    grams_source: grams.grams_source,
    base_source: grams.base_source,
    grams_touched: grams.grams_touched,
    // Cada aviso habla del alimento o de los gramos: se queda con la parte que lo causó.
    flag: [food, grams]
      .map((i, n) =>
        (n ? ['gramos_fuera_de_rango'] : ['sin_coincidencia', 'por_confirmar']).includes(i.flag ?? '')
          ? i.flag
          : undefined,
      )
      .find(Boolean),
    ai_name: prev.ai_name,
    ai_food_id: prev.ai_food_id,
  };
}

/**
 * Une la respuesta de una aclaración con lo que había en pantalla, sin perder lo que la persona eligió o ajustó.
 * Empareja por `ref` y después por nombre; cada previo se usa una sola vez.
 */
export function mergeRefined(
  prev: EditItem[],
  sentKeys: string[],
  next: RefinedItem[],
  correction: string,
): EditItem[] {
  const pending = new Map(prev.filter((p) => sentKeys.includes(p.key)).map((p) => [p.key, p]));
  const pairs = new Map<string, EditItem>();
  const pair = (key: string, item: EditItem) => {
    pairs.set(key, item);
    pending.delete(key);
  };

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

  const amounts = amountTargets(
    correction,
    [...prev, ...next.map(({ item }) => item)].map((i) => i.name_es),
  );
  const kept = prev.flatMap((p) => {
    const item = pairs.get(p.key);
    if (item) return [mergeItem(p, item, amounts([p.name_es, item.name_es]))];
    // Menos y Más tocan toda la lista: no cuentan como un ajuste de este alimento.
    const adjusted = p.grams_touched && p.grams_source !== 'ajuste';
    return pending.has(p.key) && !p.food_picked && !adjusted && !p.recipe_id ? [] : [p];
  });
  return [...kept, ...added.map(({ item }) => item)];
}
