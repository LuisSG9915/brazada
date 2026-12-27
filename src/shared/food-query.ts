/** Palabras que describen cuánto o en qué medida, no qué alimento es. Se comparan sin acentos. */
export const IGNORED = new Set(
  (
    'un una unos unas uno dos tres cuatro cinco seis siete ocho nueve diez medio media de del la el los las al a con y ' +
    'plato platos taza tazas vaso vasos pieza piezas orden ordenes porcion porciones ' +
    'cucharada cucharadas cucharadita cucharaditas rebanada rebanadas ' +
    'g gr gramos kg kilo ml l litro litros'
  ).split(' '),
);

export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Singular simple en español: "tamales" → "tamal", "tacos" → "taco". Solo palabras de 4 letras o más. */
export function singular(w: string): string {
  if (w.length < 4) return w;
  if (/[lrndj]es$/.test(fold(w))) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

/**
 * Palabras útiles de una búsqueda: un grupo por palabra, con la palabra y su singular.
 * Se ignoran cantidades y medidas ("2 tacos", "un plato de"); si no queda nada, se usan todas.
 */
export function foodTokens(q: string): string[][] {
  const words =
    q
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  // Un número es cantidad si solo hay palabras ignoradas u otros números antes ("1 1/2 tazas de", "un 1/2 plato").
  let leading = true;
  let useful = words.filter((w) => {
    const num = /^\p{N}+$/u.test(w);
    if (IGNORED.has(fold(w))) return false;
    if (num && leading) return false;
    leading = false;
    return true;
  });
  if (!useful.length) useful = words;
  return useful.map((w) => {
    const s = singular(w);
    return s === w ? [w] : [w, s];
  });
}
